/**
 * 작성 중인 글 임시저장.
 * - 먼저 이 기기 브라우저(localStorage)에 바로 저장 → 새로고침·화면 이동에도 남아 있음
 * - 입력을 멈추고 1.5초 뒤 서버(/api/drafts)에도 올려서, 폰에서 쓰던 답안을 PC에서 이어 쓸 수 있게 함
 * - 화면을 열 때 pullDraft로 서버 것이 더 최신이면 가져온다 (지운 기록도 시각으로 비교)
 */
const PREFIX = "mysw:draft:";
const PUSH_DELAY = 1500;

type Stored<T> = { v: T; at: number };

function readLocal<T>(key: string): Stored<T> | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as Stored<T>) : null;
  } catch {
    return null;
  }
}

export function loadDraft<T>(key: string): T | null {
  return readLocal<T>(key)?.v ?? null;
}

const isEmpty = (value: unknown) =>
  value == null ||
  (typeof value === "string" && !value.trim()) ||
  (typeof value === "object" && Object.values(value as object).every((x) => typeof x !== "string" || !x.trim()));

// ── 서버로 올리기 (키마다 마지막 것만, 잠깐 멈췄을 때) ──
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const pending = new Map<string, { v: unknown; at: number }>();

function push(key: string, v: unknown, at: number) {
  pending.set(key, { v, at });
  clearTimeout(timers.get(key));
  timers.set(
    key,
    setTimeout(() => {
      const body = pending.get(key);
      pending.delete(key);
      timers.delete(key);
      if (!body) return;
      fetch("/api/drafts", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, ...body }),
        keepalive: true,
      }).catch(() => {});
    }, PUSH_DELAY),
  );
}

// 창을 닫기 직전에 아직 안 올린 것을 바로 보낸다
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    for (const [key, body] of pending) {
      navigator.sendBeacon?.("/api/drafts", new Blob([JSON.stringify({ key, ...body })], { type: "application/json" }));
      clearTimeout(timers.get(key));
    }
    pending.clear();
  });
}

/** 값이 비어 있으면(빈 글, 모두 빈 답안) 지운다 */
export function saveDraft(key: string, value: unknown) {
  const at = Date.now();
  try {
    if (isEmpty(value)) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, JSON.stringify({ v: value, at }));
  } catch {
    // 저장 공간이 꽉 찼거나 막힌 경우 — 이 기기 임시저장만 못 할 뿐 앱은 그대로 동작
  }
  push(key, isEmpty(value) ? null : value, at);
}

export function clearDraft(key: string) {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {}
  push(key, null, Date.now());
}

/**
 * 다른 기기에서 쓴 게 더 최신이면 가져와서 apply로 화면에 반영한다.
 * (서버에서 지운 기록이 더 최신이면 apply(null))
 */
export async function pullDraft<T>(key: string, apply: (v: T | null) => void) {
  try {
    const res = await fetch(`/api/drafts?key=${encodeURIComponent(key)}`, { cache: "no-store" });
    if (!res.ok) return;
    const { draft } = (await res.json()) as { draft: { v: T | null; at: number } | null };
    if (!draft || pending.has(key)) return; // 지금 쓰는 중이면 건드리지 않음
    const local = readLocal<T>(key);
    if (draft.at <= (local?.at ?? 0)) return;
    if (draft.v == null) {
      if (!local) return;
      localStorage.removeItem(PREFIX + key);
      apply(null);
    } else {
      localStorage.setItem(PREFIX + key, JSON.stringify({ v: draft.v, at: draft.at }));
      apply(draft.v);
    }
  } catch {}
}
