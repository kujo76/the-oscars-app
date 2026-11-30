-- import_nominations can now create categories that don't exist yet, in the same transaction.
--   p_new_categories: [{ "key": text, "name": text, "weight": number }]
--   p_rows: [{ "category_id": uuid } or { "category_key": text }, "movie_id": uuid, "nominee_label": text | null]
-- Rows reference a new category by its key.

drop function public.import_nominations(uuid, jsonb, boolean);

create function public.import_nominations(
  p_contest uuid,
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
  if not public.can_manage_contest(p_contest) then
    raise exception 'not allowed to manage this contest';
  end if;

  create temp table _keys (key text primary key, category_id uuid) on commit drop;
  select coalesce(max(sort_order), 0) into v_order from contest_categories where contest_id = p_contest;
  for nc in
    select c ->> 'key' as key, c ->> 'name' as name, (c ->> 'weight')::numeric as weight
    from jsonb_array_elements(p_new_categories) with ordinality as t(c, ord)
    order by ord
  loop
    v_order := v_order + 1;
    insert into contest_categories (contest_id, name, weight, sort_order)
    values (p_contest, trim(nc.name), coalesce(nc.weight, 1), v_order)
    returning id into v_id;
    insert into _keys values (nc.key, v_id);
  end loop;

  create temp table _rows on commit drop as
  select coalesce((x ->> 'category_id')::uuid, k.category_id) as category_id,
         (x ->> 'movie_id')::uuid as movie_id,
         nullif(trim(coalesce(x ->> 'nominee_label', '')), '') as nominee_label,
         ord
  from jsonb_array_elements(p_rows) with ordinality as t(x, ord)
  left join _keys k on k.key = x ->> 'category_key';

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

grant execute on function public.import_nominations(uuid, jsonb, boolean, jsonb) to authenticated;
