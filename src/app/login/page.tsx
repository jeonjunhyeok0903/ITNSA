import { cloudEnabled } from "@/lib/supabase";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="card elevated flex w-full max-w-sm flex-col gap-5 p-6">
        <div className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent text-base font-bold text-accent-fg">M</span>
          <div>
            <p className="text-lg font-bold leading-tight">MySW</p>
            <p className="text-xs text-muted">My Study Way · AI와 함께 공부하기</p>
          </div>
        </div>
        <LoginForm mode={cloudEnabled() ? "email" : "password"} linkError={error === "link"} />
      </div>
    </main>
  );
}
