/** 훈련 공통 로직과 샘플 문제 전체 점검 */
import { beforeEach, describe, expect, it } from "vitest";
import { makeBlanks } from "@/core/blanks";
import { DrillSession } from "@/core/drill";
import { applyItem, checkAnswer, expandItems, grade, startSim } from "@/core/engine";
import { addWrong, findNoteItem, GRADUATE, loadNotes, markRight, sortNotes } from "@/core/notes";
import { addCustom, loadCustom, mergeProblems, parseProblemFile, toProblemFile } from "@/core/problems";
import { setStorage } from "@/core/storage";
import type { Problem } from "@/core/types";
import { BUILTIN, makeSim } from "@/modules";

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

const cli = BUILTIN.filter((p) => p.type !== "gui");

describe("샘플 문제", () => {
  it("id가 겹치지 않고 형식 검사를 통과한다", () => {
    expect(new Set(BUILTIN.map((p) => p.id)).size).toBe(BUILTIN.length);
    const { problems, errors } = parseProblemFile(toProblemFile(BUILTIN));
    expect(errors).toEqual([]);
    expect(problems).toHaveLength(BUILTIN.length);
  });

  it.each(cli.map((p) => [p.id, p] as const))("%s: 거부되는 줄이 없고 정답을 그대로 치면 만점이다", (_, p) => {
    expect(checkAnswer(p, makeSim).map((f) => `${f.item.text} → ${f.output}`)).toEqual([]);
    const sim = startSim(p, makeSim);
    const items = expandItems(p.answer);
    items.forEach((it, i) => {
      if (it.kind === "cmd") sim.settle(it.text);
      applyItem(sim, items, i);
    });
    sim.settle(null);
    const r = grade(p, makeSim, sim);
    expect(r.lines.filter((l) => l.status !== "ok" && l.status !== "none").map((l) => `${l.status}: ${l.item.text}`)).toEqual([]);
    expect(r.total).toBeGreaterThan(0);
    expect(r.score).toBe(r.total);
  });

  it.each(cli.map((p) => [p.id, p] as const))("%s: 아무것도 안 하면 0점에 가깝다", (_, p) => {
    const r = grade(p, makeSim, startSim(p, makeSim));
    expect(r.score / r.total).toBeLessThan(0.15);
  });

  it.each(cli.map((p) => [p.id, p] as const))("%s: 따라치기로 끝까지 갈 수 있다", (_, p) => {
    const d = new DrillSession(p, makeSim);
    let guard = 0;
    while (!d.done && guard++ < 1000) {
      const text = d.item!.text;
      const r = d.submit(text);
      expect(`${text} → ${r.kind}`).toBe(`${text} → right`);
    }
    expect(d.done).toBe(true);
    expect(d.missed.size).toBe(0);
    expect(d.finished).toBe(d.total);
  });
});

describe("한 줄 훈련", () => {
  const p = cli.find((x) => x.id === "sample-cml-basic")!;
  it("틀리면 실행하지 않고, 조회 명령은 그냥 실행한다", () => {
    const d = new DrillSession(p, makeSim);
    const at = d.index;
    expect(d.submit("hostname WRONG").kind).toBe("wrong");
    expect(d.index).toBe(at);
    expect([...d.missed]).toEqual([at]);
  });
  it("중간 줄부터 한 줄만 훈련할 수 있다", () => {
    const items = expandItems(p.answer);
    const i = items.findIndex((x) => x.text.trim().startsWith("ip domain"));
    expect(i).toBeGreaterThan(0);
    const d = new DrillSession(p, makeSim, i, i + 1);
    expect(d.item?.index).toBe(i);
    expect(d.submit(items[i].text).kind).toBe("right");
    expect(d.done).toBe(true);
  });
});

describe("빈칸", () => {
  it("가린 토큰을 이어 붙이면 원래 줄이 된다", () => {
    for (const level of [1, 2, 3] as const) {
      const t = makeBlanks(" ip address 10.0.0.1 255.255.255.0", level);
      expect(t.map((x) => x.text).join("")).toBe(" ip address 10.0.0.1 255.255.255.0");
      expect(t.some((x) => x.hidden)).toBe(true);
    }
  });
});

describe("오답 노트", () => {
  const n = { problemId: "p", index: 1, text: "ip nat inside", context: "R1(config-if)#" };
  it("틀린 횟수를 세고 자주 틀린 것부터 나온다", () => {
    addWrong([n]);
    addWrong([{ ...n, index: 2, text: "b" }]);
    addWrong([n]);
    expect(sortNotes(loadNotes()).map((x) => [x.text, x.wrong])).toEqual([
      ["ip nat inside", 2],
      ["b", 1],
    ]);
  });
  it(`${GRADUATE}번 연속 맞히면 빠지고, 틀리면 다시 센다`, () => {
    addWrong([n]);
    markRight(n);
    addWrong([n]);
    expect(loadNotes()[0].streak).toBe(0);
    for (let i = 0; i < GRADUATE; i++) markRight(n);
    expect(loadNotes()).toEqual([]);
  });
  it("문제가 수정돼 줄 번호가 밀려도 같은 줄을 찾는다", () => {
    const p = { id: "p", track: "cisco-cml", category: "c", title: "t", description: "", answer: ["enable", "conf t", "hostname A", "ip nat inside"] } as Problem;
    const note = { ...n, wrong: 1, streak: 0, last: "" };
    expect(findNoteItem(p, note)?.index).toBe(3);
    expect(findNoteItem({ ...p, answer: ["enable"] }, note)).toBeNull();
  });
});

describe("문제 파일", () => {
  const p: Problem = { id: "x1", track: "cisco-pt", category: "c", title: "t", description: "d", answer: ["enable"] };
  it("내보낸 파일을 다시 가져올 수 있고, 같은 id는 바뀐다", () => {
    addCustom(parseProblemFile(toProblemFile([p])).problems);
    addCustom([{ ...p, title: "새 제목" }]);
    expect(loadCustom()).toHaveLength(1);
    expect(mergeProblems(BUILTIN, loadCustom()).find((x) => x.id === "x1")?.title).toBe("새 제목");
  });
  it("오답을 저장해도 문제 객체는 그대로다 (훈련 화면이 초기화되지 않게)", () => {
    addCustom([p]);
    const before = loadCustom();
    addWrong([{ problemId: "x1", index: 0, text: "enable", context: "", got: "x" }]);
    expect(loadCustom()).toBe(before);
    addCustom([{ ...p, title: "바뀜" }]);
    expect(loadCustom()[0].title).toBe("바뀜");
  });
  it("잘못된 파일은 이유를 알려준다", () => {
    expect(parseProblemFile("{").errors.length).toBeGreaterThan(0);
    const r = parseProblemFile(JSON.stringify({ problems: [{ id: "a", track: "mac", title: "t", category: "c", description: "", answer: [] }] }));
    expect(r.problems).toEqual([]);
    expect(r.errors.length).toBeGreaterThan(0);
  });
});
