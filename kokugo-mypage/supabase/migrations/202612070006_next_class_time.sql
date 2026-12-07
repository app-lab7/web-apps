alter table public.kokugo_classes add column next_lesson_at timestamptz;

create or replace function public.kokugo_read_mypage(p_member uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'label', m.label,
    'next_lesson_at', c.next_lesson_at,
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
  from public.kokugo_members m
  join public.kokugo_classes c on c.id = m.class_id
  where m.id = p_member;
$$;



create function public.kokugo_set_next_lesson(p_class uuid,p_start timestamptz)
returns boolean language sql volatile security definer set search_path = ''
as $$
  with saved as (
    update public.kokugo_classes
    set next_lesson_at=p_start
    where id=p_class and owner_id=(select auth.uid()) and (select public.kokugo_is_teacher())
    returning 1
  ) select exists(select 1 from saved);
$$;
revoke all on function public.kokugo_set_next_lesson(uuid,timestamptz) from public, anon;
grant execute on function public.kokugo_set_next_lesson(uuid,timestamptz) to authenticated;
