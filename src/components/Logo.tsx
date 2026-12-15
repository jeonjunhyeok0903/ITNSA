/** 사이트 로고: 굽이진 길(S) — 예전 MySW 때부터 쓰던 로고를 그대로 쓴다(주인 지시, 이름이 바뀌어도 로고는 유지). 색은 글자색(currentColor)을 따른다 */
export const LOGO_PATH = "M44 10C26 10 18 18 22 26s22 6 22 16-10 12-26 12";
export const LOGO_STROKE = 9;

export default function Logo({ size = 24, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" className={className} aria-hidden>
      <path d={LOGO_PATH} stroke="currentColor" strokeWidth={LOGO_STROKE} strokeLinecap="round" />
    </svg>
  );
}
