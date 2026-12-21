/** 오답 노트: 틀린 줄을 모으고 자주 틀린 것부터 다시 낸다 */
import { expandItems, type Item } from "./engine";
import { load, save } from "./storage";
import type { Problem } from "./types";

export interface Note {
  problemId: string;
  /** 정답 스크립트에서의 위치. 문제가 바뀌었을 수 있어 text로 다시 확인한다 */
  index: number;
  text: string;
  /** 설정 위치 (interface … / 파일 경로 / 화면 이름) */
  context: string;
  wrong: number;
  /** 연속 정답 수. GRADUATE번이면 노트에서 빠진다 */
  streak: number;
  last: string;
  got?: string;
}

export const GRADUATE = 3;

export const loadNotes = () => load<Note[]>("notes", []);
const same = (a: Pick<Note, "problemId" | "index" | "text">, b: typeof a) =>
  a.problemId === b.problemId && a.index === b.index && a.text === b.text;

export function addWrong(entries: Pick<Note, "problemId" | "index" | "text" | "context" | "got">[]) {
  if (!entries.length) return;
  const notes = loadNotes();
  const last = new Date().toISOString();
  for (const e of entries) {
    const old = notes.find((n) => same(n, e));
    if (old) Object.assign(old, { wrong: old.wrong + 1, streak: 0, last, context: e.context, got: e.got });
    else notes.push({ ...e, wrong: 1, streak: 0, last });
  }
  save("notes", notes);
}

/** 맞힘 기록. 졸업(노트에서 제거)했으면 true */
export function markRight(target: Pick<Note, "problemId" | "index" | "text">): boolean {
  const notes = loadNotes();
  const n = notes.find((x) => same(x, target));
  if (!n) return false;
  n.streak++;
  n.last = new Date().toISOString();
  const done = n.streak >= GRADUATE;
  save("notes", done ? notes.filter((x) => x !== n) : notes);
  return done;
}

export function removeNotes(pred: (n: Note) => boolean) {
  save("notes", loadNotes().filter((n) => !pred(n)));
}

/** 자주 틀린 것 먼저, 같으면 오래전에 본 것 먼저 */
export function sortNotes(notes: Note[]): Note[] {
  const weight = (n: Note) => n.wrong * 2 - n.streak * 3;
  return [...notes].sort((a, b) => weight(b) - weight(a) || a.last.localeCompare(b.last));
}

/** 노트가 가리키는 줄을 현재 문제에서 찾는다. 문제가 수정돼 없어졌으면 null */
export function findNoteItem(problem: Problem, note: Note): Item | null {
  const items = expandItems(problem.answer);
  if (items[note.index]?.text === note.text) return items[note.index];
  return items.find((i) => i.text === note.text) ?? null;
}
