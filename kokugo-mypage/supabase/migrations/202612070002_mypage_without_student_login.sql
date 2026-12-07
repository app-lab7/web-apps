create function public.kokugo_read_mypage(p_member uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'label', m.label,
    'notices', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'lesson', n.lesson, 'due', n.due, 'test', n.test,
        'homework', n.homework, 'kanji', n.kanji
      ) order by n.lesson desc, n.id)
      from public.kokugo_notices n
      where n.class_id = m.class_id and (n.homework <> '' or n.kanji <> '')
    ), '[]'::jsonb)
  )
  from public.kokugo_members m
  where m.id = p_member;
$$;

revoke all on function public.kokugo_read_mypage(uuid) from public;
grant execute on function public.kokugo_read_mypage(uuid) to anon, authenticated;
