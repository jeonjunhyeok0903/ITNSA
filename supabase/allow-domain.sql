-- MySW: gsm.hs.kr 학교 계정만 가입·사용하게 막기 (앱 서버에서도 막지만, Supabase에 직접 요청하는 경우까지 막는 2중 잠금)
-- Supabase 대시보드 → SQL Editor → 이 파일 내용을 붙여넣고 Run (여러 번 실행해도 괜찮음)
-- 도메인을 바꾸려면 아래 'gsm.hs.kr' 세 곳을 바꾸세요.

-- 1) 가입할 때 이메일 도메인 검사 (다른 도메인이면 가입 자체가 실패)
create or replace function public.mysw_only_school_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is null or lower(split_part(new.email, '@', 2)) <> 'gsm.hs.kr' then
    raise exception 'MySW는 @gsm.hs.kr 학교 계정만 가입할 수 있어요.';
  end if;
  return new;
end;
$$;

drop trigger if exists mysw_only_school_email on auth.users;
create trigger mysw_only_school_email
  before insert or update of email on auth.users
  for each row execute function public.mysw_only_school_email();

-- 2) 학습 데이터·설정·첨부 파일도 학교 계정만 읽고 쓰기
create or replace function public.mysw_is_school_user()
returns boolean
language sql
stable
as $$
  select lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 2)) = 'gsm.hs.kr'
$$;

drop policy if exists "own data" on public.user_data;
create policy "own data" on public.user_data
  for all to authenticated
  using (auth.uid() = user_id and public.mysw_is_school_user())
  with check (auth.uid() = user_id and public.mysw_is_school_user());

drop policy if exists "own settings" on public.user_settings;
create policy "own settings" on public.user_settings
  for all to authenticated
  using (auth.uid() = user_id and public.mysw_is_school_user())
  with check (auth.uid() = user_id and public.mysw_is_school_user());

drop policy if exists "own files read" on storage.objects;
create policy "own files read" on storage.objects
  for select to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text and public.mysw_is_school_user());

drop policy if exists "own files write" on storage.objects;
create policy "own files write" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text and public.mysw_is_school_user());

drop policy if exists "own files update" on storage.objects;
create policy "own files update" on storage.objects
  for update to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text and public.mysw_is_school_user());

drop policy if exists "own files delete" on storage.objects;
create policy "own files delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text and public.mysw_is_school_user());
