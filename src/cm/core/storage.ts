/** localStorage 저장소. 키는 모두 "cm:"으로 시작해 다른 앱과 합쳐도 겹치지 않는다. */
const PREFIX = "cm:";

export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

const memory = new Map<string, string>();
const fallback: KV = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => void memory.set(k, v) };

let kv: KV = (() => {
  try {
    const s = globalThis.localStorage;
    s.setItem(PREFIX + "test", "1");
    s.removeItem(PREFIX + "test");
    return s;
  } catch {
    return fallback; // 저장이 막힌 환경에서도 훈련은 가능하게
  }
})();

/** 다른 저장소(예: ITNSA의 서버 저장)로 바꿔 끼울 때 사용 */
export function setStorage(next: KV) {
  kv = next;
}

export function load<T>(key: string, init: T): T {
  try {
    const raw = kv.getItem(PREFIX + key);
    return raw === null ? init : (JSON.parse(raw) as T);
  } catch {
    return init;
  }
}

/** 저장된 글자 그대로. 내용이 바뀌었는지 비교할 때 쓴다 */
export function loadRaw(key: string): string | null {
  try {
    return kv.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

const listeners = new Set<() => void>();
let version = 0;
/** 저장 내용이 바뀔 때 알림 (React useSyncExternalStore용) */
export const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export const storeVersion = () => version;

/** 저장 성공 여부를 돌려준다 (용량 초과 등) */
export function save(key: string, value: unknown): boolean {
  try {
    kv.setItem(PREFIX + key, JSON.stringify(value));
    version++;
    listeners.forEach((fn) => fn());
    return true;
  } catch {
    return false;
  }
}
