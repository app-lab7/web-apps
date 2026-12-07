create table public.kokugo_test_results (
  member_id uuid not null references public.kokugo_members(id) on delete cascade,
  notice_id uuid not null references public.kokugo_notices(id) on delete cascade,
  score integer not null,
  max_score integer not null,
  primary key(member_id,notice_id),
  check(max_score>0 and score between 0 and max_score)
);
alter table public.kokugo_test_results enable row level security;
revoke all on public.kokugo_test_results from public,anon,authenticated;
grant select on public.kokugo_test_results to authenticated;
create policy kokugo_teacher_reads_test_results on public.kokugo_test_results
for select to authenticated using (
  (select public.kokugo_is_teacher()) and exists(
    select 1 from public.kokugo_members m join public.kokugo_classes c on c.id=m.class_id
    where m.id=member_id and c.owner_id=(select auth.uid())
  )
);

create function public.kokugo_read_shared_test_results(p_member uuid,p_secret text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select jsonb_agg(jsonb_build_object('notice_id',r.notice_id,'score',r.score,'max_score',r.max_score))
    from public.kokugo_test_results r where r.member_id=link.member_id
  ),'[]'::jsonb)
  from public.kokugo_goal_links link where link.member_id=p_member and link.secret=p_secret;
$$;

create function public.kokugo_save_shared_test_result(p_member uuid,p_secret text,p_notice uuid,p_score integer,p_max integer)
returns boolean language sql volatile security definer set search_path = ''
as $$
  with saved as (
    insert into public.kokugo_test_results(member_id,notice_id,score,max_score)
    select m.id,n.id,p_score,p_max
    from public.kokugo_goal_links link
    join public.kokugo_members m on m.id=link.member_id
    join public.kokugo_notices n on n.class_id=m.class_id
    where link.member_id=p_member and link.secret=p_secret and n.id=p_notice
      and (n.kanji <> '' or n.kanji_pdf_name is not null or n.kanji_pdf_index <> '[]'::jsonb)
      and p_max>0 and p_score between 0 and p_max
    on conflict(member_id,notice_id) do update set score=excluded.score,max_score=excluded.max_score
    returning 1
  ) select exists(select 1 from saved);
$$;
revoke all on function public.kokugo_read_shared_test_results(uuid,text) from public;
revoke all on function public.kokugo_save_shared_test_result(uuid,text,uuid,integer,integer) from public;
grant execute on function public.kokugo_read_shared_test_results(uuid,text) to anon,authenticated;
grant execute on function public.kokugo_save_shared_test_result(uuid,text,uuid,integer,integer) to anon,authenticated;
