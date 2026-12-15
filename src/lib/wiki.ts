import "server-only";
import type { Source } from "./types";

/**
 * 무료 웹 자료: 위키백과 검색 (API 키 불필요).
 * 로컬 모델은 스스로 웹 검색을 못 하므로, 질문과 관련된 위키백과 본문을 찾아 참고자료로 넣어준다.
 */
const UA = "ITNSA-study-app/0.1 (personal study tool)";

type SearchRes = { query?: { search?: { title: string }[] } };
type ExtractRes = { query?: { pages?: Record<string, { title: string; extract?: string; fullurl?: string }> } };

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(5000) });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

async function search(lang: "ko" | "en", q: string, limit: number): Promise<string[]> {
  const url = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=${limit}&srsearch=${encodeURIComponent(q)}`;
  const data = await getJson<SearchRes>(url);
  return (data?.query?.search ?? []).map((s) => s.title);
}

async function extract(lang: "ko" | "en", title: string, maxChars: number) {
  const url = `https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts|info&inprop=url&explaintext=1&format=json&redirects=1&titles=${encodeURIComponent(title)}`;
  const data = await getJson<ExtractRes>(url);
  const page = Object.values(data?.query?.pages ?? {})[0];
  if (!page?.extract) return null;
  const text = page.extract.replace(/\n{3,}/g, "\n\n").trim();
  return {
    source: { title: `위키백과 · ${page.title}`, url: page.fullurl ?? `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(page.title)}` } as Source,
    text: text.length > maxChars ? text.slice(0, maxChars) + "…" : text,
  };
}

/**
 * 위키백과를 찾아 참고자료 텍스트와 출처를 돌려준다.
 * 한국어 위키백과는 네트워크 분야 문서가 적어서, 영어 위키백과도 함께 찾는다.
 */
export async function wikiLookup(queries: { ko: string; en: string }, totalChars = 2800) {
  const [ko, en] = await Promise.all([
    queries.ko ? search("ko", queries.ko, 1) : Promise.resolve([]),
    queries.en ? search("en", queries.en, 1) : Promise.resolve([]),
  ]);
  const picks: { lang: "ko" | "en"; title: string }[] = [
    ...ko.map((title) => ({ lang: "ko" as const, title })),
    ...en.map((title) => ({ lang: "en" as const, title })),
  ];

  const per = Math.floor(totalChars / Math.max(picks.length, 1));
  const results = (await Promise.all(picks.map((p) => extract(p.lang, p.title, per)))).filter((x) => x !== null);
  return {
    sources: results.map((r) => r.source),
    context: results.map((r, i) => `[자료 ${i + 1}] ${r.source.title}\n${r.text}`).join("\n\n"),
  };
}
