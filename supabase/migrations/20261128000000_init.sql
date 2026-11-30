-- Core schema: profiles, groups, membership/invites, movies, contests, scoring, watch logs.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  email text,
  avatar_url text,
  created_at timestamptz not null default now()
);

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name, email, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1), ''),
    new.email,
    new.raw_user_meta_data ->> 'avatar_url'
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Groups and membership
-- ---------------------------------------------------------------------------
create type public.group_role as enum ('owner', 'admin', 'member');

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  description text not null check (length(trim(description)) > 0),
  owner_id uuid not null references public.profiles (id),
  join_code text not null unique default encode(gen_random_bytes(9), 'hex'),
  created_at timestamptz not null default now()
);

create table public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.group_role not null default 'member',
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index on public.group_members (user_id);

create type public.invite_status as enum ('pending', 'accepted', 'revoked');

create table public.group_invites (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  email text,
  phone text,
  token text not null unique default encode(gen_random_bytes(16), 'hex'),
  invited_by uuid not null references public.profiles (id),
  status public.invite_status not null default 'pending',
  accepted_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  check (email is not null or phone is not null)
);
create index on public.group_invites (group_id);
create index on public.group_invites (lower(email)) where status = 'pending';

-- Membership helpers (security definer so RLS policies can call them without recursion).
create function public.is_group_member(gid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from group_members where group_id = gid and user_id = auth.uid());
$$;

create function public.is_group_admin(gid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from group_members
    where group_id = gid and user_id = auth.uid() and role in ('owner', 'admin')
  );
$$;

create function public.shares_group_with(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from group_members a
    join group_members b on a.group_id = b.group_id
    where a.user_id = auth.uid() and b.user_id = other
  );
$$;

-- Creating a group makes the creator its owner.
create function public.handle_new_group() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into group_members (group_id, user_id, role) values (new.id, new.owner_id, 'owner');
  return new;
end;
$$;

create trigger on_group_created
  after insert on public.groups
  for each row execute function public.handle_new_group();

-- Join via an invite token or the group's shareable join code.
create function public.join_group(p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_group uuid;
  v_invite uuid;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;

  select id, group_id into v_invite, v_group
  from group_invites where token = p_token and status = 'pending';

  if v_group is null then
    select id into v_group from groups where join_code = p_token;
  end if;

  if v_group is null then
    raise exception 'invalid or expired invite';
  end if;

  insert into group_members (group_id, user_id) values (v_group, auth.uid())
  on conflict do nothing;

  if v_invite is not null then
    update group_invites set status = 'accepted', accepted_by = auth.uid() where id = v_invite;
  end if;

  return v_group;
end;
$$;

-- Accept every pending email invite addressed to the signed-in user. Called after login.
create function public.claim_email_invites() returns setof uuid
language plpgsql security definer set search_path = public as $$
declare
  v_email text := (select email from auth.users where id = auth.uid());
  r record;
begin
  if v_email is null then
    return;
  end if;
  for r in
    select id, group_id from group_invites
    where status = 'pending' and lower(email) = lower(v_email)
  loop
    insert into group_members (group_id, user_id) values (r.group_id, auth.uid())
    on conflict do nothing;
    update group_invites set status = 'accepted', accepted_by = auth.uid() where id = r.id;
    return next r.group_id;
  end loop;
end;
$$;

-- Only the owner may promote/demote admins; the owner role itself is not transferable here.
create function public.set_member_role(p_group uuid, p_user uuid, p_role public.group_role) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from groups where id = p_group and owner_id = auth.uid()) then
    raise exception 'only the group owner can change roles';
  end if;
  if p_role = 'owner' or p_user = auth.uid() then
    raise exception 'cannot change the owner role';
  end if;
  update group_members set role = p_role where group_id = p_group and user_id = p_user;
end;
$$;

-- ---------------------------------------------------------------------------
-- Movies (cached from TMDB)
-- ---------------------------------------------------------------------------
create table public.movies (
  id uuid primary key default gen_random_uuid(),
  tmdb_id integer unique,
  title text not null,
  release_year integer,
  poster_path text,
  overview text,
  created_at timestamptz not null default now()
);

