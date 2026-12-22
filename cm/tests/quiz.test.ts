/** 서비스 퀴즈: 채점·출제·데이터 점검 */
import { beforeEach, describe, expect, it } from "vitest";
import { gradeQuestion, gradeWrite, normalizeLine } from "@/core/quiz/grade";
import { checkQuizFile, filterQuestions, makeSet, mergeQuiz } from "@/core/quiz/pick";
import { loadRecords, recordAnswer, recordSet, retryIds, settleReview } from "@/core/quiz/records";
import type { QuizFile, QuizQuestion } from "@/core/quiz/types";
import { fill, instantiate, makeRng, questionValues, topologyValues } from "@/core/quiz/vars";
import { setStorage } from "@/core/storage";
import quizData from "@/data/quiz.json";

const QUIZ = quizData as unknown as QuizFile;

function memory(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  } as Storage;
}
beforeEach(() => setStorage(memory()));

/** 기본 토폴로지 값을 넣은 문제 */
function q(id: string): QuizQuestion {
  const raw = QUIZ.questions.find((x) => x.id === id);
  if (!raw) throw new Error(id);
  const rng = makeRng(1);
  return instantiate(raw, questionValues(raw, topologyValues(QUIZ.topology, false, rng), false, rng));
}

describe("퀴즈 데이터", () => {
  it("형식 검사 통과 + 모든 모범 답안이 정답으로 채점된다", () => {
    expect(checkQuizFile(QUIZ)).toEqual([]);
  });
  it("주제마다 10문제 이상, FW & NAT 시드 12개가 모두 있다", () => {
    for (const t of QUIZ.topics) expect(QUIZ.questions.filter((x) => x.topic === t.id).length, t.id).toBeGreaterThanOrEqual(10);
    for (let i = 1; i <= 12; i++) expect(QUIZ.questions.some((x) => x.id === `fwnat-${String(i).padStart(3, "0")}`)).toBe(true);
  });
  it("5가지 유형이 모두 있다", () => {
    expect(new Set(QUIZ.questions.map((x) => x.type))).toEqual(new Set(["write", "choice", "blank", "order", "predict"]));
  });
  it("해설 ①~⑤를 모두 갖췄다", () => {
    for (const x of QUIZ.questions) {
      const e = x.explanation;
      expect(e.model && e.lines?.length && e.pitfalls?.length && e.verify?.length && e.help?.length, x.id).toBeTruthy();
    }
  });
});

