create table public.kokugo_grade_three_lessons (
  starts_at timestamptz primary key,
  ends_at timestamptz not null check(ends_at>starts_at),
  units numeric not null check(units>0)
);
insert into public.kokugo_grade_three_lessons(starts_at,ends_at,units) values
('2026-12-09 20:30+09','2026-12-09 22:00+09',1.5),
('2026-12-16 20:30+09','2026-12-16 22:00+09',1.5),
('2026-12-23 20:30+09','2026-12-23 22:00+09',1.5),
('2026-12-24 10:30+09','2026-12-24 12:40+09',2),
('2026-12-26 15:30+09','2026-12-26 17:00+09',1.5),
('2026-12-29 10:30+09','2026-12-29 12:40+09',2),
('2027-01-05 10:30+09','2027-01-05 12:40+09',2),
('2027-01-06 10:30+09','2027-01-06 12:40+09',2),
('2027-01-06 20:30+09','2027-01-06 22:00+09',1.5),
('2027-01-13 20:30+09','2027-01-13 22:00+09',1.5),
('2027-01-16 15:30+09','2027-01-16 17:00+09',1.5),
('2027-01-27 20:30+09','2027-01-27 22:00+09',1.5);
alter table public.kokugo_grade_three_lessons enable row level security;
revoke all on public.kokugo_grade_three_lessons from public,anon,authenticated;
grant select on public.kokugo_grade_three_lessons to authenticated;
create policy kokugo_teacher_reads_grade_three_lessons on public.kokugo_grade_three_lessons
for select to authenticated using ((select public.kokugo_is_teacher()));

alter table public.kokugo_classes
  add column lesson_auto boolean not null default false,
  add column lesson_messages jsonb not null default '{}'::jsonb;

create function public.kokugo_lesson_message_key(p_start timestamptz)
returns text language sql stable set search_path=''
as $$ select to_char(p_start at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'); $$;

create function public.kokugo_save_lesson_notice(p_class uuid,p_auto boolean,p_start timestamptz,p_message text)
returns boolean language sql volatile security definer set search_path=''
as $$
  with saved as (
    update public.kokugo_classes c set
      lesson_auto=p_auto,
      next_lesson_at=case when p_auto then c.next_lesson_at else p_start end,
      lesson_messages=case when p_start is null then c.lesson_messages
        when btrim(p_message)='' then c.lesson_messages-public.kokugo_lesson_message_key(p_start)
        else jsonb_set(c.lesson_messages,array[public.kokugo_lesson_message_key(p_start)],to_jsonb(btrim(p_message)),true)
      end
    where c.id=p_class and c.owner_id=(select auth.uid()) and (select public.kokugo_is_teacher())
      and p_auto is not null and p_message is not null and char_length(p_message)<=2000
      and (
        (p_auto and c.title ~ '中(学(校)?)?[[:space:]]*[3３三]([^0-9０-９]|$)'
          and (p_start is null or exists(select 1 from public.kokugo_grade_three_lessons s where s.starts_at=p_start and s.ends_at>now())))
        or (not p_auto and (p_start is null or p_start>now()))
      )
    returning 1
  ) select exists(select 1 from saved);
$$;

create function public.kokugo_read_lesson_notice(p_member uuid)
returns jsonb language sql stable security definer set search_path=''
as $$
  select jsonb_build_object(
    'start',case when mode.automatic then slot.starts_at else c.next_lesson_at end,
    'end',slot.ends_at,
    'server_now',now(),
    'message',c.lesson_messages->>public.kokugo_lesson_message_key(
      case when mode.automatic then slot.starts_at else c.next_lesson_at end
    )
  )
  from public.kokugo_members m join public.kokugo_classes c on c.id=m.class_id
  cross join lateral (select c.lesson_auto and c.title ~ '中(学(校)?)?[[:space:]]*[3３三]([^0-9０-９]|$)' as automatic) mode
  left join lateral (
    select s.starts_at,s.ends_at from public.kokugo_grade_three_lessons s
    where mode.automatic and s.ends_at>now() order by s.starts_at limit 1
  ) slot on true
  where m.id=p_member;
$$;
revoke all on function public.kokugo_save_lesson_notice(uuid,boolean,timestamptz,text) from public,anon;
revoke all on function public.kokugo_read_lesson_notice(uuid) from public;
grant execute on function public.kokugo_save_lesson_notice(uuid,boolean,timestamptz,text) to authenticated;
grant execute on function public.kokugo_read_lesson_notice(uuid) to anon,authenticated;
