/**
 * 빌드 전 단계(npm run build가 먼저 부름): WSC 과제 생성기 HTML을 src/wsc/generator.html로 준비한다.
 *
 * 생성기에는 기출 데이터가 들어 있어 공개 저장소 ITNSA에는 없다. 원본 = 비공개 저장소 ITNSA-private의 wsc/랜덤과제생성기.html.
 * 찾는 순서:
 *   1) wsc/랜덤과제생성기.html — 비공개 자료를 받아 둔 PC(npm run private -- setup)
 *   2) 환경변수 ITNSA_PRIVATE_TOKEN(ITNSA-private 읽기 전용 토큰, Vercel 환경변수에 사람이 넣음) → GitHub API로 그 파일 하나만 받음
 *   3) 둘 다 없음 → Vercel 배포(VERCEL=1)는 빌드를 멈추고, 그 밖(로컬·공개 CI)은 "생성기 없음" 안내 페이지로 계속
 * 검사: 4.4MB 이하(Vercel 함수 응답 4.5MB), WSC_DATA·</html> 있음 — 아니면 빌드 실패(배포 안 됨)
 * src/wsc/generator.html·generator.json은 만들어지는 파일이라 커밋하지 않는다(.gitignore).
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GENERATOR_PATH, PRIVATE_REPO } from "./private-paths.mjs";

const MAX_BYTES = 4.4 * 1024 * 1024;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "src", "wsc");
const local = path.join(root, GENERATOR_PATH);

function stop(message) {
  console.error(`✗ WSC 생성기: ${message}`);
  process.exit(1);
}

async function fromGitHub(token) {
  const api = `https://api.github.com/repos/${PRIVATE_REPO}`;
  const headers = { Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "sit-build" };
  const file = encodeURIComponent(GENERATOR_PATH).replace(/%2F/g, "/");
  const res = await fetch(`${api}/contents/${file}?ref=main`, { headers: { ...headers, Accept: "application/vnd.github.raw+json" } });
  if (!res.ok) stop(`ITNSA-private에서 받지 못했어요 (HTTP ${res.status}). Vercel 환경변수 ITNSA_PRIVATE_TOKEN(읽기 권한)을 확인하세요.`);
  const html = Buffer.from(await res.arrayBuffer());
  let commit = "", date = "";
  const log = await fetch(`${api}/commits?path=${file}&sha=main&per_page=1`, { headers: { ...headers, Accept: "application/vnd.github+json" } });
  if (log.ok) {
    const [c] = await log.json();
    if (c) [commit, date] = [c.sha, c.commit.committer.date];
  }
  return { html, meta: { source: `ITNSA-private main:${GENERATOR_PATH}`, commit, date } };
}

function fromLocal() {
  const html = readFileSync(local);
  let commit = "", date = "";
  try {
    [commit, date] = execFileSync("git", [`--git-dir=${path.join(root, ".private.git")}`, "log", "-1", "--format=%H%n%cI", "--", GENERATOR_PATH], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
      .trim()
      .split("\n");
  } catch {
    // 비공개 기록이 없는 사본이면 날짜만 파일 기준
  }
  return { html, meta: { source: `local ${GENERATOR_PATH}`, commit: commit || "", date: date || new Date().toISOString() } };
}

const placeholder = () => ({
  html: Buffer.from(
    `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>ITNSA — WSC 과제 생성기 없음</title></head>` +
      `<body style="font-family:sans-serif;padding:2rem;line-height:1.6"><h1>생성기 파일이 없어요</h1>` +
      `<p>WSC 과제 생성기는 비공개 저장소(ITNSA-private)에 있어요. 협업자는 <code>npm run private -- setup</code>으로 받은 뒤 다시 빌드하세요.</p>` +
      `<!-- WSC_DATA 없음: 안내 페이지 --></body></html>`,
  ),
  meta: { source: "placeholder", commit: "", date: new Date().toISOString() },
});

// 토큰 환경변수: 새 이름 ITNSA_PRIVATE_TOKEN, 없으면 예전 이름 SIT_PRIVATE_TOKEN(2026-12-15 이름 변경 — Vercel에 아직 예전 이름으로 들어 있어도 빌드가 멈추지 않게)
const TOKEN = process.env.ITNSA_PRIVATE_TOKEN || process.env.SIT_PRIVATE_TOKEN;

let got;
if (existsSync(local)) got = fromLocal();
else if (TOKEN) got = await fromGitHub(TOKEN);
else if (process.env.VERCEL) stop("생성기 파일도 ITNSA_PRIVATE_TOKEN도 없어요. Vercel 환경변수에 ITNSA_PRIVATE_TOKEN(ITNSA-private 읽기 전용)을 넣어 주세요.");
else {
  got = placeholder();
  console.log("! WSC 생성기 없음(비공개 자료 안 받음) → 안내 페이지로 빌드해요. 받으려면: npm run private -- setup");
}

const { html, meta } = got;
if (meta.source !== "placeholder") {
  if (html.length > MAX_BYTES) stop(`${(html.length / 1024 / 1024).toFixed(1)}MB라 Vercel 응답 제한(4.5MB)을 넘어요.`);
  const text = html.toString("utf8");
  if (!text.includes("WSC_DATA") || !text.includes("</html>")) stop("생성기 HTML이 아닌 것 같아요.");
}
mkdirSync(outDir, { recursive: true });
writeFileSync(path.join(outDir, "generator.html"), html);
writeFileSync(path.join(outDir, "generator.json"), JSON.stringify({ ...meta, bytes: html.length }, null, 2) + "\n");
if (meta.source !== "placeholder")
  console.log(`✓ WSC 생성기 준비: ${(html.length / 1024 / 1024).toFixed(1)}MB · ${meta.source}${meta.commit ? " · " + meta.commit.slice(0, 7) : ""}`);
