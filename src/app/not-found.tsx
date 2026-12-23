import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-[520px] flex-col items-center gap-3 px-4 py-24 text-center">
      <h1 className="text-2xl font-bold">페이지를 찾을 수 없어요</h1>
      <p className="text-sm text-muted">주소가 바뀌었거나 삭제한 학습 주제일 수 있어요.</p>
      <Link href="/" className="btn btn-primary">
        학습 홈으로
      </Link>
    </main>
  );
}
