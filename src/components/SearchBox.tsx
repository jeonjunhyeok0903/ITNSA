import Icon from "./Icon";

/** 홈·검색 화면에서 같이 쓰는 검색칸 (주소 /search?q= 로 이동) */
export default function SearchBox({ defaultValue = "", autoFocus = false }: { defaultValue?: string; autoFocus?: boolean }) {
  return (
    <form action="/search" className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3.5 focus-within:border-accent">
      <Icon name="search" size={17} className="shrink-0 text-muted" />
      <input
        name="q"
        defaultValue={defaultValue}
        autoFocus={autoFocus}
        placeholder="공부한 내용 찾기 (주제·대화·카드·퀴즈)"
        className="h-11 min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted"
      />
    </form>
  );
}
