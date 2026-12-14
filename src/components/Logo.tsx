/** SIT 로고: 장비(점)를 선으로 이은 S — Study IT. 원본은 brand/sit/sit-icon.svg (모양을 바꾸면 그 파일과 PNG·ICO도 같이) */
export const SIT_LINE = "372,140 140,140 140,256 372,256 372,372 140,372";
export const SIT_FROM = "#6366f1";
export const SIT_TO = "#4338ca";

/** 512 격자 안의 흰 S(선 + 양 끝 점 + 가운데 링 점). 배경은 그리지 않는다.
 *  컴포넌트가 아니라 요소 배열 — 앱 아이콘(next/og)은 svg 안에 기본 요소만 받는다 */
export function sitMark() {
  return [
    <polyline key="l" points={SIT_LINE} fill="none" stroke="#ffffff" strokeWidth={36} strokeLinecap="round" strokeLinejoin="round" />,
    <circle key="a" cx={372} cy={140} r={40} fill="#ffffff" />,
    <circle key="b" cx={140} cy={372} r={40} fill="#ffffff" />,
    <circle key="c" cx={256} cy={256} r={44} fill="#ffffff" />,
    <circle key="d" cx={256} cy={256} r={20} fill="#4f46e5" />,
  ];
}

/** 둥근 사각 아이콘 (brand/sit/sit-icon.svg와 같은 그림) */
export default function Logo({ size = 24, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" className={className} aria-hidden>
      <defs>
        <linearGradient id="sit-logo-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={SIT_FROM} />
          <stop offset="1" stopColor={SIT_TO} />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="112" fill="url(#sit-logo-bg)" />
      {sitMark()}
    </svg>
  );
}
