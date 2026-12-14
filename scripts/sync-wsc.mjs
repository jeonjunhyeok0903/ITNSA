/**
 * 2027_WSC 저장소의 `main`에 커밋된 랜덤과제생성기.html을 MySW로 복사한다.
 *
 *   npm run sync:wsc                       옆 폴더 ../2027_WSC 에서
 *   npm run sync:wsc -- "D:\다른\2027_WSC"   다른 위치에서 (환경변수 WSC_REPO도 가능)
 *
 * - 작업 폴더의 파일은 고치는 중일 수 있어서 읽지 않고, 커밋된 내용만 `git show`로 읽는다.
 * - 2027_WSC에는 아무것도 쓰지 않는다 (fetch·pull도 안 함).
 * - 저장 위치는 src/wsc/ — public/에 두면 허용 안 된 사람도 주소만 알면 열 수 있으니 옮기지 말 것.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FILE = "랜덤과제생성기.html";
const REF = "main";
// Vercel 함수 응답은 4.5MB까지. 넘으면 배포본에서 생성기가 안 열린다
const MAX_BYTES = 4.4 * 1024 * 1024;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repo = path.resolve(process.argv[2] || process.env.WSC_REPO || path.join(root, "..", "2027_WSC"));
const outDir = path.join(root, "src", "wsc");

function stop(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

const git = (...args) =>
  execFileSync("git", ["--no-optional-locks", "-C", repo, ...args], {
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
const text = (...args) => git(...args).toString("utf8").trim();

let html, meta;
try {
  // 중간에 main이 움직여도 섞이지 않게, 커밋을 먼저 정하고 그 커밋에서만 읽는다
  const mainCommit = text("rev-parse", "--verify", `refs/heads/${REF}^{commit}`);
  html = git("show", `${mainCommit}:${FILE}`);
  const [commit, date] = text("log", "-1", "--format=%H%n%cI", mainCommit, "--", FILE).split("\n");
  meta = {
    source: `2027_WSC ${REF}:${FILE}`,
    commit, // 생성기를 마지막으로 바꾼 커밋
    date,
    mainCommit, // 복사할 때의 main
    blob: text("rev-parse", `${mainCommit}:${FILE}`),
    bytes: html.length,
  };
} catch (err) {
  stop(`${repo} 의 ${REF}에서 ${FILE}을 읽지 못했어요.\n  ${String(err.stderr || err.message).trim()}`);
}

if (html.length > MAX_BYTES) stop(`생성기가 ${(html.length / 1024 / 1024).toFixed(1)}MB라 Vercel 응답 제한(4.5MB)을 넘어요. 복사하지 않았어요.`);
if (!html.includes("WSC_DATA") || !html.includes("</html>")) stop("생성기 HTML이 아닌 것 같아요. 복사하지 않았어요.");

mkdirSync(outDir, { recursive: true });
writeFileSync(path.join(outDir, "generator.html"), html);
writeFileSync(path.join(outDir, "generator.json"), JSON.stringify(meta, null, 2) + "\n");

console.log(`✓ 생성기 복사 완료: ${(html.length / 1024 / 1024).toFixed(1)}MB · 커밋 ${meta.commit.slice(0, 7)} (${meta.date})`);
try {
  if (text("rev-parse", "--verify", `refs/remotes/origin/${REF}`) !== meta.mainCommit)
    console.log(`  참고: 이 PC의 ${REF}와 origin/${REF}가 달라요. 최신이 필요하면 2027_WSC에서 git pull 한 뒤 다시 실행하세요.`);
} catch {
  // 원격이 없는 저장소면 비교하지 않는다
}
