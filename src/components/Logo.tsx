/** ITNSA 로고: 장비(점) 네 개를 선으로 이은 N(Network) — 2026-12-15 새로 그림(예전 MySW S 길 대신). 색은 글자색(currentColor)을 따른다 */
export const LOGO_PATH = "M16 50V14l32 36V14";
export const LOGO_STROKE = 7;
/** 장비 점 [x, y] — 반지름 LOGO_NODE_R */
export const LOGO_NODES: ReadonlyArray<readonly [number, number]> = [
  [16, 50],
  [16, 14],
  [48, 50],
  [48, 14],
];
export const LOGO_NODE_R = 8;

export default function Logo({ size = 24, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" className={className} aria-hidden>
      <path d={LOGO_PATH} stroke="currentColor" strokeWidth={LOGO_STROKE} strokeLinecap="round" strokeLinejoin="round" />
      {LOGO_NODES.map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={LOGO_NODE_R} fill="currentColor" />
      ))}
    </svg>
  );
}
