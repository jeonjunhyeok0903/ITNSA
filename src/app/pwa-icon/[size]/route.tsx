import { ImageResponse } from "next/og";
import { LOGO_NODES, LOGO_NODE_R, LOGO_PATH, LOGO_STROKE } from "@/components/Logo";

/** 앱 설치용 PNG 아이콘 (/pwa-icon/180, /pwa-icon/192, /pwa-icon/512, /pwa-icon/maskable) — 남색 바탕에 흰 ITNSA 로고(점 네 개를 이은 N) */
export async function GET(_req: Request, ctx: { params: Promise<{ size: string }> }) {
  const { size: raw } = await ctx.params;
  const maskable = raw === "maskable";
  const size = maskable ? 512 : raw === "180" ? 180 : raw === "192" ? 192 : 512;
  // maskable 아이콘은 가장자리가 잘려도 되도록 여백을 더 둔다
  const inner = maskable ? 0.5 : 0.62;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#4f46e5",
        }}
      >
        <svg width={size * inner} height={size * inner} viewBox="0 0 64 64" fill="none">
          <path d={LOGO_PATH} stroke="#ffffff" strokeWidth={LOGO_STROKE} strokeLinecap="round" strokeLinejoin="round" />
          {LOGO_NODES.map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r={LOGO_NODE_R} fill="#ffffff" />
          ))}
        </svg>
      </div>
    ),
    { width: size, height: size },
  );
}
