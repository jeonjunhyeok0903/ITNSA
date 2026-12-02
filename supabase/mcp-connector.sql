-- MySW: claude.ai 커넥터(MCP)가 로그인 쿠키 없이 내 학습 기록을 읽고 쓰게 하는 함수 2개
-- 설정 → "Claude 커넥터"에서 만든 비밀 주소의 토큰(해시)이 맞는 사용자 것만 읽고 쓸 수 있다.
-- Supabase 대시보드 → SQL Editor → 이 파일 내용을 붙여넣고 Run (여러 번 실행해도 괜찮음)

-- 토큰 해시 → 사용자 (학교 계정만)
create or replace function public.mysw_mcp_user(p_hash text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.user_id
  from public.user_settings s
  join auth.users u on u.id = s.user_id
  where length(p_hash) = 64
    and s.data ->> 'mcpTokenHash' = p_hash
    and lower(split_part(coalesce(u.email, ''), '@', 2)) = 'gsm.hs.kr'
  limit 1
$$;

-- 학습 데이터 읽기
create or replace function public.mysw_mcp_read(p_hash text)
returns table (data jsonb, version integer)
language sql
stable
security definer
set search_path = ''
as $$
  select d.data, d.version
  from public.user_data d
  where d.user_id = public.mysw_mcp_user(p_hash)
$$;

-- 학습 데이터 쓰기 (읽을 때의 version과 같을 때만 → 동시에 저장해도 덮어쓰지 않음)
create or replace function public.mysw_mcp_write(p_hash text, p_data jsonb, p_version integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := public.mysw_mcp_user(p_hash);
begin
  if uid is null then
    return false;
  end if;
  update public.user_data
     set data = p_data, version = p_version + 1, updated_at = now()
   where user_id = uid and version = p_version;
  return found;
end;
$$;

revoke all on function public.mysw_mcp_user(text) from public, anon, authenticated;
revoke all on function public.mysw_mcp_read(text) from public;
revoke all on function public.mysw_mcp_write(text, jsonb, integer) from public;
grant execute on function public.mysw_mcp_read(text) to anon;
grant execute on function public.mysw_mcp_write(text, jsonb, integer) to anon;
