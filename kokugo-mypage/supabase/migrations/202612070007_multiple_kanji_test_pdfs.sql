alter table public.kokugo_notices
  add column kanji_pdfs jsonb not null default '[]'::jsonb,
  add column kanji_pdf_index jsonb generated always as (public.kokugo_homework_pdf_index(kanji_pdfs)) stored,
  add constraint kokugo_kanji_pdfs_valid check (public.kokugo_homework_pdfs_valid(kanji_pdfs));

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




create function public.kokugo_read_kanji_pdf_attachment(p_member uuid,p_notice uuid,p_pdf uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select entry.pdf->>'data'
  from public.kokugo_notices n
  join public.kokugo_classes c on c.id=n.class_id
  cross join lateral jsonb_array_elements(n.kanji_pdfs) as entry(pdf)
  where n.id=p_notice and entry.pdf->>'id'=p_pdf::text
    and (
      (p_member is null and c.owner_id=(select auth.uid()))
      or exists(select 1 from public.kokugo_members m where m.id=p_member and m.class_id=n.class_id)
    );
$$;
revoke all on function public.kokugo_read_kanji_pdf_attachment(uuid,uuid,uuid) from public;
grant execute on function public.kokugo_read_kanji_pdf_attachment(uuid,uuid,uuid) to anon,authenticated;
