create function public.kokugo_delete_class(p_class uuid)
returns boolean language sql volatile security definer set search_path = ''
as $$
  with removed as (
    delete from public.kokugo_classes
    where id=p_class and owner_id=(select auth.uid()) and (select public.kokugo_is_teacher())
    returning 1
  ) select exists(select 1 from removed);
$$;
revoke all on function public.kokugo_delete_class(uuid) from public,anon;
grant execute on function public.kokugo_delete_class(uuid) to authenticated;
