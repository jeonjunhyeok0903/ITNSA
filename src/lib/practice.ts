import { grade, type LineResult } from "@/cm/core/engine";
import type { Problem, Simulator } from "@/cm/core/types";
import { BUILTIN, makeSim } from "@/cm/modules";
import { PRACTICES, type Practice } from "./practiceData";

/** 학습 화면의 "실습" 탭: 주제에 맞는 실습 고르기와 채점. 시뮬레이터와 채점은 src/cm(명령어 훈련)의 것을 그대로 쓴다 */

// ── 주제에 맞는 실습 고르기 ──
/** 주제가 큰 분류뿐일 때(예: "리눅스 기초") 보여 줄 묶음 */
const BROAD: [string[], (p: Practice) => boolean][] = [
  [["리눅스", "linux", "데비안", "debian", "우분투", "ubuntu", "shell"], (p) => p.track === "linux"],
  [["윈도우", "windows", "파워셸", "powershell", "윈도 서버"], (p) => p.track === "windows"],
  [["시스코", "cisco", "ccna", "packet tracer", "패킷 트레이서", "네트워크 장비"], (p) => p.track.startsWith("cisco")],
];

const tight = (s: string) => s.replace(/\s+/g, "");

/** 영어 낱말은 앞뒤가 영문자·숫자가 아닐 때만 맞는다 (nat이 alternate에 걸리지 않게). 뒤에 한글 조사가 붙는 것은 괜찮다 */
function has(text: string, word: string): boolean {
  if (/[^\x20-\x7e]/.test(word)) return tight(text).includes(tight(word));
  const safe = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![a-z0-9])${safe}(?![a-z0-9])`).test(text);
}

/** 주제에 맞는 실습. 길게 맞은 낱말이 있는 것부터. 주제에서 못 찾으면 카테고리로 찾는다 */
export function practicesFor(topic: string, category = ""): Practice[] {
  for (const raw of [topic, category]) {
    const text = raw.normalize("NFC").toLowerCase();
    if (!text.trim()) continue;
    const hits = PRACTICES.map((p) => ({ p, rank: Math.max(0, ...p.words.map((w, i) => (has(text, w) ? w.length * 10 - i : 0))) }))
      .filter((h) => h.rank > 0)
      .sort((a, b) => b.rank - a.rank)
      .map((h) => h.p);
    if (hits.length) return hits;
    const broad = BROAD.filter(([words]) => words.some((w) => has(text, w)));
    if (broad.length) return PRACTICES.filter((p) => broad.some(([, ok]) => ok(p)));
  }
  return [];
}

/** 같은 개념의 긴 문제(명령어 메뉴). 대회용이라 여러 설정을 한꺼번에 한다 */
const LONGER: Record<string, string> = {
  vlan: "sample-cml-l2",
  trunk: "sample-cml-l2",
  etherchannel: "sample-cml-l2",
  "port-security": "sample-pt-switch",
  stp: "sample-pt-switch",
  "inter-vlan": "sample-pt-roas",
  "dhcp-router": "sample-pt-roas",
  "static-route": "sample-pt-nat",
  nat: "sample-pt-nat",
  ospf: "sample-cml-ospf",
  eigrp: "sample-pt-redistribute",
  hsrp: "sample-cml-hsrp",
  gre: "sample-cml-dmvpn",
  acl: "sample-cml-zbfw",
  "ssh-router": "sample-cml-basic",
  "linux-dns": "sample-linux-dns",
  "linux-web": "sample-linux-web",
  "linux-user": "sample-linux-user-ssh",
  "linux-ssh": "sample-linux-user-ssh",
  "linux-firewall": "sample-linux-fw",
  "linux-nat": "sample-linux-fw",
  "linux-lvm": "sample-linux-disk",
  "linux-nfs": "sample-linux-share",
  "win-ad": "sample-win-adobj",
  "win-dns": "sample-win-dns",
  "win-dhcp": "sample-win-dhcp",
  "win-iis": "sample-win-iis",
  "win-gpo": "sample-win-gpo",
};
export const longerFor = (p: Practice) => BUILTIN.find((x) => x.id === LONGER[p.id]);

// ── 시뮬레이터에 맞추기 · 채점 ──
const problems = new Map<string, Problem>();
/** 같은 실습이면 늘 같은 객체 (시뮬레이터가 문제 객체로 준비 결과를 기억해 둔다) */
export function problemOf(p: Practice): Problem {
  let found = problems.get(p.id);
  if (!found) {
    const { track, title, device, env, setup } = p;
    found = { id: `study-${p.id}`, track, title, category: "", description: "", device, env, setup, answer: p.steps.flatMap((s) => s.cmds) };
    problems.set(p.id, found);
  }
  return found;
}

export interface StepResult {
  done: boolean;
  /** 아직 안 됐거나 값이 다른 줄 */
  bad: LineResult[];
}
/** 단계마다 다 됐는지. 입력한 글자가 아니라 장비 상태를 비교하므로 줄임말이나 다른 순서로 쳐도 된다 (뜻만 같고 적는 방식이 다르면 못 알아볼 수 있다) */
export function checkPractice(p: Practice, sim: Simulator): StepResult[] {
  const { lines } = grade(problemOf(p), makeSim, sim);
  let at = 0;
  return p.steps.map((s) => {
    const mine = lines.slice(at, (at += s.cmds.length));
    const bad = mine.filter((l) => l.status !== "ok" && l.status !== "none");
    return { done: bad.length === 0 && mine.some((l) => l.status === "ok"), bad };
  });
}