-- Insert-or-return a movie by TMDB id, so any signed-in user can cache a search result.
create function public.upsert_movie(
  p_tmdb_id integer, p_title text, p_release_year integer, p_poster_path text, p_overview text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  insert into movies (tmdb_id, title, release_year, poster_path, overview)
  values (p_tmdb_id, p_title, p_release_year, p_poster_path, p_overview)
  on conflict (tmdb_id) do update
    set title = excluded.title,
        release_year = excluded.release_year,
        poster_path = excluded.poster_path,
        overview = excluded.overview
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Contests
-- ---------------------------------------------------------------------------
create type public.contest_status as enum ('draft', 'active', 'closed');

create table public.contests (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  description text not null check (length(trim(description)) > 0),
  starts_at timestamptz,
  ends_at timestamptz,
  status public.contest_status not null default 'active',
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);
create index on public.contests (group_id);

create table public.contest_categories (
  id uuid primary key default gen_random_uuid(),
  contest_id uuid not null references public.contests (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  weight numeric(6, 2) not null default 1 check (weight >= 0),
  sort_order integer not null default 0
);
create index on public.contest_categories (contest_id);

create table public.contest_movies (
  id uuid primary key default gen_random_uuid(),
  contest_id uuid not null references public.contests (id) on delete cascade,
  movie_id uuid not null references public.movies (id),
  flat_points numeric(6, 2) not null default 0 check (flat_points >= 0),
  added_at timestamptz not null default now(),
  unique (contest_id, movie_id)
);

-- One row per nomination; a movie may be nominated more than once in a category
-- (e.g. two Original Song nominations), and each one scores.
create table public.nominations (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.contest_categories (id) on delete cascade,
  contest_movie_id uuid not null references public.contest_movies (id) on delete cascade,
  nominee_label text
);
create index on public.nominations (category_id);
create index on public.nominations (contest_movie_id);

create function public.can_manage_contest(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from contests c
    where c.id = cid and (c.created_by = auth.uid() or public.is_group_admin(c.group_id))
  );
$$;

create function public.contest_group(cid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select group_id from contests where id = cid;
$$;

-- ---------------------------------------------------------------------------
-- Watch logs (per user + movie; shared across all contests and general use)
-- ---------------------------------------------------------------------------
create table public.watch_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  movie_id uuid not null references public.movies (id),
  watched_at timestamptz not null default now(),
  rating numeric(2, 1) check (rating is null or (rating between 0.5 and 5 and rating * 2 = floor(rating * 2))),
  review text,
  updated_at timestamptz not null default now(),
  unique (user_id, movie_id)
);
create index on public.watch_logs (movie_id);

-- ---------------------------------------------------------------------------
-- Scoring
-- ---------------------------------------------------------------------------
create view public.contest_movie_points with (security_invoker = true) as
select
  cm.id as contest_movie_id,
  cm.contest_id,
  cm.movie_id,
  cm.flat_points,
  count(n.id)::integer as nomination_count,
  cm.flat_points + coalesce(sum(cc.weight), 0) as points
from public.contest_movies cm
left join public.nominations n on n.contest_movie_id = cm.id
left join public.contest_categories cc on cc.id = n.category_id
group by cm.id;

create view public.contest_leaderboard with (security_invoker = true) as
select
  c.id as contest_id,
  gm.user_id,
  p.display_name,
  p.avatar_url,
  coalesce(sum(cmp.points) filter (where w.id is not null), 0) as points,
  count(w.id)::integer as movies_seen,
  rank() over (
    partition by c.id
    order by coalesce(sum(cmp.points) filter (where w.id is not null), 0) desc
  )::integer as rank
from public.contests c
join public.group_members gm on gm.group_id = c.group_id
join public.profiles p on p.id = gm.user_id
left join public.contest_movie_points cmp on cmp.contest_id = c.id
left join public.watch_logs w
  on w.movie_id = cmp.movie_id
 and w.user_id = gm.user_id
 and (c.starts_at is null or w.watched_at >= c.starts_at)
 and (c.ends_at is null or w.watched_at <= c.ends_at)
group by c.id, gm.user_id, p.display_name, p.avatar_url;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_invites enable row level security;
alter table public.movies enable row level security;
alter table public.contests enable row level security;
alter table public.contest_categories enable row level security;
alter table public.contest_movies enable row level security;
alter table public.nominations enable row level security;
alter table public.watch_logs enable row level security;

create policy "read own or group-mate profiles" on public.profiles for select
  using (id = auth.uid() or public.shares_group_with(id));
create policy "update own profile" on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());

create policy "members read groups" on public.groups for select
  using (public.is_group_member(id) or owner_id = auth.uid());
create policy "create own groups" on public.groups for insert
  with check (owner_id = auth.uid());
create policy "admins update groups" on public.groups for update
  using (public.is_group_admin(id)) with check (public.is_group_admin(id));
create policy "owner deletes group" on public.groups for delete
  using (owner_id = auth.uid());

create policy "members read membership" on public.group_members for select
  using (public.is_group_member(group_id));
create policy "admins remove members or self leave" on public.group_members for delete
  using ((public.is_group_admin(group_id) and role <> 'owner') or (user_id = auth.uid() and role <> 'owner'));

create policy "admins read invites" on public.group_invites for select
  using (public.is_group_admin(group_id));
create policy "admins create invites" on public.group_invites for insert
  with check (public.is_group_admin(group_id) and invited_by = auth.uid());
create policy "admins update invites" on public.group_invites for update
  using (public.is_group_admin(group_id));

create policy "signed-in users read movies" on public.movies for select
  to authenticated using (true);

create policy "members read contests" on public.contests for select
  using (public.is_group_member(group_id));
create policy "members create contests" on public.contests for insert
  with check (public.is_group_member(group_id) and created_by = auth.uid());
create policy "managers update contests" on public.contests for update
  using (public.can_manage_contest(id));
create policy "managers delete contests" on public.contests for delete
  using (public.can_manage_contest(id));

create policy "members read categories" on public.contest_categories for select
  using (public.is_group_member(public.contest_group(contest_id)));
create policy "managers write categories" on public.contest_categories for all
  using (public.can_manage_contest(contest_id)) with check (public.can_manage_contest(contest_id));

create policy "members read contest movies" on public.contest_movies for select
  using (public.is_group_member(public.contest_group(contest_id)));
create policy "managers write contest movies" on public.contest_movies for all
  using (public.can_manage_contest(contest_id)) with check (public.can_manage_contest(contest_id));

create policy "members read nominations" on public.nominations for select
  using (exists (
    select 1 from public.contest_movies cm
    where cm.id = contest_movie_id and public.is_group_member(public.contest_group(cm.contest_id))
  ));
create policy "managers write nominations" on public.nominations for all
  using (exists (
    select 1 from public.contest_movies cm
    where cm.id = contest_movie_id and public.can_manage_contest(cm.contest_id)
  ))
  with check (exists (
    select 1 from public.contest_movies cm
    join public.contest_categories cc on cc.contest_id = cm.contest_id
    where cm.id = contest_movie_id and cc.id = category_id and public.can_manage_contest(cm.contest_id)
  ));

create policy "read own or group-mate watches" on public.watch_logs for select
  using (user_id = auth.uid() or public.shares_group_with(user_id));
create policy "write own watches" on public.watch_logs for insert
  with check (user_id = auth.uid());
create policy "update own watches" on public.watch_logs for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "delete own watches" on public.watch_logs for delete
  using (user_id = auth.uid());

-- Membership rows are only created through the security-definer functions above.
grant execute on function public.join_group(text) to authenticated;
grant execute on function public.claim_email_invites() to authenticated;
grant execute on function public.set_member_role(uuid, uuid, public.group_role) to authenticated;
grant execute on function public.upsert_movie(integer, text, integer, text, text) to authenticated;
