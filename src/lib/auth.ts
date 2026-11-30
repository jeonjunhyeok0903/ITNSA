/** APP_PASSWORD가 설정된 경우에만 비밀번호 보호. 쿠키에는 비밀번호의 SHA-256 해시를 저장 */
export const AUTH_COOKIE = "mysw_auth";

export async function passwordHash(password: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`mysw:${password}`));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}
