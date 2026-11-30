import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";

/**
 * 사용자가 입력한 API 키·노션 토큰은 DB에 암호화해서 저장한다 (AES-256-GCM).
 * 암호화 키는 서버 환경변수 MYSW_SECRET 에서 만든다.
 */
function key() {
  const s = process.env.MYSW_SECRET;
  if (!s) throw new Error("서버 설정 오류: MYSW_SECRET 환경변수가 없습니다.");
  return createHash("sha256").update(s).digest();
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1:${iv.toString("base64")}:${c.getAuthTag().toString("base64")}:${data.toString("base64")}`;
}

export function decrypt(stored: string): string {
  if (!stored.startsWith("v1:")) return stored;
  try {
    const [, iv, tag, data] = stored.split(":");
    const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
  } catch {
    return ""; // 서버 비밀키가 바뀐 경우 — 사용자가 다시 입력하면 된다
  }
}
