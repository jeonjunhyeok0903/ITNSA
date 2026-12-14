-- MySW: WSC 메뉴를 쓸 수 있는 멤버 목록. 관리자가 앱 설정 화면에서 친구를 바로 추가·삭제할 수 있게 한다.
--
-- 실행 방법 (한 번만. 여러 번 실행해도 괜찮고 멤버 목록은 그대로 남는다)
--   1. 아래 "여기에_관리자_사용자_코드"를 내 코드로 바꾸기 (MySW 설정 → 내 사용자 코드 → 복사)
--      Vercel 환경변수 MYSW_WSC_USERS와 같은 값이어야 한다. 관리자가 여러 명이면 쉼표로 잇기
--   2. Supabase 대시보드 → SQL Editor → 전부 붙여넣고 Run → 맨 아래 결과에 관리자 이메일이 나오면 성공
-- 실제 코드는 이 파일에 저장(커밋)하지 말 것.
--
-- 앱 서버에는 DB 전체 권한 키(service role)가 없어서, 누가 관리자인지는 DB도 직접 알고 있어야 한다.
-- 그래야 누군가 Supabase 주소로 직접 요청해도 자기 자신을 멤버로 추가할 수 없다.

-- 1) 관리자 (이 SQL로만 바꿀 수 있고, 앱이나 직접 요청으로는 읽지도 고치지도 못한다)
create table if not exists public.wsc_admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table public.wsc_admins enable row level security; -- 규칙을 하나도 안 만들어서 전부 거부
revoke all on public.wsc_admins from public, anon, authenticated;

do $$
declare
  codes text := '여기에_관리자_사용자_코드';
  list text[];
  c text;
begin
  if codes like '여기에%' then
    -- 이미 관리자를 등록해 둔 상태에서 그대로 다시 실행하면 관리자는 건드리지 않는다
    if exists (select 1 from public.wsc_admins) then
      return;
    end if;
    raise exception '"여기에_관리자_사용자_코드"를 내 사용자 코드로 바꾼 뒤 다시 실행하세요. (MySW 설정 → 내 사용자 코드)';
  end if;

  list := array_remove(regexp_split_to_array(lower(codes), '[\s,]+'), '');
  if coalesce(cardinality(list), 0) = 0 then
    raise exception '관리자 코드가 비어 있어요.';
  end if;
  foreach c in array list loop
    if c !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception '사용자 코드 모양이 아니에요: %', c;
    end if;
    if not exists (select 1 from auth.users where id = c::uuid) then
      raise exception '이 코드로 가입한 사람이 없어요: %', c;
    end if;
  end loop;

  -- 여기 적은 사람만 관리자로 남긴다
  delete from public.wsc_admins where user_id <> all (list::uuid[]);
  insert into public.wsc_admins (user_id) select distinct unnest(list::uuid[]) on conflict do nothing;
end;
$$;

-- 지금 요청한 사람이 관리자인지 (본인 여부만 알려 주고 목록은 안 보여 준다)
create or replace function public.mysw_is_wsc_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.wsc_admins where user_id = auth.uid())
$$;
revoke all on function public.mysw_is_wsc_admin() from public, anon;
grant execute on function public.mysw_is_wsc_admin() to authenticated;

-- 2) 멤버. 가입한 사람만 넣을 수 있고, 계정을 지우면 같이 사라진다
create table if not exists public.wsc_members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 30),
  -- 추가한 관리자. 앱은 이 사람이 지금도 MYSW_WSC_USERS에 있을 때만 인정한다 (DB에만 남은 옛 관리자 막기)
  added_by uuid not null default auth.uid(),
  added_at timestamptz not null default now()
);
alter table public.wsc_members enable row level security;
revoke all on public.wsc_members from public, anon, authenticated;
grant select, insert, update, delete on public.wsc_members to authenticated; -- 행 단위 제한은 아래 규칙이 담당

drop policy if exists "wsc members read" on public.wsc_members;
create policy "wsc members read" on public.wsc_members
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.mysw_is_wsc_admin()));

drop policy if exists "wsc members add" on public.wsc_members;
create policy "wsc members add" on public.wsc_members
  for insert to authenticated
  with check ((select public.mysw_is_wsc_admin()) and added_by = (select auth.uid()));

drop policy if exists "wsc members edit" on public.wsc_members;
create policy "wsc members edit" on public.wsc_members
  for update to authenticated
  using ((select public.mysw_is_wsc_admin()))
  with check ((select public.mysw_is_wsc_admin()) and added_by = (select auth.uid()));

drop policy if exists "wsc members remove" on public.wsc_members;
create policy "wsc members remove" on public.wsc_members
  for delete to authenticated
  using ((select public.mysw_is_wsc_admin()));

-- 앱이 새 표를 바로 알아보게 한다
notify pgrst, 'reload schema';

-- 확인: 등록된 관리자
select u.email as "관리자", a.user_id as "사용자 코드"
from public.wsc_admins a join auth.users u on u.id = a.user_id;
