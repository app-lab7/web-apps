create function public.kokugo_edit_shared_goal(p_member uuid,p_secret text,p_goal_id uuid,p_goal text)
returns boolean language sql volatile security definer set search_path=''
as $$
  with saved as (
    update public.kokugo_student_goals g set goal=btrim(p_goal)
    from public.kokugo_goal_links link
    where g.id=p_goal_id and g.member_id=link.member_id and link.member_id=p_member
      and link.secret=p_secret and char_length(btrim(p_goal)) between 1 and 1000
    returning 1
  ) select exists(select 1 from saved);
$$;
create function public.kokugo_delete_shared_goal(p_member uuid,p_secret text,p_goal_id uuid)
returns boolean language sql volatile security definer set search_path=''
as $$
  with removed as (
    delete from public.kokugo_student_goals g using public.kokugo_goal_links link
    where g.id=p_goal_id and g.member_id=link.member_id and link.member_id=p_member
      and link.secret=p_secret
    returning 1
  ) select exists(select 1 from removed);
$$;
revoke all on function public.kokugo_edit_shared_goal(uuid,text,uuid,text) from public;
revoke all on function public.kokugo_delete_shared_goal(uuid,text,uuid) from public;
grant execute on function public.kokugo_edit_shared_goal(uuid,text,uuid,text) to anon,authenticated;
grant execute on function public.kokugo_delete_shared_goal(uuid,text,uuid) to anon,authenticated;