describe("직접 작성 채점", () => {
  it("동등 답안을 모두 정답으로 본다", () => {
    const x = q("fwnat-001");
    expect(gradeWrite(x, "iif ens33 tcp dport 80 dnat to 172.16.20.10").verdict).toBe("right");
    expect(gradeWrite(x, 'iifname "ens33" tcp dport 80 dnat to 172.16.20.10').verdict).toBe("right");
    expect(gradeWrite(x, "ip daddr 1.1.1.254 tcp dport 80 dnat to 172.16.20.10").verdict).toBe("right");
    const s = q("fwnat-003");
    for (const a of ["oif ens33 masquerade", 'oifname "ens33" masquerade', "oif ens33 snat to 1.1.1.254"]) expect(gradeWrite(s, a).verdict).toBe("right");
  });
  it("공백·탭·줄 끝 공백 차이를 무시한다", () => {
    const x = q("fwnat-001");
    expect(gradeWrite(x, "  iif\tens33   tcp dport 80  dnat to 172.16.20.10   ").verdict).toBe("right");
    expect(gradeWrite(x, "\n\niif ens33 tcp dport 80 dnat to 172.16.20.10\n\n").verdict).toBe("right");
  });
  it("{ } 집합 안의 순서를 무시한다", () => {
    expect(normalizeLine("iif { lo, ens37, ens38 } accept")).toBe(normalizeLine("iif {ens38,lo ,  ens37} accept"));
    const x: QuizQuestion = { id: "t", topic: "fw-nat", type: "write", difficulty: "basic", prompt: "p", answers: ["iif { lo, ens37, ens38 } accept"], explanation: {} };
    expect(gradeWrite(x, "iif { ens38, lo, ens37 } accept").verdict).toBe("right");
    expect(gradeWrite(x, "iif { ens38, lo } accept").verdict).not.toBe("right");
  });
  it("여러 줄 답: 순서가 상관없는 문제는 줄 순서를 무시한다", () => {
    const x = q("fwnat-010");
    const tcp = "iif ens38 ip daddr 172.16.10.10 tcp dport 53 accept";
    const udp = 'iifname "ens38" ip daddr 172.16.10.10 udp dport 53 accept';
    expect(gradeWrite(x, `${tcp}\n${udp}`).verdict).toBe("right");
    expect(gradeWrite(x, `${udp}\n${tcp}`).verdict).toBe("right");
    expect(gradeWrite(x, tcp).verdict).not.toBe("right");
  });
  it("순서가 중요한 문제(ordered)는 줄 순서가 바뀌면 오답", () => {
    const x = q("fwnat-013");
    const drop = "ip saddr 172.16.10.10 tcp dport 22 drop";
    const ok = "iif ens37 tcp dport 22 accept";
    expect(gradeWrite(x, `${drop}\n${ok}`).verdict).toBe("right");
    const r = gradeWrite(x, `${ok}\n${drop}`);
    expect(r.verdict).toBe("wrong");
    expect(r.reason).toContain("순서");
  });
  it("흔한 실수는 까닭과 함께 오답 (forward에 DNAT 전 주소)", () => {
    const r = gradeWrite(q("fwnat-002"), "iif ens33 ip daddr 1.1.1.254 tcp dport 80 accept");
    expect(r.verdict).toBe("wrong");
    expect(r.reason).toContain("prerouting");
    expect(gradeWrite(q("fwnat-002"), "iif ens33 ip daddr 172.16.20.10 tcp dport 80 accept").verdict).toBe("right");
  });
  it("정답 목록에 없지만 핵심 값이 다 있으면 확인 필요", () => {
    const r = gradeWrite(q("fwnat-001"), "meta iifname ens33 tcp dport 80 counter dnat ip to 172.16.20.10");
    expect(r.verdict).toBe("review");
  });
  it("핵심 값이 빠지면 오답, 비슷한 주소(172.16.20.100)는 핵심어로 치지 않는다", () => {
    expect(gradeWrite(q("fwnat-001"), "iif ens33 tcp dport 80 dnat to 172.16.20.100").verdict).toBe("wrong");
    expect(gradeWrite(q("fwnat-001"), "").verdict).toBe("wrong");
  });
  it("2222 포트 포워딩: nat + forward 두 줄", () => {
    const x = q("fwnat-012");
    expect(gradeWrite(x, "iif ens33 ip daddr 172.16.10.10 tcp dport 22 accept\niif ens33 tcp dport 2222 dnat to 172.16.10.10:22").verdict).toBe("right");
    expect(gradeWrite(x, "iif ens33 tcp dport 2222 dnat to 172.16.10.10:22\niif ens33 ip daddr 172.16.10.10 tcp dport 2222 accept").verdict).toBe("wrong");
  });
});

describe("다른 유형 채점", () => {
  it("빈칸: 칸마다 인정 답(이름·숫자)", () => {
    const x = q("fwnat-004");
    expect(gradeQuestion(x, { blanks: ["prerouting", "dstnat"] }).verdict).toBe("right");
    expect(gradeQuestion(x, { blanks: [" prerouting ", "-100"] }).verdict).toBe("right");
    const r = gradeQuestion(x, { blanks: ["postrouting", "dstnat"] });
    expect(r.verdict).toBe("wrong");
    expect(r.parts).toEqual([false, true]);
  });
  it("객관식", () => {
    const x = q("fwnat-009");
    expect(gradeQuestion(x, { picked: 'iifname "wg0" accept' }).verdict).toBe("right");
    expect(gradeQuestion(x, { picked: "iif wg0 accept" }).verdict).toBe("wrong");
    expect(gradeQuestion(x, {}).verdict).toBe("wrong");
  });
  it("순서 맞추기", () => {
    const x = q("fwnat-008");
    expect(gradeQuestion(x, { sequence: x.choices }).verdict).toBe("right");
    const swapped = [x.choices![1], x.choices![0], ...x.choices!.slice(2)];
    const r = gradeQuestion(x, { sequence: swapped });
    expect(r.verdict).toBe("wrong");
    expect(r.parts).toEqual([false, false, true, true]);
  });
  it("결과 예측: ext→fw SSH 차단, int-srv→fw SSH 통과, ping은 dport 규칙에 안 걸림", () => {
    const policy = "어느 줄에도 안 걸림 → policy";
    expect(gradeQuestion(q("fwnat-006"), { parts: ["input", policy, "차단"] }).verdict).toBe("right");
    expect(gradeQuestion(q("fwnat-006b"), { parts: ["input", "규칙 2", "통과"] }).verdict).toBe("right");
    expect(gradeQuestion(q("fwnat-007"), { parts: ["forward", policy, "차단"] }).verdict).toBe("right");
    const r = gradeQuestion(q("fwnat-007"), { parts: ["forward", "규칙 3", "통과"] });
    expect(r.verdict).toBe("wrong");
    expect(r.parts).toEqual([true, false, false]);
  });
});

