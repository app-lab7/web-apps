create table kokugo_enrollment.teachers (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table kokugo_enrollment.teachers enable row level security;

insert into kokugo_enrollment.teachers(user_id)
select distinct c.owner_id from public.kokugo_classes c join auth.users u on u.id = c.owner_id;

create function public.kokugo_is_teacher()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from kokugo_enrollment.teachers where user_id = (select auth.uid())
  );
$$;
revoke all on function public.kokugo_is_teacher() from public, anon;
grant execute on function public.kokugo_is_teacher() to authenticated;

alter policy owner_create on public.kokugo_classes to authenticated
with check (owner_id = (select auth.uid()) and (select public.kokugo_is_teacher()));
alter policy owner_manage on public.kokugo_members to authenticated
using ((select public.kokugo_is_teacher()) and exists (
  select 1 from public.kokugo_classes c where c.id = class_id and c.owner_id = (select auth.uid())
))
with check ((select public.kokugo_is_teacher()) and exists (
  select 1 from public.kokugo_classes c where c.id = class_id and c.owner_id = (select auth.uid())
));
revoke execute on function public.kokugo_claim_member(uuid) from public, anon, authenticated;
revoke execute on function kokugo_enrollment.claim_member(uuid) from public, anon, authenticated;
