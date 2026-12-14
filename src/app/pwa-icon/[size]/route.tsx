import { ImageResponse } from "next/og";
import { SIT_FROM, SIT_TO, sitMark } from "@/components/Logo";

/** 앱 설치용 PNG 아이콘 (/pwa-icon/180, /pwa-icon/192, /pwa-icon/512, /pwa-icon/maskable) — SIT 아이콘(남색 그라데이션 + 흰 S) */
export async function GET(_req: Request, ctx: { params: Promise<{ size: string }> }) {
  const { size: raw } = await ctx.params;
  const maskable = raw === "maskable";
  const size = maskable ? 512 : raw === "180" ? 180 : raw === "192" ? 192 : 512;
  // maskable은 기기가 모양을 잘라 쓰므로 바탕을 꽉 채우고(둥근 모서리 없음) S를 안전 영역(가운데 80%) 안에 둔다
  const radius = maskable ? 0 : Math.round(size * (112 / 512));
  const mark = maskable ? 0.8 : 1;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: radius,
          background: `linear-gradient(135deg, ${SIT_FROM}, ${SIT_TO})`,
        }}
      >
        <svg width={size * mark} height={size * mark} viewBox="0 0 512 512">
          {sitMark()}
        </svg>
      </div>
    ),
    { width: size, height: size },
  );
}
