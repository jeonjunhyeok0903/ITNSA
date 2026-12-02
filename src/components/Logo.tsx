/** MySW 로고: 펼친 책 위의 반짝임 (공부 + AI). 색은 글자색(currentColor)을 따른다 */
export const LOGO_PATHS = [
  "M32 4c2.4 12.4 7.6 17.6 20 20-12.4 2.4-17.6 7.6-20 20-2.4-12.4-7.6-17.6-20-20 12.4-2.4 17.6-7.6 20-20z",
  "M4 44c9-4 19-3 27 4v12c-8-6-18-7-27-4z",
  "M60 44c-9-4-19-3-27 4v12c8-6 18-7 27-4z",
];

export default function Logo({ size = 24, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="currentColor" className={className} aria-hidden>
      {LOGO_PATHS.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
