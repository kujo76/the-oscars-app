-- Bulk import support: tag contest movies with where they came from (e.g. "Golden Globes"),
-- and atomic RPCs for adding many movies and importing a nominations list.

create table public.contest_movie_sources (
  id uuid primary key default gen_random_uuid(),
  contest_movie_id uuid not null references public.contest_movies (id) on delete cascade,
  label text not null check (length(trim(label)) > 0),
  created_at timestamptz not null default now(),
  unique (contest_movie_id, label)
);

alter table public.contest_movie_sources enable row level security;

create policy "members read movie sources" on public.contest_movie_sources for select
  using (exists (
    select 1 from public.contest_movies cm
    where cm.id = contest_movie_id and public.is_group_member(public.contest_group(cm.contest_id))
  ));
create policy "managers write movie sources" on public.contest_movie_sources for all
  using (exists (
    select 1 from public.contest_movies cm
    where cm.id = contest_movie_id and public.can_manage_contest(cm.contest_id)
  ))
  with check (exists (
    select 1 from public.contest_movies cm
    where cm.id = contest_movie_id and public.can_manage_contest(cm.contest_id)
  ));

-- Add movies (already cached via upsert_movie) to a contest, optionally tagging a source.
-- Returns how many movies were newly added.
create function public.add_contest_movies(p_contest uuid, p_movie_ids uuid[], p_source text default null)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_added integer;
  v_source text := nullif(trim(coalesce(p_source, '')), '');
begin
  if not public.can_manage_contest(p_contest) then
    raise exception 'not allowed to manage this contest';
  end if;

  with ins as (
    insert into contest_movies (contest_id, movie_id)
    select p_contest, m from unnest(p_movie_ids) as m
    on conflict (contest_id, movie_id) do nothing
    returning 1
  )
  select count(*) into v_added from ins;

  if v_source is not null then
    insert into contest_movie_sources (contest_movie_id, label)
    select cm.id, v_source from contest_movies cm
    where cm.contest_id = p_contest and cm.movie_id = any (p_movie_ids)
    on conflict (contest_movie_id, label) do nothing;
  end if;

  return v_added;
end;
$$;

-- Import nominations: p_rows is a JSON array of
--   { "category_id": uuid, "movie_id": uuid, "nominee_label": text | null }
-- Movies not yet in the contest are added. With p_replace, existing nominations in the
-- imported categories are removed first, so re-running an import doesn't duplicate.
create function public.import_nominations(p_contest uuid, p_rows jsonb, p_replace boolean default true)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_count integer;
begin
  if not public.can_manage_contest(p_contest) then
    raise exception 'not allowed to manage this contest';
  end if;

  create temp table _rows on commit drop as
  select (r ->> 'category_id')::uuid as category_id,
         (r ->> 'movie_id')::uuid as movie_id,
         nullif(trim(coalesce(r ->> 'nominee_label', '')), '') as nominee_label,
         ord
  from jsonb_array_elements(p_rows) with ordinality as t(r, ord);

  if exists (
    select 1 from _rows r
    left join contest_categories cc on cc.id = r.category_id and cc.contest_id = p_contest
    where cc.id is null
  ) then
    raise exception 'category does not belong to this contest';
  end if;

  insert into contest_movies (contest_id, movie_id)
  select distinct p_contest, movie_id from _rows
  on conflict (contest_id, movie_id) do nothing;

  if p_replace then
    delete from nominations where category_id in (select distinct category_id from _rows);
  end if;

  insert into nominations (category_id, contest_movie_id, nominee_label)
  select r.category_id, cm.id, r.nominee_label
  from _rows r
  join contest_movies cm on cm.contest_id = p_contest and cm.movie_id = r.movie_id
  order by r.ord;
  get diagnostics v_count = row_count;

  return v_count;
end;
$$;

grant execute on function public.add_contest_movies(uuid, uuid[], text) to authenticated;
grant execute on function public.import_nominations(uuid, jsonb, boolean) to authenticated;
