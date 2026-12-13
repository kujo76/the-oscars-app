-- App admins and people added by an admin.
--
-- An app admin can add people who haven't signed up yet (e.g. last year's contestants), put
-- them in groups, and "view as" them to enter what they've seen. Each person is a real auth
-- user (created by the `admin` Edge Function), so linking their email later makes the account
-- theirs: they sign in with that email and find their history waiting. If they signed up on
-- their own first, the admin merges the added person into their account instead.
--
-- profiles.added_by marks a person an admin added; profiles.email is null until an email is
-- linked (their auth user has a placeholder address on the .invalid domain until then).

alter table public.profiles
  add column is_app_admin boolean not null default false,
  add column added_by uuid references public.profiles (id) on delete set null;

create function public.is_app_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_app_admin from profiles where id = auth.uid()), false);
$$;

-- People can edit their own profile, but not make themselves admins or change who added them.
-- (Security-definer functions and the service role run as other roles, so they can.)
create function public.protect_profile_flags() returns trigger
language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon')
     and (new.is_app_admin is distinct from old.is_app_admin or new.added_by is distinct from old.added_by) then
    raise exception 'Only an app admin can change that' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger protect_profile_flags
  before update on public.profiles
  for each row execute function public.protect_profile_flags();

create function public.require_app_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_app_admin() then
    raise exception 'App admins only' using errcode = '42501';
  end if;
end;
$$;

-- Everyone, with their groups, for the admin's People screen.
create function public.admin_people()
returns table (
  id uuid,
  display_name text,
  email text,
  is_app_admin boolean,
  added_by uuid,
  created_at timestamptz,
  groups jsonb
)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_app_admin();
  return query
    select p.id, p.display_name, p.email, p.is_app_admin, p.added_by, p.created_at,
      coalesce(
        (select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'role', gm.role) order by g.name)
         from group_members gm join groups g on g.id = gm.group_id
         where gm.user_id = p.id),
        '[]'::jsonb)
    from profiles p
    order by lower(p.display_name);
end;
$$;

create function public.admin_groups()
returns table (id uuid, name text)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_app_admin();
  return query select g.id, g.name from groups g order by lower(g.name);
end;
$$;

create function public.admin_rename_person(p_user uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_app_admin();
  if coalesce(trim(p_name), '') = '' then
    raise exception 'A name is required';
  end if;
  update profiles set display_name = trim(p_name) where id = p_user;
end;
$$;

-- Add someone to a group as a member, or take them out (never the group's owner).
create function public.admin_set_group_member(p_user uuid, p_group uuid, p_member boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_app_admin();
  if p_member then
    insert into group_members (group_id, user_id) values (p_group, p_user) on conflict do nothing;
  else
    if exists (select 1 from groups where id = p_group and owner_id = p_user) then
      raise exception 'The group owner can''t be removed';
    end if;
    delete from group_members where group_id = p_group and user_id = p_user;
  end if;
end;
$$;

-- Move everything an added person has (seen history, groups, buckets) onto another account,
-- e.g. when they signed up themselves before an admin linked their email. When both accounts
-- saw the same thing, the other account's entry is kept, filling in a missing rating/review.
-- The Edge Function then deletes the added person's (now empty) user.
create function public.admin_merge_person(p_from uuid, p_into uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_app_admin();
  if p_from = p_into then
    raise exception 'Pick two different people';
  end if;
  if not exists (select 1 from profiles where id = p_from and added_by is not null) then
    raise exception 'Only a person an admin added can be merged into another account';
  end if;
  if not exists (select 1 from profiles where id = p_into) then
    raise exception 'That account doesn''t exist';
  end if;

  update activity_logs t
  set rating = coalesce(t.rating, f.rating),
      review = coalesce(t.review, f.review),
      watched_at = least(t.watched_at, f.watched_at)
  from activity_logs f
  where f.user_id = p_from and t.user_id = p_into and t.item_id = f.item_id;
  delete from activity_logs f
  where f.user_id = p_from
    and exists (select 1 from activity_logs t where t.user_id = p_into and t.item_id = f.item_id);
  update activity_logs set user_id = p_into where user_id = p_from;

  insert into group_members (group_id, user_id, role, joined_at)
  select group_id, p_into, role, joined_at from group_members where user_id = p_from
  on conflict do nothing;
  delete from group_members where user_id = p_from;

  insert into bucket_members (bucket_id, user_id, role, joined_at)
  select bucket_id, p_into, role, joined_at from bucket_members where user_id = p_from
  on conflict do nothing;
  delete from bucket_members where user_id = p_from;

  update buckets set owner_user_id = p_into where owner_user_id = p_from;
  update buckets set created_by = p_into where created_by = p_from;
  update groups set owner_id = p_into where owner_id = p_from;
  update group_invites set invited_by = p_into where invited_by = p_from;
  update group_invites set accepted_by = p_into where accepted_by = p_from;
  update profiles set added_by = p_into where added_by = p_from;
end;
$$;

-- What admins did (adding people, linking emails, viewing as someone). Written by the Edge
-- Function with the service role; admins can read it.
create table public.admin_actions (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references public.profiles (id) on delete set null,
  action text not null,
  target_id uuid,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);

alter table public.admin_actions enable row level security;

create policy "app admins read admin actions" on public.admin_actions for select
  using (public.is_app_admin());
