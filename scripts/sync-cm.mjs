/**
 * CM(명령어 암기 훈련) 코드 `cm/src`를 사이트가 쓰는 `src/cm` 으로 복사한다.
 * (2026-12-21 CM 저장소를 기록째 이 저장소의 cm/ 으로 합쳤다. 예전에는 옆 폴더 ../CM 에서 복사했음)
 *
 *   npm run sync:cm
 *
 * - 작업 폴더의 파일은 고치는 중일 수 있어서 읽지 않고, 지금 커밋(HEAD)에 들어간 cm/src 만 `git show`로 읽는다.
 *   그래서 cm/ 을 고쳤으면 먼저 커밋한 뒤 실행한다.
 * - src/cm 은 통째로 새로 만든다. 직접 고치지 말고 cm/ 에서 고친 뒤 다시 복사할 것.
 * - CI(test.yml의 cm 잡)가 이 스크립트를 돌려 src/cm 이 cm/src 와 같은지 확인한다.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = "cm/src";
/** 단독 실행용 파일 (Vite 시작점, 사이트에 이미 있는 공통 스타일)은 가져오지 않는다 */
const SKIP = new Set(["main.tsx", "app/app.css"]);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "src", "cm");
const marker = path.join(outDir, "source.json");

function stop(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

const git = (...args) =>
  execFileSync("git", ["--no-optional-locks", "-C", root, ...args], {
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  }).toString("utf8");

const files = new Map();
let meta;
try {
  // 중간에 HEAD가 움직여도 섞이지 않게, 커밋을 먼저 정하고 그 커밋에서만 읽는다
  const head = git("rev-parse", "--verify", "HEAD^{commit}").trim();
  // source.json에는 cm/src를 마지막으로 바꾼 커밋을 적는다 (다른 파일만 바뀐 커밋에서는 결과가 같게)
  const commit = git("log", "-1", "--format=%H", head, "--", DIR).trim();
  if (!commit) throw new Error(`${DIR} 가 커밋에 없어요`);
  const list = git("ls-tree", "-r", "-z", "--name-only", head, "--", DIR).split("\0").filter(Boolean);
  for (const f of list) {
    const name = f.slice(DIR.length + 1);
    if (SKIP.has(name)) continue;
    const text = git("show", `${head}:${f}`).replace(/\r\n/g, "\n");
    // "@/core/..." → "@/cm/core/..."
    files.set(name, /\.tsx?$/.test(f) ? text.replace(/(from\s+|import\s+|import\()"@\//g, '$1"@/cm/') : text);
  }
  meta = { source: `ITNSA ${DIR}`, commit, date: git("log", "-1", "--format=%cI", commit).trim(), files: files.size };
} catch (err) {
  stop(`커밋된 ${DIR} 를 읽지 못했어요.\n  ${String(err.stderr || err.message).trim()}`);
}
for (const need of ["app/App.tsx", "app/train.css", "modules/index.ts"]) if (!files.has(need)) stop(`${DIR}/${need}가 없어요. 복사하지 않았어요.`);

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
