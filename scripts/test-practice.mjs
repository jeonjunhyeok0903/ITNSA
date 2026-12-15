// 학습 화면 "실습"의 정답이 시뮬레이터에서 실제로 통과하는지 확인한다: npm run test:practice [-- --show]
import fs from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
registerHooks({
  resolve(spec, ctx, next) {
    if (!spec.startsWith("@/") && !spec.startsWith(".")) return next(spec, ctx);
    const path = spec.startsWith("@/") ? SRC + spec.slice(2) : fileURLToPath(new URL(spec, ctx.parentURL));
    const file = [path, `${path}.ts`, `${path}.tsx`, `${path}/index.ts`].find((f) => fs.statSync(f, { throwIfNoEntry: false })?.isFile());
    if (!file) return next(spec, ctx);
    return { url: pathToFileURL(file).href, shortCircuit: true, ...(file.endsWith(".json") ? { importAttributes: { type: "json" } } : {}) };
  },
  // Node는 TypeScript 문법 일부(생성자의 readonly 등)를 그대로 읽지 못해 변환해서 넘긴다
  load(url, ctx, next) {
    if (!/\.tsx?$/.test(url)) return next(url, ctx);
    const { outputText } = ts.transpileModule(fs.readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { PRACTICES } = await import("../src/lib/practiceData.ts");
const { checkPractice, longerFor, practicesFor, problemOf } = await import("../src/lib/practice.ts");
const { checkAnswer, startSim } = await import("../src/cm/core/engine.ts");
const { makeSim } = await import("../src/cm/modules/index.ts");

const show = process.argv.includes("--show");
let failed = 0;
const fail = (id, text) => {
  failed++;
  console.log(`X ${id}: ${text}`);
};
const run = (sim, cmds) => cmds.map((c) => (sim.settle(c), sim.exec(c))).join("");

for (const p of PRACTICES) {
  const problem = problemOf(p);
  for (const b of checkAnswer(problem, makeSim)) fail(p.id, `시뮬레이터가 모르는 명령: ${b.item.text} → ${b.output.trim()}`);
  const raw = makeSim(problem);
  for (const c of problem.setup ?? []) {
    raw.settle(c);
    const out = raw.exec(c);
    if (raw.failed) fail(p.id, `기본 구성 오류: ${c} → ${out.trim()}`);
  }

  // 아무것도 안 했으면 하나도 통과하면 안 되고, 한 단계씩 하면 그 단계만 차례로 통과해야 한다
  const sim = startSim(problem, makeSim);
  if (checkPractice(p, sim).some((r) => r.done)) fail(p.id, "시작하자마자 통과한 단계가 있음");
  p.steps.forEach((s, i) => {
    run(sim, s.cmds);
    const done = checkPractice(p, sim).map((r) => r.done);
    if (done.some((d, k) => d !== k <= i)) fail(p.id, `${i + 1}단계까지 했을 때 결과가 다름: ${done.map((d) => (d ? "O" : "X")).join("")}`);
  });
  const out = run(sim, [p.look[0]]);
  if (sim.failed || !out.trim()) fail(p.id, `확인 명령 오류: ${p.look[0]} → ${out.trim()}`);
  if (show) console.log(`--- ${p.id} (${p.track}) ${p.look[0]}  [${p.look[1]}]\n${out}`);

  const marks = p.map.filter((m, i) => i % 2 === 0 && m.startsWith("*")).length;
  if (p.map.length % 2 === 0 || marks !== 1) fail(p.id, "구성도는 장비와 연결선을 번갈아 적고 *는 장비 하나에만");
}
if (new Set(PRACTICES.map((p) => p.id)).size !== PRACTICES.length) fail("id", "겹치는 id가 있음");

/** 주제 → 맨 앞에 나와야 하는 실습 (빈 글자면 아무것도 안 나와야 함) */
const TOPICS = {
  "VLAN이란?": "vlan",
  "VPN": "gre",
  "IPsec VPN 동작 과정": "ipsec",
  "DNS 레코드 종류": "linux-dns",
  "DNS의 동작 원리": "linux-dns",
  "NAT와 PAT의 차이": "nat",
  "OSPF 네이버 과정": "ospf",
  "정적라우팅": "static-route",
  "방화벽": "linux-firewall",
  "액티브 디렉터리": "win-ad",
  "웹서버 개념": "linux-web",
  "HTTPS와 TLS": "",
  "OSI 7계층": "",
  "alternate path": "",
  "리눅스 기초": "linux-dns",
};
for (const [topic, want] of Object.entries(TOPICS)) {
  const got = practicesFor(topic).map((p) => p.id);
  if ((got[0] ?? "") !== want) fail(topic, `맨 앞이 ${want || "(없음)"}이어야 하는데 ${got.join(", ") || "(없음)"}`);
}
for (const p of PRACTICES) if (!longerFor(p) && !["bgp", "ipsec"].includes(p.id)) fail(p.id, "이어지는 긴 문제를 찾지 못함");

console.log(failed ? `실패 ${failed}건` : `실습 ${PRACTICES.length}개 모두 통과`);
process.exit(failed ? 1 : 0);
