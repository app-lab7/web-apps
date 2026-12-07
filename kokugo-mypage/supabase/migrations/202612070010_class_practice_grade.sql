create or replace function public.kokugo_read_mypage(p_member uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'label', m.label,
    'practice_grade', case when c.title ~ '中学?[2２]([^0-9０-９]|$)' then 2 else 3 end,
    'next_lesson_at', c.next_lesson_at,
    'notices', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'lesson', n.lesson, 'due', n.due, 'test', n.test,
        'homework', n.homework, 'kanji', n.kanji, 'kanji_pdf_name', n.kanji_pdf_name,
        'homework_pdf_index', n.homework_pdf_index,
        'kanji_pdf_index', n.kanji_pdf_index,
        'homework_done', (select ck.done from public.kokugo_checks ck where ck.member_id = m.id and ck.notice_id = n.id)
      ) order by n.lesson desc, n.id)
      from public.kokugo_notices n
      where n.class_id = m.class_id
        and (n.homework <> '' or n.kanji <> '' or n.kanji_pdf_name is not null or n.kanji_pdf_index <> '[]'::jsonb or n.homework_pdf_index <> '[]'::jsonb)
    ), '[]'::jsonb)
  )
  from public.kokugo_members m
  join public.kokugo_classes c on c.id = m.class_id
  where m.id = p_member;
$$;