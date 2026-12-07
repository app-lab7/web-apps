create table public.kokugo_student_goals (
  id uuid primary key,
  member_id uuid not null references public.kokugo_members(id) on delete cascade,
  goal text not null check(char_length(goal) between 1 and 1000),
  done boolean not null default false,
  created_at timestamptz not null default now()
);
create index kokugo_student_goals_member_idx on public.kokugo_student_goals(member_id,created_at,id);
alter table public.kokugo_student_goals enable row level security;
revoke all on public.kokugo_student_goals from public,anon,authenticated;
grant select on public.kokugo_student_goals to authenticated;
create policy kokugo_teacher_reads_goals on public.kokugo_student_goals
for select to authenticated using (
  (select public.kokugo_is_teacher()) and exists(
    select 1 from public.kokugo_members m join public.kokugo_classes c on c.id=m.class_id
    where m.id=member_id and c.owner_id=(select auth.uid())
  )
);

insert into public.kokugo_student_goals(id,member_id,goal)
select gen_random_uuid(),member_id,btrim(goal) from public.kokugo_goals
where char_length(btrim(goal)) between 1 and 1000;

create table public.kokugo_goal_links (
  member_id uuid primary key references public.kokugo_members(id) on delete cascade,
  secret text not null unique default (replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-',''))
);
alter table public.kokugo_goal_links enable row level security;
revoke all on public.kokugo_goal_links from public,anon,authenticated;

create function public.kokugo_issue_goal_link(p_member uuid)
returns text language sql volatile security definer set search_path = ''
as $$
  insert into public.kokugo_goal_links(member_id)
  select m.id from public.kokugo_members m join public.kokugo_classes c on c.id=m.class_id
  where m.id=p_member and c.owner_id=(select auth.uid()) and (select public.kokugo_is_teacher())
  on conflict(member_id) do update set member_id=excluded.member_id
  returning secret;
$$;

create function public.kokugo_read_shared_goals(p_member uuid,p_secret text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select jsonb_agg(jsonb_build_object('id',g.id,'goal',g.goal,'done',g.done) order by g.created_at,g.id)
    from public.kokugo_student_goals g where g.member_id=link.member_id
  ),'[]'::jsonb)
  from public.kokugo_goal_links link where link.member_id=p_member and link.secret=p_secret;
$$;

create function public.kokugo_add_shared_goal(p_member uuid,p_secret text,p_id uuid,p_goal text)
returns boolean language sql volatile security definer set search_path = ''
as $$
  with authorized as (
    select member_id from public.kokugo_goal_links where member_id=p_member and secret=p_secret
  ), added as (
    insert into public.kokugo_student_goals(id,member_id,goal)
    select p_id,member_id,btrim(p_goal) from authorized
    where p_id is not null and char_length(btrim(p_goal)) between 1 and 1000
    on conflict(id) do nothing returning 1
  )
  select exists(select 1 from added) or exists(
    select 1 from public.kokugo_student_goals g join authorized a on a.member_id=g.member_id
    where g.id=p_id and g.goal=btrim(p_goal)
  );
$$;

create function public.kokugo_set_shared_goal_done(p_member uuid,p_secret text,p_goal_id uuid,p_done boolean)
returns boolean language sql volatile security definer set search_path = ''
as $$
  with saved as (
    update public.kokugo_student_goals g set done=p_done
    from public.kokugo_goal_links link
    where g.id=p_goal_id and g.member_id=link.member_id and link.member_id=p_member
      and link.secret=p_secret and p_done is not null returning 1
  ) select exists(select 1 from saved);
$$;

create function public.kokugo_roster_progress_with_goals(p_class uuid,p_notice uuid)
returns table(member_id uuid,homework_done boolean,daily_done boolean,goal_count bigint,goals_done bigint)
language sql stable set search_path = ''
as $$
  select progress.member_id,progress.homework_done,progress.daily_done,counts.total,counts.done
  from public.kokugo_roster_progress(p_class,p_notice) progress
  cross join lateral (
    select count(*) as total,count(*) filter(where g.done) as done from public.kokugo_student_goals g
    where g.member_id=progress.member_id
  ) counts;
$$;

revoke all on function public.kokugo_issue_goal_link(uuid) from public,anon;
revoke all on function public.kokugo_read_shared_goals(uuid,text) from public;
revoke all on function public.kokugo_add_shared_goal(uuid,text,uuid,text) from public;
revoke all on function public.kokugo_set_shared_goal_done(uuid,text,uuid,boolean) from public;
revoke all on function public.kokugo_roster_progress_with_goals(uuid,uuid) from public,anon;
grant execute on function public.kokugo_issue_goal_link(uuid) to authenticated;
grant execute on function public.kokugo_read_shared_goals(uuid,text) to anon,authenticated;
grant execute on function public.kokugo_add_shared_goal(uuid,text,uuid,text) to anon,authenticated;
grant execute on function public.kokugo_set_shared_goal_done(uuid,text,uuid,boolean) to anon,authenticated;
grant execute on function public.kokugo_roster_progress_with_goals(uuid,uuid) to authenticated;
