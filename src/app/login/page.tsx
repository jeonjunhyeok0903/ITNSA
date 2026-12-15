import { redirect } from "next/navigation";
import { cloudEnabled, supabaseServer } from "@/lib/supabase";
import { allowedHint, isAllowedEmail, notAllowedMessage } from "@/lib/allowed";
import LoginForm from "./LoginForm";
import Logo from "@/components/Logo";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  let domainError = error === "domain";
  // 이미 (학교 계정으로) 로그인돼 있으면 로그인 화면 대신 홈으로
  if (cloudEnabled()) {
    const {
      data: { user },
    } = await (await supabaseServer()).auth.getUser();
    if (user && isAllowedEmail(user.email)) redirect("/");
    if (user) domainError = true;
  }
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-5 py-12">
      <div className="flex w-full max-w-[360px] flex-col items-center">
        <span className="grid h-16 w-16 place-items-center rounded-[20px] bg-accent text-white">
          <Logo size={40} />
        </span>
        <h1 className="mt-5 text-[28px] font-bold tracking-tight">ITNSA</h1>
        <p className="mt-1.5 text-center text-[15px] text-muted">AI와 공부하고, 카드로 외우고, 퀴즈로 확인해요</p>
        <div className="mt-9 w-full">
          <LoginForm
            mode={cloudEnabled() ? "email" : "password"}
            linkError={error === "link"}
            domainError={domainError ? notAllowedMessage() : undefined}
            domainHint={allowedHint()}
          />
        </div>
      </div>
    </main>
  );
}
