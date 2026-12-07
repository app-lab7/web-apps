create table public.kokugo_daily_completion (
  member_id uuid not null references public.kokugo_members(id) on delete cascade,
  practice_date date not null,
  primary key (member_id, practice_date)
);
alter table public.kokugo_daily_completion enable row level security;
revoke all on public.kokugo_daily_completion from anon, authenticated;

create or replace function public.kokugo_read_mypage(p_member uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'label', m.label,
    'notices', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'lesson', n.lesson, 'due', n.due, 'test', n.test,
        'homework', n.homework, 'kanji', n.kanji, 'kanji_pdf_name', n.kanji_pdf_name,
        'homework_pdf_index', n.homework_pdf_index,
        'homework_done', (select ck.done from public.kokugo_checks ck where ck.member_id = m.id and ck.notice_id = n.id)
      ) order by n.lesson desc, n.id)
      from public.kokugo_notices n
      where n.class_id = m.class_id
        and (n.homework <> '' or n.kanji <> '' or n.kanji_pdf_name is not null or n.homework_pdf_index <> '[]'::jsonb)
    ), '[]'::jsonb)
  )
  from public.kokugo_members m where m.id = p_member;
$$;


create function public.kokugo_submit_homework_status(p_member uuid,p_notice uuid,p_done boolean)
returns boolean language sql volatile security definer set search_path = ''
as $$
  with updated as (
    insert into public.kokugo_checks(member_id, notice_id, done)
    select m.id,n.id,p_done
    from public.kokugo_members m
    join public.kokugo_notices n on n.class_id = m.class_id
    where m.id = p_member and n.id = p_notice and p_done is not null
      and (n.homework <> '' or n.homework_pdf_index <> '[]'::jsonb)
    on conflict (member_id, notice_id) do update set done = excluded.done
    returning 1
  ) select exists(select 1 from updated);
$$;

create function public.kokugo_complete_daily_practice(p_member uuid,p_day date)
returns boolean language sql volatile security definer set search_path = ''
as $$
  with eligible as (
    select id from public.kokugo_members
    where id = p_member and p_day = (now() at time zone 'Asia/Tokyo')::date
  ), inserted as (
    insert into public.kokugo_daily_completion(member_id, practice_date)
    select id,p_day from eligible on conflict do nothing
  )
  select exists(select 1 from eligible);
$$;

create function public.kokugo_roster_progress(p_class uuid,p_notice uuid)
returns table(member_id uuid,homework_done boolean,daily_done boolean)
language sql stable security definer set search_path = ''
as $$
  select m.id,coalesce(h.done,false),d.member_id is not null
  from public.kokugo_members m
  join public.kokugo_classes c on c.id = m.class_id
  left join public.kokugo_checks h on h.member_id=m.id and h.notice_id=p_notice
    and exists(select 1 from public.kokugo_notices n where n.id=p_notice and n.class_id=c.id)
  left join public.kokugo_daily_completion d on d.member_id=m.id
    and d.practice_date=(now() at time zone 'Asia/Tokyo')::date
  where c.id=p_class and c.owner_id=(select auth.uid()) and (select public.kokugo_is_teacher());
$$;

revoke all on function public.kokugo_submit_homework_status(uuid,uuid,boolean) from public;
revoke all on function public.kokugo_complete_daily_practice(uuid,date) from public;
revoke all on function public.kokugo_roster_progress(uuid,uuid) from public;
grant execute on function public.kokugo_submit_homework_status(uuid,uuid,boolean) to anon, authenticated;
grant execute on function public.kokugo_complete_daily_practice(uuid,date) to anon, authenticated;
grant execute on function public.kokugo_roster_progress(uuid,uuid) to authenticated;
