-- Phase 2: buckets.
--
-- Contests become buckets: lists owned by a person or a group, shared with members who track
-- their own status, with scoring as an option. Movies become items of a novelty (movie or
-- custom), and watch logs become activity logs. Existing data is kept by renaming in place.
--
--   movies                 → items              (+ novelty)
--   watch_logs             → activity_logs      (movie_id → item_id)
--   contests               → buckets            (+ novelty, owner_user_id, scoring_enabled)
--   contest_movies         → bucket_items       (contest_id → bucket_id, movie_id → item_id)
--   contest_categories     → bucket_categories  (contest_id → bucket_id)
--   contest_movie_sources  → bucket_item_sources(contest_movie_id → bucket_item_id)
--   nominations                                 (contest_movie_id → bucket_item_id)

-- ---------------------------------------------------------------------------
-- Drop everything that refers to the old names (policies, views, functions)
-- ---------------------------------------------------------------------------
drop policy "read own or group-mate profiles" on public.profiles;
drop policy "signed-in users read movies" on public.movies;
drop policy "members read contests" on public.contests;
drop policy "members create contests" on public.contests;
drop policy "managers update contests" on public.contests;
drop policy "managers delete contests" on public.contests;
drop policy "members read categories" on public.contest_categories;
drop policy "managers write categories" on public.contest_categories;
drop policy "members read contest movies" on public.contest_movies;
drop policy "managers write contest movies" on public.contest_movies;
drop policy "members read nominations" on public.nominations;
drop policy "managers write nominations" on public.nominations;
drop policy "read own or group-mate watches" on public.watch_logs;
drop policy "write own watches" on public.watch_logs;
drop policy "update own watches" on public.watch_logs;
drop policy "delete own watches" on public.watch_logs;
drop policy "members read movie sources" on public.contest_movie_sources;
drop policy "managers write movie sources" on public.contest_movie_sources;

drop view public.contest_leaderboard;
drop view public.contest_movie_points;

drop function public.import_nominations(uuid, jsonb, boolean, jsonb);
drop function public.add_contest_movies(uuid, uuid[], text);
drop function public.upsert_movie(integer, text, integer, text, text);
drop function public.can_manage_contest(uuid);
drop function public.contest_group(uuid);

-- ---------------------------------------------------------------------------
-- Renames
-- ---------------------------------------------------------------------------
alter table public.movies rename to items;
alter table public.items
  add column novelty text not null default 'movie' check (novelty in ('movie', 'custom'));
alter table public.items
  add constraint items_custom_has_no_tmdb check (novelty <> 'custom' or tmdb_id is null);

alter table public.watch_logs rename to activity_logs;
alter table public.activity_logs rename column movie_id to item_id;

alter type public.contest_status rename to bucket_status;
alter table public.contests rename to buckets;
alter table public.buckets
  add column novelty text not null default 'movie' check (novelty in ('movie', 'custom')),
  add column owner_user_id uuid references public.profiles (id) on delete cascade,
  add column scoring_enabled boolean not null default false;
alter table public.buckets alter column group_id drop not null;
alter table public.buckets alter column description drop not null;
alter table public.buckets
  add constraint buckets_one_owner check ((owner_user_id is null) <> (group_id is null));
-- Every existing contest is a group-owned movie bucket with scoring on.
update public.buckets set scoring_enabled = true;
create index on public.buckets (owner_user_id);

alter table public.contest_movies rename to bucket_items;
alter table public.bucket_items rename column contest_id to bucket_id;
alter table public.bucket_items rename column movie_id to item_id;

alter table public.contest_categories rename to bucket_categories;
alter table public.bucket_categories rename column contest_id to bucket_id;

alter table public.nominations rename column contest_movie_id to bucket_item_id;

alter table public.contest_movie_sources rename to bucket_item_sources;
alter table public.bucket_item_sources rename column contest_movie_id to bucket_item_id;

-- ---------------------------------------------------------------------------
-- Bucket membership
-- ---------------------------------------------------------------------------
-- Personal buckets: the owner plus invited members. Group buckets: the group's members
-- (not stored here). Managers can edit the list; members track their own status.
create type public.bucket_role as enum ('manager', 'member');

