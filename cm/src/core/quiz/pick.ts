/** 랜덤 출제, 문제 파일 검사·합치기 */
import { gradeQuestion, modelInput } from "./grade";
import type { Difficulty, QuizFile, QuizQuestion, QuizType } from "./types";
import { instantiate, makeRng, questionValues, shuffle, topologyValues, varsIn } from "./vars";

export interface QuizFilter {
  topics?: string[];
  types?: QuizType[];
  difficulties?: Difficulty[];
  /** iptables 같은 변형 문제도 낼지 */
  variants?: boolean;
  /** 이 문제들 안에서만 (틀린 문제 다시 풀기) */
  only?: string[];
}

export interface QuizSet {
  seed: number;
  randomize: boolean;
  /** 값을 넣은 문제 */
  questions: QuizQuestion[];
  values: Record<string, string>;
}

export function filterQuestions(all: QuizQuestion[], f: QuizFilter): QuizQuestion[] {
  return all.filter(
    (q) =>
      (!f.topics?.length || f.topics.includes(q.topic)) &&
      (!f.types?.length || f.types.includes(q.type)) &&
      (!f.difficulties?.length || f.difficulties.includes(q.difficulty)) &&
      (f.variants || !q.variant) &&
      (!f.only || f.only.includes(q.id)),
  );
}

/** 조건에 맞는 문제 중 count개를 겹치지 않게 고른다. 값 바꾸기는 세트 전체가 같은 토폴로지를 쓴다 */
export function makeSet(file: QuizFile, f: QuizFilter, count: number, randomize: boolean, seed = Date.now()): QuizSet {
  const rng = makeRng(seed);
  const pool = filterQuestions(file.questions, f);
  const chosen = shuffle(pool, rng).slice(0, Math.max(0, count));
  const topo = topologyValues(file.topology, randomize, rng);
  const questions = chosen.map((q) => {
    const vals = questionValues(q, topo, randomize, rng);
    const inst = instantiate(q, vals);
    return inst;
  });
  return { seed, randomize, questions, values: topo };
}

/** 문제 파일 형식 검사. 문제가 있으면 사람이 읽을 오류 목록 */
export function checkQuizFile(file: QuizFile): string[] {
  const errs: string[] = [];
  if (file.format !== "cm-quiz") errs.push('format이 "cm-quiz"가 아닙니다');
  const topics = new Set(file.topics.map((t) => t.id));
  const ids = new Set<string>();
  const topoKeys = new Set(Object.keys(file.topology?.default ?? {}));
  for (const g of file.topology?.variants ?? []) for (const v of g) for (const k of Object.keys(v)) if (!topoKeys.has(k)) errs.push(`토폴로지 변형의 ${k}가 기본값에 없습니다`);
  for (const q of file.questions) {
    const at = `${q.id}:`;
    if (ids.has(q.id)) errs.push(`${at} id가 겹칩니다`);
    ids.add(q.id);
    if (!topics.has(q.topic)) errs.push(`${at} 주제 ${q.topic}이 topics에 없습니다`);
    if (!q.prompt) errs.push(`${at} prompt가 없습니다`);
    if (q.type === "write" && !q.answers?.length && !q.lines?.length) errs.push(`${at} 정답(answers 또는 lines)이 없습니다`);
    if (q.type === "choice" && (!q.choices?.includes(q.answer ?? "") || q.choices.length < 2)) errs.push(`${at} 객관식 정답이 보기에 없습니다`);
    if (q.type === "order" && (q.choices?.length ?? 0) < 2) errs.push(`${at} 순서 문제의 단계가 2개보다 적습니다`);
    if (q.type === "blank") {
      const holes = (q.prompt.match(/_{3,}/g) ?? []).length + (q.context?.match(/_{3,}/g) ?? []).length;
      if (holes !== (q.blanks?.length ?? 0)) errs.push(`${at} 빈칸(___) ${holes}개와 blanks ${q.blanks?.length ?? 0}개가 다릅니다`);
    }
    if (q.type === "predict" && !(q.predict ?? []).every((p) => p.choices.includes(p.answer))) errs.push(`${at} 예측 정답이 보기에 없습니다`);
    // 글에 쓴 변수는 문제 변수나 토폴로지에 있어야 한다
    const known = new Set([...topoKeys, ...Object.keys(q.variables ?? {})]);
    const text = JSON.stringify(q);
    for (const v of varsIn(text)) if (!known.has(v)) errs.push(`${at} 변수 {{${v}}}의 값이 없습니다`);
    // 모범 답안이 스스로 정답으로 채점되는지 (기본값·값 바꾸기 둘 다)
    for (const randomize of [false, true]) {
      const rng = makeRng(7);
      const inst = instantiate(q, questionValues(q, topologyValues(file.topology, randomize, rng), randomize, rng));
      const r = gradeQuestion(inst, modelInput(inst));
      if (r.verdict !== "right") errs.push(`${at} 모범 답안이 정답으로 채점되지 않습니다(${randomize ? "값 바꾸기" : "기본값"})`);
      const left = varsIn(JSON.stringify(inst));
      if (left.length) errs.push(`${at} 값이 들어가지 않은 변수: ${left.join(", ")}`);
      // 해설의 모범 답안도 정답이어야 한다(write)
      if (inst.type === "write" && inst.explanation.model && gradeQuestion(inst, { text: inst.explanation.model }).verdict !== "right")
        errs.push(`${at} 해설의 모범 답안이 정답으로 채점되지 않습니다`);
    }
  }
  return errs;
}

/** 기본 문제에 가져온 문제 파일을 합친다(같은 id면 가져온 쪽, 같은 주제 id면 하나로) */
export function mergeQuiz(base: QuizFile, extra: QuizFile[]): QuizFile {
  const topics = new Map(base.topics.map((t) => [t.id, t]));
  const qs = new Map(base.questions.map((q) => [q.id, q]));
  for (const f of extra) {
    for (const t of f.topics ?? []) if (!topics.has(t.id)) topics.set(t.id, t);
    for (const q of f.questions ?? []) qs.set(q.id, q);
  }
  return { ...base, topics: [...topics.values()].sort((a, b) => (a.order ?? 99) - (b.order ?? 99)), questions: [...qs.values()] };
}

/** 가져오기 파일 읽기 */
export function parseQuizFile(text: string): QuizFile {
  const f = JSON.parse(text) as QuizFile;
  if (!f || f.format !== "cm-quiz" || !Array.isArray(f.questions)) throw new Error('퀴즈 파일이 아닙니다 (format: "cm-quiz", questions 필요)');
  f.topics ??= [];
  return f;
}