describe("출제", () => {
  it("세트 안에 같은 문제가 없고, 요청한 수만큼(있는 만큼) 낸다", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = makeSet(QUIZ, {}, 15, true, seed);
      expect(s.questions.length).toBe(15);
      expect(new Set(s.questions.map((x) => x.id)).size).toBe(15);
    }
    const all = filterQuestions(QUIZ.questions, { topics: ["fw-nat"] });
    expect(makeSet(QUIZ, { topics: ["fw-nat"] }, 999, false, 1).questions.length).toBe(all.length);
  });
  it("주제·유형·난이도 필터, 변형(iptables)은 고를 때만", () => {
    const s = makeSet(QUIZ, { topics: ["fw-nat"], types: ["write"], difficulties: ["basic"] }, 50, false, 3);
    expect(s.questions.length).toBeGreaterThan(0);
    for (const x of s.questions) expect([x.topic, x.type, x.difficulty]).toEqual(["fw-nat", "write", "basic"]);
    expect(s.questions.some((x) => x.variant)).toBe(false);
    expect(makeSet(QUIZ, { topics: ["fw-nat"], variants: true }, 50, false, 3).questions.some((x) => x.variant === "iptables")).toBe(true);
  });
  it("모든 주제가 랜덤 세트를 만든다", () => {
    for (const t of QUIZ.topics) expect(makeSet(QUIZ, { topics: [t.id] }, 5, true, 9).questions.length).toBe(5);
  });
  it("기본 토폴로지는 표의 값, 값 바꾸기는 문제·정답이 같은 값으로 바뀐다", () => {
    const base = makeSet(QUIZ, { only: ["fwnat-001"] }, 1, false, 1).questions[0];
    expect(base.prompt).toContain("ens33");
    expect(base.prompt).toContain("172.16.20.10");
    expect(base.prompt).not.toContain("{{");
    let changed = false;
    for (let seed = 1; seed <= 30; seed++) {
      const s = makeSet(QUIZ, { only: ["fwnat-001"] }, 1, true, seed);
      const x = s.questions[0];
      expect(x.prompt).not.toContain("{{");
      expect(x.answers![0]).toContain(s.values.DMZ_IP);
      expect(x.answers![0]).toContain(s.values.EXT_IF);
      expect(gradeWrite(x, x.answers![0]).verdict).toBe("right");
      if (s.values.DMZ_IP !== "172.16.20.10" || s.values.EXT_IF !== "ens33") changed = true;
    }
    expect(changed).toBe(true);
  });
  it("같은 시드는 같은 세트", () => {
    const ids = (seed: number) => makeSet(QUIZ, {}, 10, true, seed).questions.map((x) => x.prompt);
    expect(ids(42)).toEqual(ids(42));
  });
  it("모르는 변수는 그대로 둔다", () => {
    expect(fill("a {{X}} {{Y}}", { X: "1" })).toBe("a 1 {{Y}}");
  });
});

describe("기록", () => {
  it("문제별 정답률·틀린 문제·세트 시간", () => {
    recordAnswer("fwnat-001", "right");
    recordAnswer("fwnat-001", "wrong");
    recordAnswer("fwnat-002", "review");
    recordSet({ topics: ["fw-nat"], count: 2, right: 0, review: 1, seconds: 95 });
    const r = loadRecords();
    expect(r.stats["fwnat-001"]).toMatchObject({ tries: 2, right: 1, last: "wrong" });
    expect(retryIds(r).sort()).toEqual(["fwnat-001", "fwnat-002"]);
    expect(r.sets[0]).toMatchObject({ count: 2, seconds: 95 });
    settleReview("fwnat-002", true);
    expect(retryIds(loadRecords())).toEqual(["fwnat-001"]);
  });
  it("틀린 문제만 다시: only 필터", () => {
    const s = makeSet(QUIZ, { only: ["fwnat-001", "ca-001"] }, 10, false, 1);
    expect(s.questions.map((x) => x.id).sort()).toEqual(["ca-001", "fwnat-001"]);
  });
  it("가져온 문제 파일을 합친다", () => {
    const extra: QuizFile = { format: "cm-quiz", version: 1, topics: [{ id: "ntp", label: "NTP", order: 5 }], questions: [{ ...QUIZ.questions[0], id: "ntp-001", topic: "ntp" }] };
    const m = mergeQuiz(QUIZ, [extra]);
    expect(m.topics.at(-1)?.id).toBe("ntp");
    expect(checkQuizFile(m)).toEqual([]);
  });
});
