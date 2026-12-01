import Link from "next/link";
import { NO_CATEGORY } from "@/lib/category";

/** 카테고리 필터 버튼줄: 전체 · 카테고리들 · 미분류. 주소의 ?c= 로 고른다 */
export default function CategoryChips({
  base,
  current,
  categories,
  total,
  uncategorized,
}: {
  base: string;
  current?: string;
  categories: { name: string; count: number }[];
  total: number;
  uncategorized: number;
}) {
  if (categories.length === 0) return null;
  const chip = (label: string, count: number, value?: string) => {
    const active = (current ?? "") === (value ?? "");
    return (
      <Link
        key={value ?? "all"}
        href={value ? `${base}?c=${encodeURIComponent(value)}` : base}
        scroll={false}
        className={`shrink-0 rounded-full px-3 py-1 text-[13px] font-medium transition-colors ${
          active ? "bg-accent text-accent-fg" : "bg-surface-2 text-muted hover:text-ink"
        }`}
      >
        {label} <span className="opacity-70">{count}</span>
      </Link>
    );
  };
  return (
    <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
      {chip("전체", total)}
      {categories.map((c) => chip(c.name, c.count, c.name))}
      {uncategorized > 0 && chip("미분류", uncategorized, NO_CATEGORY)}
    </div>
  );
}
