/** 브라우저에서 쓰는 fetch 헬퍼 */
export async function api<T>(url: string, init?: Omit<RequestInit, "body"> & { body?: unknown }): Promise<T> {
  const { body, ...rest } = init ?? {};
  const res = await fetch(url, {
    ...rest,
    headers: { "Content-Type": "application/json", ...(rest.headers ?? {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const { error, relogin } = data as { error?: string; relogin?: boolean };
    throw Object.assign(new Error(error || `요청 실패 (${res.status})`), { relogin: Boolean(relogin) });
  }
  return data as T;
}
