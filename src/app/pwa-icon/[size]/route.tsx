import { ImageResponse } from "next/og";

/** 앱 설치용 PNG 아이콘 (/pwa-icon/192, /pwa-icon/512, /pwa-icon/maskable) */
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
        <svg width={size * inner} height={size * inner} viewBox="0 0 24 24" fill="none">
          <path d="M5 19V5h2.6L12 11.6 16.4 5H19v14h-2.9V9.9L12 15.8 7.9 9.9V19z" fill="#ffffff" />
        </svg>
      </div>
    ),
    { width: size, height: size },
  );
}
