-- MySW 클라우드 배포용 Supabase 설정
-- Supabase 대시보드 → SQL Editor → 이 파일 내용을 붙여넣고 Run

-- 1) 사용자별 학습 데이터 (세션·카드·퀴즈·첨부 정보를 JSON 하나로)
create table if not exists public.user_data (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  updated_at timestamptz not null default now()
);

-- 2) 사용자별 설정 (API 키·노션 토큰은 서버에서 암호화해서 저장)
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 로그인한 사용자가 Data API로 이 표에 접근할 수 있게 (행 단위 제한은 아래 RLS가 담당)
grant select, insert, update, delete on public.user_data to authenticated;
grant select, insert, update, delete on public.user_settings to authenticated;

-- 3) 보안 규칙: 로그인한 사람은 자기 행만 읽고 쓸 수 있다
alter table public.user_data enable row level security;
alter table public.user_settings enable row level security;

drop policy if exists "own data" on public.user_data;
create policy "own data" on public.user_data
  for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own settings" on public.user_settings;
create policy "own settings" on public.user_settings
  for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 4) 첨부 파일 저장소 (비공개). 각자 자기 폴더(사용자 id)만 접근
insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 41943040)
on conflict (id) do nothing;

drop policy if exists "own files read" on storage.objects;
create policy "own files read" on storage.objects
  for select to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "own files write" on storage.objects;
create policy "own files write" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "own files update" on storage.objects;
create policy "own files update" on storage.objects
  for update to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "own files delete" on storage.objects;
create policy "own files delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text);
