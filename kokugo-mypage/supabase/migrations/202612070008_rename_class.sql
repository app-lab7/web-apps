create function public.kokugo_rename_class(p_class uuid,p_title text)
returns boolean language sql volatile security definer set search_path = ''
as $$
  with renamed as (
    update public.kokugo_classes
    set title=btrim(p_title)
    where id=p_class and owner_id=(select auth.uid()) and (select public.kokugo_is_teacher())
      and char_length(btrim(p_title)) between 1 and 80
    returning 1
  ) select exists(select 1 from renamed);
$$;
revoke all on function public.kokugo_rename_class(uuid,text) from public,anon;
grant execute on function public.kokugo_rename_class(uuid,text) to authenticated;