create table public.bucket_members (
  bucket_id uuid not null references public.buckets (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.bucket_role not null default 'member',
  joined_at timestamptz not null default now(),
  primary key (bucket_id, user_id)
);
create index on public.bucket_members (user_id);
alter table public.bucket_members enable row level security;

create function public.is_bucket_member(bid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from bucket_members where bucket_id = bid and user_id = auth.uid());
$$;

create function public.can_view_bucket(bid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from buckets b
    where b.id = bid
      and (b.owner_user_id = auth.uid()
           or (b.group_id is not null and public.is_group_member(b.group_id))
           or public.is_bucket_member(b.id))
  );
$$;

create function public.can_manage_bucket(bid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from buckets b
    where b.id = bid
      and (b.owner_user_id = auth.uid()
           or b.created_by = auth.uid()
           or (b.group_id is not null and public.is_group_admin(b.group_id))
           or exists (select 1 from bucket_members m
                      where m.bucket_id = b.id and m.user_id = auth.uid() and m.role = 'manager'))
  );
$$;

/** Everyone taking part in a bucket: its owner, invited members, or its group's members. */
create view public.bucket_participants with (security_invoker = true) as
select b.id as bucket_id, b.owner_user_id as user_id from public.buckets b where b.owner_user_id is not null
union
select m.bucket_id, m.user_id from public.bucket_members m
union
select b.id, gm.user_id from public.buckets b join public.group_members gm on gm.group_id = b.group_id;

create function public.shares_bucket_with(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  with mine as (
    select b.id from buckets b
    where b.owner_user_id = auth.uid()
       or exists (select 1 from bucket_members m where m.bucket_id = b.id and m.user_id = auth.uid())
  )
  select exists (
    select 1 from buckets b
    where b.id in (select id from mine)
      and (b.owner_user_id = other
           or exists (select 1 from bucket_members m where m.bucket_id = b.id and m.user_id = other))
  );
$$;

-- ---------------------------------------------------------------------------
-- Items and scoring
-- ---------------------------------------------------------------------------
create function public.bucket_group(bid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select group_id from buckets where id = bid;
$$;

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
  insert into items (novelty, tmdb_id, title, release_year, poster_path, overview)
  values ('movie', p_tmdb_id, p_title, p_release_year, p_poster_path, p_overview)
  on conflict (tmdb_id) do update
    set title = excluded.title,
        release_year = excluded.release_year,
        poster_path = excluded.poster_path,
        overview = excluded.overview
  returning id into v_id;
  return v_id;
end;
$$;

-- Points per item: nomination weights if nominated, else the per-item override or the
-- bucket's extra points. Only meaningful when the bucket has scoring enabled.
create view public.bucket_item_points with (security_invoker = true) as
select
  bi.id as bucket_item_id,
  bi.bucket_id,
  bi.item_id,
  bi.flat_points,
  bi.added_at,
  count(n.id)::integer as nomination_count,
  case
    when count(n.id) > 0 then coalesce(sum(bc.weight), 0)
    else coalesce(bi.flat_points, b.extra_points)
  end as points
from public.bucket_items bi
join public.buckets b on b.id = bi.bucket_id
left join public.nominations n on n.bucket_item_id = bi.id
left join public.bucket_categories bc on bc.id = n.category_id
group by bi.id, b.extra_points;

create view public.bucket_leaderboard with (security_invoker = true) as
select
  b.id as bucket_id,
  p.user_id,
  pr.display_name,
  pr.avatar_url,
  coalesce(sum(bip.points) filter (where a.id is not null), 0) as points,
  count(a.id)::integer as items_done,
  rank() over (
    partition by b.id
    order by coalesce(sum(bip.points) filter (where a.id is not null), 0) desc
  )::integer as rank
from public.buckets b
join public.bucket_participants p on p.bucket_id = b.id
join public.profiles pr on pr.id = p.user_id
left join public.bucket_item_points bip on bip.bucket_id = b.id
left join public.activity_logs a
  on a.item_id = bip.item_id
 and a.user_id = p.user_id
 and (b.starts_at is null or a.watched_at >= b.starts_at)
 and (b.ends_at is null or a.watched_at <= b.ends_at)
group by b.id, p.user_id, pr.display_name, pr.avatar_url;

-- Add existing items to a bucket, optionally tagging a source. Returns how many were new.
create function public.add_bucket_items(p_bucket uuid, p_item_ids uuid[], p_source text default null)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_added integer;
  v_source text := nullif(trim(coalesce(p_source, '')), '');
begin
  if not public.can_manage_bucket(p_bucket) then
    raise exception 'not allowed to manage this bucket';
  end if;

  with ins as (
    insert into bucket_items (bucket_id, item_id)
    select p_bucket, i from unnest(p_item_ids) as i
    on conflict (bucket_id, item_id) do nothing
    returning 1
  )
  select count(*) into v_added from ins;

  if v_source is not null then
    insert into bucket_item_sources (bucket_item_id, label)
    select bi.id, v_source from bucket_items bi
    where bi.bucket_id = p_bucket and bi.item_id = any (p_item_ids)
    on conflict (bucket_item_id, label) do nothing;
  end if;

  return v_added;
end;
$$;

-- Custom buckets: create free-text items and add them. Each custom item belongs to one bucket.
create function public.add_custom_items(p_bucket uuid, p_titles text[])
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_title text;
  v_id uuid;
  v_count integer := 0;
begin
  if not public.can_manage_bucket(p_bucket) then
    raise exception 'not allowed to manage this bucket';
  end if;
  foreach v_title in array p_titles loop
    v_title := trim(v_title);
    continue when v_title = '';
    insert into items (novelty, title) values ('custom', v_title) returning id into v_id;
    insert into bucket_items (bucket_id, item_id) values (p_bucket, v_id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Import nominations, creating categories as needed (see 20261130000000). Rows:
--   { "category_id": uuid } or { "category_key": text }, "item_id": uuid, "nominee_label": text | null
create function public.import_nominations(
  p_bucket uuid,
  p_rows jsonb,
  p_replace boolean default true,
  p_new_categories jsonb default '[]'::jsonb
)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_count integer;
  v_order integer;
  v_id uuid;
  nc record;
begin
  if not public.can_manage_bucket(p_bucket) then
    raise exception 'not allowed to manage this bucket';
  end if;

  create temp table _keys (key text primary key, category_id uuid) on commit drop;
  select coalesce(max(sort_order), 0) into v_order from bucket_categories where bucket_id = p_bucket;
  for nc in
    select c ->> 'key' as key, c ->> 'name' as name, (c ->> 'weight')::numeric as weight
    from jsonb_array_elements(p_new_categories) with ordinality as t(c, ord)
    order by ord
  loop
    v_order := v_order + 1;
    insert into bucket_categories (bucket_id, name, weight, sort_order)
    values (p_bucket, trim(nc.name), coalesce(nc.weight, 1), v_order)
    returning id into v_id;
    insert into _keys values (nc.key, v_id);
  end loop;

  create temp table _rows on commit drop as
  select coalesce((x ->> 'category_id')::uuid, k.category_id) as category_id,
         (x ->> 'item_id')::uuid as item_id,
         nullif(trim(coalesce(x ->> 'nominee_label', '')), '') as nominee_label,
         ord
  from jsonb_array_elements(p_rows) with ordinality as t(x, ord)
  left join _keys k on k.key = x ->> 'category_key';

  if exists (
    select 1 from _rows r
    left join bucket_categories bc on bc.id = r.category_id and bc.bucket_id = p_bucket
    where bc.id is null
  ) then
    raise exception 'category does not belong to this bucket';
  end if;

  insert into bucket_items (bucket_id, item_id)
  select distinct p_bucket, item_id from _rows
  on conflict (bucket_id, item_id) do nothing;

  if p_replace then
    delete from nominations where category_id in (select distinct category_id from _rows);
  end if;

  insert into nominations (category_id, bucket_item_id, nominee_label)
  select r.category_id, bi.id, r.nominee_label
  from _rows r
  join bucket_items bi on bi.bucket_id = p_bucket and bi.item_id = r.item_id
  order by r.ord;
  get diagnostics v_count = row_count;

  return v_count;
end;
$$;

-- Custom items belong to exactly one bucket: when one leaves its bucket (removed, or the
-- bucket deleted), delete the item and its check-offs. Movies are shared reference data and
-- people's seen history, so they stay.
alter table public.activity_logs drop constraint watch_logs_movie_id_fkey;
alter table public.activity_logs
  add constraint activity_logs_item_id_fkey foreign key (item_id) references public.items (id) on delete cascade;

create function public.delete_orphaned_custom_item() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from items i
  where i.id = old.item_id
    and i.novelty = 'custom'
    and not exists (select 1 from bucket_items bi where bi.item_id = i.id);
  return null;
end;
$$;

create trigger on_bucket_item_deleted
  after delete on public.bucket_items
  for each row execute function public.delete_orphaned_custom_item();

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
create policy "read own, group-mate or bucket-mate profiles" on public.profiles for select
  using (id = auth.uid() or public.shares_group_with(id) or public.shares_bucket_with(id));

-- Movies are public reference data; custom items are visible to those who can see their bucket.
create policy "read movies and visible custom items" on public.items for select
  to authenticated using (
    novelty = 'movie'
    or exists (select 1 from public.bucket_items bi where bi.item_id = items.id and public.can_view_bucket(bi.bucket_id))
  );

-- Checked against the row's own columns (not a lookup), so the creator can read the bucket
-- back in the same statement that inserts it.
create policy "participants read buckets" on public.buckets for select
  using (
    owner_user_id = auth.uid()
    or (group_id is not null and public.is_group_member(group_id))
    or public.is_bucket_member(id)
  );
create policy "create personal or group buckets" on public.buckets for insert
  with check (
    created_by = auth.uid()
    and ((owner_user_id = auth.uid() and group_id is null)
         or (owner_user_id is null and group_id is not null and public.is_group_member(group_id)))
  );
create policy "managers update buckets" on public.buckets for update
  using (public.can_manage_bucket(id));
create policy "managers delete buckets" on public.buckets for delete
  using (public.can_manage_bucket(id));

create policy "participants read bucket members" on public.bucket_members for select
  using (public.can_view_bucket(bucket_id));
create policy "managers write bucket members" on public.bucket_members for all
  using (public.can_manage_bucket(bucket_id)) with check (public.can_manage_bucket(bucket_id));
create policy "members leave buckets" on public.bucket_members for delete
  using (user_id = auth.uid());

create policy "participants read categories" on public.bucket_categories for select
  using (public.can_view_bucket(bucket_id));
create policy "managers write categories" on public.bucket_categories for all
  using (public.can_manage_bucket(bucket_id)) with check (public.can_manage_bucket(bucket_id));

create policy "participants read bucket items" on public.bucket_items for select
  using (public.can_view_bucket(bucket_id));
create policy "managers write bucket items" on public.bucket_items for all
  using (public.can_manage_bucket(bucket_id)) with check (public.can_manage_bucket(bucket_id));

create policy "participants read nominations" on public.nominations for select
  using (exists (
    select 1 from public.bucket_items bi
    where bi.id = bucket_item_id and public.can_view_bucket(bi.bucket_id)
  ));
create policy "managers write nominations" on public.nominations for all
  using (exists (
    select 1 from public.bucket_items bi
    where bi.id = bucket_item_id and public.can_manage_bucket(bi.bucket_id)
  ))
  with check (exists (
    select 1 from public.bucket_items bi
    join public.bucket_categories bc on bc.bucket_id = bi.bucket_id
    where bi.id = bucket_item_id and bc.id = category_id and public.can_manage_bucket(bi.bucket_id)
  ));

create policy "participants read item sources" on public.bucket_item_sources for select
  using (exists (
    select 1 from public.bucket_items bi
    where bi.id = bucket_item_id and public.can_view_bucket(bi.bucket_id)
  ));
create policy "managers write item sources" on public.bucket_item_sources for all
  using (exists (
    select 1 from public.bucket_items bi
    where bi.id = bucket_item_id and public.can_manage_bucket(bi.bucket_id)
  ))
  with check (exists (
    select 1 from public.bucket_items bi
    where bi.id = bucket_item_id and public.can_manage_bucket(bi.bucket_id)
  ));

create policy "read own, group-mate or bucket-mate activity" on public.activity_logs for select
  using (user_id = auth.uid() or public.shares_group_with(user_id) or public.shares_bucket_with(user_id));
create policy "write own activity" on public.activity_logs for insert
  with check (user_id = auth.uid());
create policy "update own activity" on public.activity_logs for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "delete own activity" on public.activity_logs for delete
  using (user_id = auth.uid());

grant execute on function public.upsert_movie(integer, text, integer, text, text) to authenticated;
grant execute on function public.add_bucket_items(uuid, uuid[], text) to authenticated;
grant execute on function public.add_custom_items(uuid, text[]) to authenticated;
grant execute on function public.import_nominations(uuid, jsonb, boolean, jsonb) to authenticated;
