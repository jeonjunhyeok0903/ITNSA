/**
 * 작성 중인 글 임시저장 (이 기기 브라우저의 localStorage).
 * 창을 닫거나, 다른 화면에 갔다 오거나, 새로고침해도 쓰던 질문·답안이 남아 있게 한다.
 */
const PREFIX = "mysw:draft:";

export function loadDraft<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as { v: T }).v : null;
  } catch {
    return null;
  }
}

/** 값이 비어 있으면(빈 글, 모두 빈 답안) 지운다 */
export function saveDraft(key: string, value: unknown) {
  try {
    const empty =
      value == null ||
      (typeof value === "string" && !value.trim()) ||
      (typeof value === "object" && Object.values(value as object).every((x) => typeof x !== "string" || !x.trim()));
    if (empty) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, JSON.stringify({ v: value, at: Date.now() }));
  } catch {
    // 저장 공간이 꽉 찼거나 막힌 경우 — 임시저장만 못 할 뿐 앱은 그대로 동작
  }
}

export function clearDraft(key: string) {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {}
}
