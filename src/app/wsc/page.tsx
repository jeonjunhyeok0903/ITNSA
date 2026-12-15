import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { canUseWsc } from "@/lib/wsc";
import source from "@/wsc/generator.json";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "WSC — ITNSA" };

const GENERATOR_URL = "/api/wsc/generator";

/** 기능경기대회 과제 생성기 (허용된 사람만). 생성기는 wsc/에서 빌드해 ITNSA-private에 둔 HTML을 그대로 보여 준다(글꼴만 API에서 붙임) */
export default async function WscPage() {
  const [ctx, allowed] = await Promise.all([getCtx(), canUseWsc()]);
  if (!ctx) redirect("/login");
  if (!allowed) notFound();

  return (
    <main className="flex h-[calc(100dvh-3.5rem)] flex-col lg:h-dvh">
      <header className="flex items-center gap-3 border-b border-line bg-surface px-4 py-2.5">
        <h1 className="text-[15px] font-bold">WSC 과제 생성기</h1>
        <span className="truncate text-xs text-muted" title={source.commit ? `ITNSA-private 커밋 ${source.commit}` : source.source}>
          {source.date.slice(0, 10)} 버전
        </span>
        <a href={GENERATOR_URL} target="_blank" rel="noopener" className="btn btn-sm ml-auto shrink-0">
          새 창으로 크게 보기
        </a>
      </header>
      <iframe src={GENERATOR_URL} title="WSC 과제 생성기" className="min-h-0 w-full flex-1 bg-bg" />
    </main>
  );
}
