alter table public.kokugo_notices
  add column kanji_pdf_name text,
  add column kanji_pdf_data text,
  add constraint kokugo_kanji_pdf_valid check (
    (kanji_pdf_name is null and kanji_pdf_data is null) or
    (kanji_pdf_name is not null and char_length(kanji_pdf_name) between 1 and 180
      and kanji_pdf_data is not null and char_length(kanji_pdf_data) <= 6990508
      and kanji_pdf_data like 'JVBERi0%')
  );

create or replace function public.kokugo_read_mypage(p_member uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'label', m.label,
    'notices', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'lesson', n.lesson, 'due', n.due, 'test', n.test,
        'homework', n.homework, 'kanji', n.kanji, 'kanji_pdf_name', n.kanji_pdf_name
      ) order by n.lesson desc, n.id)
      from public.kokugo_notices n
      where n.class_id = m.class_id
        and (n.homework <> '' or n.kanji <> '' or n.kanji_pdf_name is not null)
    ), '[]'::jsonb)
  )
  from public.kokugo_members m where m.id = p_member;
$$;

create function public.kokugo_read_kanji_pdf(p_member uuid,p_notice uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select n.kanji_pdf_data
  from public.kokugo_members m
  join public.kokugo_notices n on n.class_id = m.class_id
  where m.id = p_member and n.id = p_notice;
$$;
revoke all on function public.kokugo_read_kanji_pdf(uuid,uuid) from public;
grant execute on function public.kokugo_read_kanji_pdf(uuid,uuid) to anon, authenticated;
