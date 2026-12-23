import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import CmApp from "@/components/CmApp";
import { getCtx } from "@/lib/context";
import { canUseWsc } from "@/lib/wsc";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "명령어 훈련 — ITNSA" };

/** 기능경기대회 명령어 암기 훈련 (WSC 메뉴와 같은 사람만). 코드는 cm/src(예전 CM 저장소)에서 복사한 src/cm */
export default async function CmPage() {
  const [ctx, allowed] = await Promise.all([getCtx(), canUseWsc()]);
  if (!ctx) redirect("/login");
  if (!allowed) notFound();

  return (
    <div className="h-[calc(100dvh-3.5rem)] lg:h-dvh">
      <CmApp />
    </div>
  );
}
