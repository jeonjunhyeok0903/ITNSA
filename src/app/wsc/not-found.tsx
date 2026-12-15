import Link from "next/link";

/** 허용 안 된 계정으로 /wsc를 열었을 때 (404) */
export default function WscNotFound() {
  return (
    <main className="mx-auto flex w-full max-w-[640px] flex-col gap-3 px-4 py-12 sm:px-6">
      <h1 className="text-[22px] font-bold tracking-tight">이 계정으로는 볼 수 없는 화면이에요</h1>
      <p className="text-sm leading-relaxed text-muted">
        허용된 사람만 쓰는 메뉴예요. 써야 한다면 설정의 <b className="text-ink">내 사용자 코드</b>를 복사해서 ITNSA 관리자에게 보내 주세요.
      </p>
      <div className="flex gap-2">
        <Link href="/settings" className="btn btn-primary">
          설정 열기
        </Link>
        <Link href="/" className="btn">
          홈으로
        </Link>
      </div>
    </main>
  );
}
