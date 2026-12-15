/**
 * 가입·로그인을 허락할 이메일 도메인 (기본: 광주소프트웨어마이스터고 gsm.hs.kr).
 * 바꾸려면 환경변수 MYSW_ALLOWED_DOMAINS="a.com,b.org" (비우면 제한 없음은 아님 — 기본값 사용).
 * 노션·Claude·Gemini 연결 계정은 이것과 상관없이 아무 계정이나 쓸 수 있다.
 */
export const ALLOWED_DOMAINS = (process.env.MYSW_ALLOWED_DOMAINS || "gsm.hs.kr")
  .split(",")
  .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
  .filter(Boolean);

export function isAllowedEmail(email: string | null | undefined) {
  const domain = email?.trim().toLowerCase().split("@")[1];
  return !!domain && ALLOWED_DOMAINS.includes(domain);
}

export const allowedHint = () => ALLOWED_DOMAINS.map((d) => `@${d}`).join(", ");
export const notAllowedMessage = () => `ITNSA는 ${allowedHint()} 학교 계정으로만 가입·로그인할 수 있어요.`;
