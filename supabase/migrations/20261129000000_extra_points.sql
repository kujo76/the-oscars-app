-- "Extras": every movie in a contest is worth the contest's extra_points (e.g. 0.5 for
-- movies nominated at precursor award shows) until it receives nominations in the
-- contest's categories, at which point its nomination weights replace that value.
-- contest_movies.flat_points overrides extra_points for a single un-nominated movie.

alter table public.contests
  add column extra_points numeric(6, 2) not null default 0.5 check (extra_points >= 0);

alter table public.contest_movies
  alter column flat_points drop not null,
  alter column flat_points drop default;

-- Existing rows: 0 meant "no override" under the old additive model.
update public.contest_movies set flat_points = null where flat_points = 0;

drop view public.contest_leaderboard;
drop view public.contest_movie_points;

create view public.contest_movie_points with (security_invoker = true) as
select
  cm.id as contest_movie_id,
  cm.contest_id,
  cm.movie_id,
  cm.flat_points,
  count(n.id)::integer as nomination_count,
  case
    when count(n.id) > 0 then coalesce(sum(cc.weight), 0)
    else coalesce(cm.flat_points, c.extra_points)
  end as points
from public.contest_movies cm
join public.contests c on c.id = cm.contest_id
left join public.nominations n on n.contest_movie_id = cm.id
left join public.contest_categories cc on cc.id = n.category_id
group by cm.id, c.extra_points;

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
