/** 한국 시간(Asia/Seoul) 기준 YYYY-MM-DD */
export function today(): string {
  return toDateKey(new Date());
}

const KST_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function toDateKey(d: Date): string {
  return KST_DAY.format(d);
}

/** 그 주제를 공부한 날들: 만든 날 + 대화한 날(한국 시간) */
export function studyDates(s: { date: string; messages: { createdAt: string }[] }): string[] {
  return [...new Set([s.date, ...s.messages.map((m) => toDateKey(new Date(m.createdAt)))])];
}

export function addDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function formatKoreanDate(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const weekday = ["일", "월", "화", "수", "목", "금", "토"][dt.getUTCDay()];
  return `${y}년 ${m}월 ${d}일 (${weekday})`;
}
