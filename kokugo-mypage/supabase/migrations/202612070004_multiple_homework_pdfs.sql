create function public.kokugo_homework_pdf_index(files jsonb)
returns jsonb language sql immutable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', pdf->>'id', 'name', pdf->>'name') order by ord), '[]'::jsonb)
  from jsonb_array_elements(files) with ordinality as entry(pdf, ord);
$$;

create function public.kokugo_homework_pdfs_valid(files jsonb)
returns boolean language sql immutable set search_path = ''
as $$
  select count(*) <= 10
    and count(*) = count(distinct pdf->>'id')
    and coalesce(sum(char_length(pdf->>'data')), 0) <= 13981040
    and coalesce(bool_and(coalesce(
      pdf->>'id' ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
      and char_length(pdf->>'name') between 1 and 180
      and char_length(pdf->>'data') <= 6990508
      and pdf->>'data' like 'JVBERi0%', false)), true)
  from jsonb_array_elements(files) as entry(pdf);
$$;

alter table public.kokugo_notices
  add column homework_pdfs jsonb not null default '[]'::jsonb,
  add column homework_pdf_index jsonb generated always as (public.kokugo_homework_pdf_index(homework_pdfs)) stored,
  add constraint kokugo_homework_pdfs_valid check (public.kokugo_homework_pdfs_valid(homework_pdfs));

create or replace function public.kokugo_read_mypage(p_member uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'label', m.label,
    'notices', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'lesson', n.lesson, 'due', n.due, 'test', n.test,
        'homework', n.homework, 'kanji', n.kanji, 'kanji_pdf_name', n.kanji_pdf_name,
        'homework_pdf_index', n.homework_pdf_index
      ) order by n.lesson desc, n.id)
      from public.kokugo_notices n
      where n.class_id = m.class_id
        and (n.homework <> '' or n.kanji <> '' or n.kanji_pdf_name is not null or n.homework_pdf_index <> '[]'::jsonb)
    ), '[]'::jsonb)
  )
  from public.kokugo_members m where m.id = p_member;
$$;

create function public.kokugo_read_homework_pdf(p_member uuid, p_notice uuid, p_pdf uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select entry.pdf->>'data'
  from public.kokugo_notices n
  join public.kokugo_classes c on c.id = n.class_id
  cross join lateral jsonb_array_elements(n.homework_pdfs) as entry(pdf)
  where n.id = p_notice and entry.pdf->>'id' = p_pdf::text
    and (
      (p_member is null and c.owner_id = (select auth.uid()))
      or exists (select 1 from public.kokugo_members m where m.id = p_member and m.class_id = n.class_id)
    );
$$;
revoke all on function public.kokugo_read_homework_pdf(uuid,uuid,uuid) from public;
grant execute on function public.kokugo_read_homework_pdf(uuid,uuid,uuid) to anon, authenticated;
