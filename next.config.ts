import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 휴대폰에서 Tailscale 주소(*.ts.net)로 접속할 때 개발 서버가 막지 않도록
  allowedDevOrigins: ["*.ts.net"],
  experimental: {
    // 교재 PDF 같은 큰 파일도 첨부할 수 있도록 (proxy를 거치는 요청 본문 최대 크기)
    proxyClientMaxBodySize: "50mb",
  },
  // 코드에서 import하지 않는 파일이라 Vercel 배포본에 넣으라고 직접 알려 준다
  outputFileTracingIncludes: {
    "/api/wsc/generator": ["./src/wsc/generator.html"],
  },
  serverExternalPackages: ["unpdf", "mammoth"],
};

export default nextConfig;
