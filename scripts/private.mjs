/**
 * 비공개 자료(ITNSA-private) 받기·올리기 — 공개 저장소 ITNSA 폴더 안 제자리(wsc/corpus, wsc/data …)에 같이 둔다.
 *
 *   npm run private -- setup     처음 한 번: 받아서 제자리에 풀기 (기록은 .private.git 폴더, ITNSA가 무시함)
 *   npm run private -- pull      최신 받기
 *   npm run private -- status    바뀐 파일·새 파일 보기
 *   npm run private -- add       비공개 경로의 바뀐·새 파일을 모두 담기 (풀이 랩 상태 폴더 "랩"은 뺌)
 *   npm run private -- commit -m "과제 내용 개선: …"
 *   npm run private -- push      ITNSA-private main에 올리기 (비공개 저장소는 사람 둘뿐이라 main에 바로 올림)
 *   npm run private -- <그 밖의 git 명령>   예: log --oneline -5, diff
 *
 * 동작: git --git-dir=.private.git --work-tree=<ITNSA 폴더> <명령>. ITNSA-private 안 경로는 ITNSA와 같다(wsc/corpus/…).
 * 로그인은 git이 쓰는 GitHub 로그인(Git Credential Manager 창)을 그대로 쓴다. 토큰을 이 파일·명령·README에 적지 말 것.
 * 주의: ITNSA의 .gitignore가 이 경로들을 무시하므로, 새 파일은 반드시 이 스크립트의 add로 담는다(git add -f).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PRIVATE_PATHS, PRIVATE_REPO, PRIVATE_SKIP } from "./private-paths.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const gitDir = path.join(root, ".private.git");
const url = process.env.ITNSA_PRIVATE_URL || process.env.SIT_PRIVATE_URL || `https://github.com/${PRIVATE_REPO}.git`;

const run = (args, opts = {}) => {
  const r = spawnSync("git", args, { cwd: root, stdio: opts.capture ? ["ignore", "pipe", "inherit"] : "inherit", encoding: "utf8" });
  if (r.status !== 0 && !opts.ok) process.exit(r.status ?? 1);
  return r.stdout || "";
};
const pg = (args, opts) => run(["-c", "core.quotepath=off", `--git-dir=${gitDir}`, `--work-tree=${root}`, ...args], opts);

const [cmd = "status", ...rest] = process.argv.slice(2);

if (cmd === "setup") {
  if (existsSync(gitDir)) {
    console.log("이미 받아 둠(.private.git). 최신은: npm run private -- pull");
    process.exit(0);
  }
  console.log(`비공개 자료 받는 중: ${url}\n(GitHub 로그인 창이 뜨면 본인이 로그인하세요. ITNSA-private 협업자만 받을 수 있어요)`);
  run(["clone", "--bare", url, gitDir]);
  pg(["config", "core.bare", "false"]);
  pg(["config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*"]);
  // 비공개 저장소는 위 경로만 본다(나머지 ITNSA 파일은 모르는 척)
  mkdirSync(path.join(gitDir, "info"), { recursive: true });
  const allow = PRIVATE_PATHS.flatMap((p) => {
    const parts = p.split("/");
    return parts.slice(0, -1).map((_, i) => `!/${parts.slice(0, i + 1).join("/")}/\n/${parts.slice(0, i + 1).join("/")}/*`).concat(`!/${p}`);
  });
  writeFileSync(path.join(gitDir, "info", "exclude"), ["/*", ...new Set(allow)].join("\n") + "\n");
  pg(["fetch", "-q", "origin"]);
  pg(["checkout", "-f", "HEAD", "--", "."]);
  console.log("✓ 비공개 자료를 제자리에 풀었어요. 확인: npm run private -- status");
} else if (!existsSync(gitDir)) {
  console.error("✗ 아직 받지 않았어요. 먼저: npm run private -- setup");
  process.exit(1);
} else if (cmd === "pull") {
  pg(["pull", "--ff-only", "origin", "main"]);
} else if (cmd === "status") {
  pg(["status", "--short", ...rest]);
  // ITNSA .gitignore가 가리는 새 파일은 따로 보여 준다
  const fresh = pg(["ls-files", "--others", "--ignored", "--exclude-standard", "--", ...PRIVATE_PATHS, ...PRIVATE_SKIP], { capture: true })
    .split("\n")
    .filter(Boolean);
  if (fresh.length) console.log(fresh.map((f) => `?? ${f}`).join("\n") + `\n(새 파일 ${fresh.length}개 — 담으려면 npm run private -- add)`);
} else if (cmd === "add") {
  pg(["add", "-A", "-f", "--", ...(rest.length ? rest : PRIVATE_PATHS), ...PRIVATE_SKIP]);
  pg(["status", "--short"]);
} else if (cmd === "push") {
  pg(["push", "origin", "HEAD:main", ...rest]);
} else {
  pg([cmd, ...rest]);
}
