create table public.kokugo_kanji_catalog (
  grade smallint not null check (grade in (2,3)),
  unit smallint not null check (unit between 1 and 26),
  title text not null check (char_length(title) between 1 and 120),
  question_pdf text not null check (question_pdf like 'JVBERi0%' and char_length(question_pdf) <= 6990508),
  answer_pdf text not null check (answer_pdf like 'JVBERi0%' and char_length(answer_pdf) <= 6990508),
  primary key (grade,unit)
);
alter table public.kokugo_kanji_catalog enable row level security;
revoke all on public.kokugo_kanji_catalog from public,anon,authenticated;
grant select on public.kokugo_kanji_catalog to authenticated;
create policy kokugo_teachers_read_kanji_catalog on public.kokugo_kanji_catalog
for select to authenticated using ((select public.kokugo_is_teacher()));
