"use client";
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

// NEXT_PUBLIC_ 값은 빌드할 때 브라우저 코드에 그대로 들어간다 (공개용 키라 괜찮음)
const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

let client: SupabaseClient | null = null;

/** 클라우드 모드면 로그인 쿠키를 같이 쓰는 브라우저용 Supabase 클라이언트, 로컬 모드면 null */
export function browserSupabase(): SupabaseClient | null {
  if (!SB_URL || !KEY) return null;
  return (client ??= createBrowserClient(SB_URL, KEY));
}

const MAX_UPLOAD_BYTES = 40 * 1024 * 1024;

/**
 * 클라우드 모드 첨부: 파일을 서버(Vercel, 요청 4.5MB 제한)를 거치지 않고
 * Supabase 저장소의 내 폴더 `<사용자id>/incoming/<uuid>` 로 바로 올린다. 돌려준 uuid를 서버에 알려 주면 된다.
 */
export async function stageUpload(sb: SupabaseClient, file: File): Promise<string> {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error(`파일이 너무 커요 (최대 ${MAX_UPLOAD_BYTES / 1024 / 1024}MB): ${file.name}`);
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) throw new Error("로그인이 필요합니다. 새로고침 후 다시 로그인해 주세요.");
  const staged = crypto.randomUUID();
  const { error } = await sb.storage
    .from("attachments")
    .upload(`${user.id}/incoming/${staged}`, file, { contentType: file.type || "application/octet-stream" });
  if (error) throw new Error(`파일을 올리지 못했어요: ${error.message}`);
  return staged;
}
