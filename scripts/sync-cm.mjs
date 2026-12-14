/**
 * CM(명령어 암기 훈련) 저장소의 `main`에 커밋된 src를 MySW의 src/cm 으로 복사한다.
 *
 *   npm run sync:cm                  옆 폴더 ../CM 에서
 *   npm run sync:cm -- "D:\다른\CM"   다른 위치에서 (환경변수 CM_REPO도 가능)
 *
 * - 작업 폴더의 파일은 고치는 중일 수 있어서 읽지 않고, 커밋된 내용만 `git show`로 읽는다.
 * - CM에는 아무것도 쓰지 않는다 (fetch·pull도 안 함).
 * - src/cm 은 통째로 새로 만든다. 직접 고치지 말고 CM에서 고친 뒤 다시 복사할 것.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REF = "main";
/** 단독 실행용 파일 (Vite 시작점, MySW에 이미 있는 공통 스타일)은 가져오지 않는다 */
const SKIP = new Set(["src/main.tsx", "src/app/app.css"]);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repo = path.resolve(process.argv[2] || process.env.CM_REPO || path.join(root, "..", "CM"));
const outDir = path.join(root, "src", "cm");
const marker = path.join(outDir, "source.json");

function stop(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

const git = (...args) =>
  execFileSync("git", ["--no-optional-locks", "-C", repo, ...args], {
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  }).toString("utf8");

const files = new Map();
let meta;
try {
  // 중간에 main이 움직여도 섞이지 않게, 커밋을 먼저 정하고 그 커밋에서만 읽는다
  const commit = git("rev-parse", "--verify", `refs/heads/${REF}^{commit}`).trim();
  const list = git("ls-tree", "-r", "-z", "--name-only", commit, "--", "src").split("\0").filter(Boolean);
  for (const f of list) {
    if (SKIP.has(f)) continue;
    const text = git("show", `${commit}:${f}`).replace(/\r\n/g, "\n");
    // "@/core/..." → "@/cm/core/..."
    files.set(f.slice("src/".length), /\.tsx?$/.test(f) ? text.replace(/(from\s+|import\s+|import\()"@\//g, '$1"@/cm/') : text);
  }
  meta = { source: `CM ${REF}`, commit, date: git("log", "-1", "--format=%cI", commit).trim(), files: files.size };
} catch (err) {
  stop(`${repo} 의 ${REF}에서 CM 코드를 읽지 못했어요.\n  ${String(err.stderr || err.message).trim()}`);
}
for (const need of ["app/App.tsx", "app/train.css", "modules/index.ts"]) if (!files.has(need)) stop(`${need}가 없어요. CM 저장소가 맞는지 확인하세요. 복사하지 않았어요.`);

// 이 스크립트가 만든 폴더일 때만 지우고 새로 만든다
if (existsSync(outDir) && !existsSync(marker)) stop("src/cm 이 이 스크립트가 만든 폴더가 아닌 것 같아요. 복사하지 않았어요.");
rmSync(outDir, { recursive: true, force: true });
for (const [name, text] of files) {
  const to = path.join(outDir, ...name.split("/"));
  mkdirSync(path.dirname(to), { recursive: true });
  writeFileSync(to, text);
}
writeFileSync(marker, JSON.stringify(meta, null, 2) + "\n");
console.log(`✓ CM 복사 완료: 파일 ${meta.files}개 · 커밋 ${meta.commit.slice(0, 7)} (${meta.date})`);
