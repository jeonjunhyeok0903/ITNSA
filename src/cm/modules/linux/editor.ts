/** vim·nano 흉내. 자주 쓰는 키만 지원한다. */
import type { KeyInput, ScreenApp, ScreenFrame, ScreenLine } from "@/cm/core/types";

export interface EditFile {
  path: string;
  /** 없는 파일이면 null */
  text: string | null;
  save(path: string, text: string): void;
  read(path: string): string;
  dirOk(path: string): boolean;
}

const toLines = (s: string) => s.replace(/\n$/, "").split("\n");
const indentOf = (s: string) => s.match(/^\s*/)![0];
const TAB = 8;
/** 탭을 펼쳐 보여준다 */
function expand(s: string, upto = s.length): string {
  let out = "";
  for (const c of s.slice(0, upto)) out += c === "\t" ? " ".repeat(TAB - (out.length % TAB)) : c;
  return out;
}

abstract class Editor implements ScreenApp {
  lines: string[];
  y = 0;
  x = 0;
  top = 0;
  done = false;
  dirty = false;
  path: string;
  protected existed: boolean;

  constructor(
    protected file: EditFile,
    at: number,
  ) {
    this.path = file.path;
    this.existed = file.text !== null;
    this.lines = toLines(file.text ?? "");
    this.y = Math.max(0, Math.min(this.lines.length, at) - 1);
  }
  abstract key(k: KeyInput): void;
  abstract paste(text: string): void;
  abstract render(rows: number, cols: number): ScreenFrame;

  protected get line() {
    return this.lines[this.y] ?? "";
  }
  protected set line(v: string) {
    this.lines[this.y] = v;
    this.dirty = true;
  }
  protected insert(text: string) {
    const parts = text.split("\n");
    const tail = this.line.slice(this.x);
    const head = this.line.slice(0, this.x);
    if (parts.length === 1) {
      this.line = head + text + tail;
      this.x += text.length;
      return;
    }
    this.lines.splice(this.y, 1, head + parts[0], ...parts.slice(1, -1), parts.at(-1)! + tail);
    this.y += parts.length - 1;
    this.x = parts.at(-1)!.length;
    this.dirty = true;
  }
  protected backspace() {
    if (this.x > 0) {
      this.line = this.line.slice(0, this.x - 1) + this.line.slice(this.x);
      this.x--;
    } else if (this.y > 0) {
      const l = this.line;
      this.lines.splice(this.y, 1);
      this.y--;
      this.x = this.line.length;
      this.line += l;
    }
  }
  protected del() {
    if (this.x < this.line.length) this.line = this.line.slice(0, this.x) + this.line.slice(this.x + 1);
    else if (this.y < this.lines.length - 1) {
      this.line += this.lines[this.y + 1];
      this.lines.splice(this.y + 1, 1);
    }
  }
  protected write(path: string): string | null {
    if (!path) return "E32: No file name";
    if (!this.file.dirOk(path)) return `E212: Can't open file for writing`;
    try {
      this.file.save(path, this.lines.join("\n") + "\n");
    } catch (e) {
      return `E212: ${(e as Error).message}`;
    }
    this.dirty = false;
    return null;
  }
  protected search(re: RegExp, dir: 1 | -1, from = this.x): boolean {
    const n = this.lines.length;
    for (let i = 0; i <= n; i++) {
      const y = (this.y + dir * i + n * 2) % n;
      const hits = [...this.lines[y].matchAll(new RegExp(re.source, "g" + re.flags.replace("g", "")))].map((m) => m.index);
      const ok = hits.filter((x) => i > 0 && i < n ? true : i === 0 ? (dir > 0 ? x > from : x < from) : true);
      if (ok.length) {
        this.y = y;
        this.x = dir > 0 ? ok[0] : ok.at(-1)!;
        return true;
      }
    }
    return false;
  }
  /** 본문 화면: 긴 줄은 다음 줄로 넘긴다 */
  protected view(rows: number, cols: number, gutter: number, number: boolean): { lines: ScreenLine[]; cursor: { row: number; col: number } } {
    const width = Math.max(10, cols - gutter);
    const height = (y: number) => Math.max(1, Math.ceil((expand(this.lines[y]).length + (y === this.y ? 1 : 0)) / width));
    if (this.y < this.top) this.top = this.y;
    for (;;) {
      let used = 0;
      for (let y = this.top; y <= this.y; y++) used += height(y);
      if (used <= rows || this.top >= this.y) break;
      this.top++;
    }
    const out: ScreenLine[] = [];
    let cursor = { row: 0, col: 0 };
    for (let y = this.top; y < this.lines.length && out.length < rows; y++) {
      const text = expand(this.lines[y]);
      if (y === this.y) {
        const col = expand(this.lines[y], this.x).length;
        cursor = { row: out.length + Math.floor(col / width), col: (col % width) + gutter };
      }
      for (let i = 0; i < height(y) && out.length < rows; i++) {
        const pre = number ? (i ? "" : String(y + 1)).padStart(gutter - 1) + " " : "";
        out.push({ text: pre + text.slice(i * width, (i + 1) * width), style: /^\s*(#|\/\/|;)/.test(this.lines[y]) ? "comment" : undefined });
      }
    }
    return { lines: out, cursor };
  }
}

type Mode = "normal" | "insert" | "command" | "visual" | "replace";

export class Vim extends Editor {
  mode: Mode = "normal";
  private cmd = "";
  private msg: string;
  private pending = "";
  private reg = { text: "", line: true };
  private undoStack: { lines: string[]; y: number; x: number }[] = [];
  private redoStack: { lines: string[]; y: number; x: number }[] = [];
  private last: RegExp | null = null;
  private lastDir: 1 | -1 = 1;
  private anchor = { y: 0, x: 0 };
  private lineWise = false;
  private lastChange: KeyInput[] = [];
  private recording: KeyInput[] = [];
  private replaying = false;
  private autoindent = false;
  private history: string[] = [];
  private historyAt = 0;

  constructor(
    file: EditFile,
    at: number,
    private number: boolean,
  ) {
    super(file, at);
    this.msg = file.path ? `"${file.path}" ${this.existed ? `${this.lines.length}L, ${file.text!.length}B` : "[New]"}` : "";
  }

  private snap() {
    this.undoStack.push({ lines: [...this.lines], y: this.y, x: this.x });
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
  }
  private restore(from: typeof this.undoStack, to: typeof this.undoStack) {
    const s = from.pop();
    if (!s) {
      this.msg = from === this.undoStack ? "Already at oldest change" : "Already at newest change";
      return;
    }
    to.push({ lines: [...this.lines], y: this.y, x: this.x });
    [this.lines, this.y, this.x] = [s.lines, s.y, s.x];
    this.dirty = true;
  }
  private clamp() {
    this.y = Math.max(0, Math.min(this.y, this.lines.length - 1));
    const max = this.mode === "insert" || this.mode === "replace" || this.mode === "visual" ? this.line.length : Math.max(0, this.line.length - 1);
    this.x = Math.max(0, Math.min(this.x, max));
  }

  paste(text: string) {
    if (this.mode === "insert") this.insert(text);
    else
      for (const c of text) {
        if (this.done) return;
        this.key(c === "\n" ? { key: "Enter" } : { key: c });
      }
    this.clamp();
  }

  key(k: KeyInput) {
    // Ctrl+[ 는 Esc. Ctrl+C도 Esc처럼
    if (k.ctrl && (k.key === "[" || k.key.toLowerCase() === "c")) k = { key: "Escape" };
    if (this.mode === "command") this.commandKey(k);
    else if (this.mode === "insert" || this.mode === "replace") {
      if (!this.replaying) this.recording.push(k);
      this.insertKey(k);
    } else this.normalKey(k);
    if (!this.done) this.clamp();
  }

  private insertKey(k: KeyInput) {
    const { key } = k;
    if (k.ctrl) {
      if (key.toLowerCase() === "w") {
        const head = this.line.slice(0, this.x).replace(/\S+\s*$/, "");
        this.line = head + this.line.slice(this.x);
        this.x = head.length;
      } else if (key.toLowerCase() === "u") {
        this.line = this.line.slice(this.x);
        this.x = 0;
      }
      return;
    }
    switch (key) {
      case "Escape":
        this.mode = "normal";
        this.x--;
        this.lastChange = [...this.recording];
        return;
      case "Enter": {
        const ind = this.autoindent ? indentOf(this.line) : "";
        return this.insert("\n" + ind);
      }
      case "Tab": return this.insert("\t");
      case "Backspace": return this.mode === "replace" ? void this.x-- : this.backspace();
      case "Delete": return this.del();
    }
    if (this.move(key)) return;
    if (key.length >= 1 && !/^[A-Z][a-z]+/.test(key)) {
      if (this.mode === "replace" && this.x < this.line.length) this.line = this.line.slice(0, this.x) + this.line.slice(this.x + 1);
      this.insert(key);
    }
  }
  private move(key: string): boolean {
    switch (key) {
      case "ArrowLeft": this.x--; break;
      case "ArrowRight": this.x++; break;
      case "ArrowUp": this.y--; break;
      case "ArrowDown": this.y++; break;
      case "Home": this.x = 0; break;
      case "End": this.x = this.line.length; break;
      case "PageUp": this.y -= 20; break;
      case "PageDown": this.y += 20; break;
      default: return false;
    }
    this.clamp();
    return true;
  }

  // ── 일반 모드 ────────────────────────────────────────

  /** 이동 명령의 목적지. 이동이 아니면 null */
  private motion(m: string, count: number): { y: number; x: number; line?: boolean; incl?: boolean } | null {
    const L = this.lines;
    let { y, x } = this;
    const word = (big: boolean) => (big ? /\S+/g : /\w+|[^\s\w]+/g);
    switch (m) {
      case "h": case "Backspace": case "ArrowLeft": return { y, x: Math.max(0, x - count) };
      case "l": case " ": case "ArrowRight": return { y, x: Math.min(this.line.length, x + count) };
      case "j": case "ArrowDown": case "Enter": return { y: Math.min(L.length - 1, y + count), x, line: true };
      case "k": case "ArrowUp": return { y: Math.max(0, y - count), x, line: true };
      case "0": case "Home": return { y, x: 0 };
      case "^": return { y, x: indentOf(this.line).length };
      case "$": case "End": return { y: Math.min(L.length - 1, y + count - 1), x: Math.max(0, L[Math.min(L.length - 1, y + count - 1)].length - 1), incl: true };
      case "G": return { y: L.length - 1, x, line: true };
      case "gg": return { y: 0, x: 0, line: true };
      case "w": case "W":
        for (let i = 0; i < count; i++) {
          const next = [...L[y].matchAll(word(m === "W"))].find((r) => r.index > x);
          if (next) x = next.index;
          else if (y < L.length - 1) {
            y++;
            x = indentOf(L[y]).length;
          } else x = L[y].length;
        }
        return { y, x };
      case "e": case "E":
        for (let i = 0; i < count; i++) {
          for (;;) {
            const next = [...L[y].matchAll(word(m === "E"))].map((r) => r.index + r[0].length - 1).find((e) => e > x);
            if (next !== undefined) {
              x = next;
              break;
            }
            if (y >= L.length - 1) break;
            y++;
            x = -1;
          }
        }
        return { y, x, incl: true };
      case "b": case "B":
        for (let i = 0; i < count; i++) {
          for (;;) {
            const prev = [...L[y].matchAll(word(m === "B"))].map((r) => r.index).filter((s) => s < x).at(-1);
            if (prev !== undefined) {
              x = prev;
              break;
            }
            if (y === 0) {
              x = 0;
              break;
            }
            y--;
            x = L[y].length + 1;
          }
        }
        return { y, x };
      case "{": while (y > 0 && L[--y].trim()); return { y, x: 0 };
      case "}": while (y < L.length - 1 && L[++y].trim()); return { y, x: 0 };
      case "%": {
        const pairs = "(){}[]";
        const col = [...this.line].findIndex((c, i) => i >= x && pairs.includes(c));
        if (col < 0) return null;
        const at = pairs.indexOf(this.line[col]);
        const dir = at % 2 ? -1 : 1;
        const other = pairs[at + dir];
        let depth = 0;
        for (let yy = y, xx = col; yy >= 0 && yy < L.length; yy += dir, xx = dir > 0 ? 0 : (L[yy]?.length ?? 0) - 1)
          for (; xx >= 0 && xx < L[yy].length; xx += dir) {
            if (L[yy][xx] === this.line[col]) depth++;
            else if (L[yy][xx] === other && --depth === 0) return { y: yy, x: xx, incl: true };
          }
        return null;
      }
    }
    const f = m.match(/^([fFtT])(.)$/);
    if (f) {
      const i = f[1] === "f" || f[1] === "t" ? this.line.indexOf(f[2], x + 1) : this.line.lastIndexOf(f[2], x - 1);
      return i < 0 ? null : { y, x: f[1] === "t" ? i - 1 : f[1] === "T" ? i + 1 : i, incl: f[1] === "f" || f[1] === "t" };
    }
    return null;
  }
  private cut(y1: number, x1: number, y2: number, x2: number, line: boolean, remove: boolean) {
    if (y1 > y2 || (y1 === y2 && x1 > x2)) [y1, x1, y2, x2] = [y2, x2, y1, x1];
    if (line) {
      this.reg = { text: this.lines.slice(y1, y2 + 1).join("\n"), line: true };
      if (remove) {
        this.lines.splice(y1, y2 - y1 + 1);
        if (!this.lines.length) this.lines = [""];
        this.dirty = true;
      }
      this.y = y1;
      const n = y2 - y1 + 1;
      if (n > 2) this.msg = remove ? `${n} fewer lines` : `${n} lines yanked`;
      return;
    }
    const part = this.lines.slice(y1, y2 + 1);
    if (y1 === y2) this.reg = { text: part[0].slice(x1, x2), line: false };
    else this.reg = { text: [part[0].slice(x1), ...part.slice(1, -1), part.at(-1)!.slice(0, x2)].join("\n"), line: false };
    if (remove) {
      this.lines.splice(y1, y2 - y1 + 1, this.lines[y1].slice(0, x1) + this.lines[y2].slice(x2));
      this.dirty = true;
    }
    this.y = y1;
    this.x = x1;
  }
  private textObject(o: string): { x1: number; x2: number } | null {
    const around = o[0] === "a";
    if (o[1] === "w") {
      const m = [...this.line.matchAll(/\w+|[^\s\w]+|\s+/g)].find((r) => r.index <= this.x && r.index + r[0].length > this.x);
      if (!m) return null;
      let x2 = m.index + m[0].length;
      if (around) x2 += indentOf(this.line.slice(x2)).length;
      return { x1: m.index, x2 };
    }
    const [a, b] = { '"': ['"', '"'], "'": ["'", "'"], "(": ["(", ")"], ")": ["(", ")"], "{": ["{", "}"], "}": ["{", "}"], "[": ["[", "]"], "<": ["<", ">"] }[o[1]] ?? [];
    if (!a) return null;
    let s = this.line.lastIndexOf(a, this.x);
    if (s < 0) s = this.line.indexOf(a);
    const e = this.line.indexOf(b, Math.max(s + 1, a === b && this.line[this.x] === a && s === this.x ? this.x + 1 : this.x));
    return s < 0 || e < 0 ? null : around ? { x1: s, x2: e + 1 } : { x1: s + 1, x2: e };
  }
  private startInsert(mode: Mode = "insert") {
    this.mode = mode;
    this.msg = "";
  }
  private put(after: boolean, count: number) {
    if (!this.reg.text && !this.reg.line) return;
    this.snap();
    this.dirty = true;
    for (let i = 0; i < count; i++) {
      if (this.reg.line) {
        const at = after ? this.y + 1 : this.y;
        this.lines.splice(at, 0, ...this.reg.text.split("\n"));
        this.y = at;
        this.x = indentOf(this.line).length;
      } else {
        if (after && this.line.length) this.x++;
        this.insert(this.reg.text);
        this.x--;
      }
    }
  }

  private normalKey(k: KeyInput) {
    if (k.ctrl) {
      const key = k.key.toLowerCase();
      if (key === "r") this.restore(this.redoStack, this.undoStack);
      else if (key === "d" || key === "f") this.y += key === "d" ? 10 : 20;
      else if (key === "u" || key === "b") this.y -= key === "u" ? 10 : 20;
      else if (key === "v") this.toVisual(true);
      return;
    }
    if (k.key === "Escape") {
      this.pending = "";
      if (this.mode === "visual") this.mode = "normal";
      this.msg = "";
      return;
    }
    if (!this.pending && !this.replaying) this.recording = [];
    if (!this.replaying) this.recording.push(k);
    if (k.key.length > 1) {
      if (this.pending) {
        this.pending = "";
        return;
      }
      if (k.key === "Delete") this.pending = "x";
      else if (this.move(k.key)) return;
      else if (k.key === "Enter") {
        this.y++;
        return;
      } else if (k.key === "Backspace") {
        this.x--;
        return;
      } else return;
    } else this.pending += k.key;

    const m = this.pending.match(/^([1-9]\d*)?(?:([dcy><])([1-9]\d*)?)?(.*)$/)!;
    const count = Number(m[1] ?? 1) * Number(m[3] ?? 1);
    const op = m[2];
    const rest = m[4];
    if (this.mode === "visual" && this.visual(this.pending)) return;
    if (!rest) return;
    if (/^([fFtTrg]|[ia])$/.test(rest) && !(op === undefined && /^[ia]$/.test(rest))) return; // 다음 글자를 기다린다
    this.pending = "";
    if (op) this.operator(op, rest, count, m[1] !== undefined || m[3] !== undefined);
    else this.single(rest, count, m[1] !== undefined);
  }
  private finish() {
    if (!this.replaying && this.mode === "normal") this.lastChange = [...this.recording];
  }
  private operator(op: string, rest: string, count: number, counted: boolean) {
    if (rest === op) {
      const y2 = Math.min(this.lines.length - 1, this.y + count - 1);
      if (op !== "y") this.snap();
      if (op === ">" || op === "<") return this.shift(this.y, y2, op);
      if (op === "c") {
        const ind = this.autoindent ? indentOf(this.line) : "";
        this.cut(this.y, 0, y2, 0, true, false);
        this.lines.splice(this.y, y2 - this.y + 1, ind);
        this.dirty = true;
        this.x = ind.length;
        return this.startInsert();
      }
      const x = this.x;
      const y = this.y;
      this.cut(this.y, 0, y2, 0, true, op === "d");
      if (op === "y") [this.y, this.x] = [y, x];
      return this.finish();
    }
    if (/^[ia]./.test(rest)) {
      const t = this.textObject(rest);
      if (!t) return;
      this.snap();
      this.cut(this.y, t.x1, this.y, t.x2, false, op !== "y");
      if (op === "c") this.startInsert();
      return this.finish();
    }
    let to = rest === "G" && counted ? { y: Math.min(this.lines.length, count) - 1, x: 0, line: true } : this.motion(op === "c" && rest === "w" ? "e" : rest, count);
    if (!to) return;
    const start = { y: this.y, x: this.x };
    if (op !== "y") this.snap();
    if (op === ">" || op === "<") return this.shift(Math.min(start.y, to.y), Math.max(start.y, to.y), op);
    // dw가 줄 끝을 넘어가면 그 줄에서 멈춘다
    if (rest.toLowerCase() === "w" && to.y > start.y) to = { y: start.y, x: this.line.length };
    this.cut(start.y, start.x, to.y, to.x + ("incl" in to && to.incl ? 1 : 0), !!("line" in to && to.line), op !== "y");
    if (op === "y") [this.y, this.x] = [Math.min(start.y, to.y), Math.min(start.x, to.x)];
    if (op === "c") {
      if ("line" in to && to.line) {
        this.lines.splice(this.y, 0, "");
        this.x = 0;
      }
      this.startInsert();
    }
    this.finish();
  }
  private shift(y1: number, y2: number, op: string) {
    for (let y = y1; y <= y2; y++) this.lines[y] = op === ">" ? (this.lines[y] ? "\t" + this.lines[y] : "") : this.lines[y].replace(/^(\t| {1,8})/, "");
    this.dirty = true;
    this.finish();
  }
  private single(c: string, count: number, counted: boolean) {
    this.msg = "";
    if (c === "G" && counted) {
      this.y = count - 1;
      return;
    }
    const to = this.motion(c, count);
    if (to) {
      this.y = to.y;
      this.x = to.x;
      return;
    }
    if (c[0] === "r" && c.length === 2) {
      this.snap();
      this.line = this.line.slice(0, this.x) + c[1].repeat(count) + this.line.slice(this.x + count);
      return this.finish();
    }
    switch (c) {
      case "i": this.snap(); return this.startInsert();
      case "a": this.snap(); this.x++; return this.startInsert();
      case "I": this.snap(); this.x = indentOf(this.line).length; return this.startInsert();
      case "A": this.snap(); this.x = this.line.length; return this.startInsert();
      case "R": this.snap(); return this.startInsert("replace");
      case "o": case "O": {
        this.snap();
        const ind = this.autoindent ? indentOf(this.line) : "";
        if (c === "o") this.y++;
        this.lines.splice(this.y, 0, ind);
        this.x = ind.length;
        this.dirty = true;
        return this.startInsert();
      }
      case "s": this.snap(); this.cut(this.y, this.x, this.y, this.x + count, false, true); return this.startInsert();
      case "S": return this.operator("c", "c", count, counted);
      case "x": this.snap(); this.cut(this.y, this.x, this.y, Math.min(this.line.length, this.x + count), false, true); return this.finish();
      case "X": this.snap(); this.cut(this.y, Math.max(0, this.x - count), this.y, this.x, false, true); return this.finish();
      case "D": case "C":
        this.snap();
        this.cut(this.y, this.x, this.y, this.line.length, false, true);
        if (c === "C") return this.startInsert();
        return this.finish();
      case "Y": return this.operator("y", "y", count, counted);
      case "p": this.put(true, count); return this.finish();
      case "P": this.put(false, count); return this.finish();
      case "J":
        this.snap();
        if (this.y < this.lines.length - 1) {
          this.x = this.line.length;
          this.line = `${this.line} ${this.lines[this.y + 1].trim()}`;
          this.lines.splice(this.y + 1, 1);
        }
        return this.finish();
      case "~": {
        this.snap();
        const ch = this.line[this.x] ?? "";
        this.line = this.line.slice(0, this.x) + (ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase()) + this.line.slice(this.x + 1);
        this.x++;
        return this.finish();
      }
      case "u": return this.restore(this.undoStack, this.redoStack);
      case ".": {
        this.replaying = true;
        const keys = [...this.lastChange];
        for (const k of keys) this.key(k);
        this.replaying = false;
        return;
      }
      case "v": case "V": return this.toVisual(c === "V");
      case ":": case "/": case "?":
        this.mode = "command";
        this.cmd = c + (c === ":" && counted ? `.,.+${count - 1}` : "");
        this.historyAt = this.history.length;
        return;
      case "n": case "N":
        if (this.last && !this.search(this.last, (c === "n" ? this.lastDir : -this.lastDir) as 1 | -1)) this.msg = `E486: Pattern not found: ${this.last.source}`;
        return;
      case "*": {
        const w = this.textObject("iw");
        if (w) {
          this.last = new RegExp(`\\b${this.line.slice(w.x1, w.x2).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
          this.search(this.last, (this.lastDir = 1));
        }
        return;
      }
      case "ZZ": return void this.ex("wq");
      case "ZQ": return void this.ex("q!");
      case "Z": this.pending = "Z"; return;
    }
  }

  private toVisual(line: boolean) {
    this.mode = "visual";
    this.lineWise = line;
    this.anchor = { y: this.y, x: this.x };
    this.msg = "";
  }
  /** 비주얼 모드에서 처리했으면 true */
  private visual(p: string): boolean {
    const [y1, y2] = [Math.min(this.y, this.anchor.y), Math.max(this.y, this.anchor.y)];
    if (p === ":") {
      this.pending = "";
      this.mode = "command";
      this.cmd = `:${y1 + 1},${y2 + 1}`;
      return true;
    }
    if (p === "V" || p === "v") {
      this.pending = "";
      this.lineWise = p === "V";
      return true;
    }
    if (!/^[dxyc><pI]$/.test(p)) return false;
    this.pending = "";
    this.snap();
    const a = this.anchor;
    const after = a.y > this.y || (a.y === this.y && a.x > this.x);
    const [s, e] = after ? [{ y: this.y, x: this.x }, a] : [a, { y: this.y, x: this.x }];
    this.mode = "normal";
    if (p === ">" || p === "<") this.shift(y1, y2, p);
    else if (p === "I") {
      this.y = y1;
      this.x = s.x;
      this.startInsert();
    } else {
      const old = this.reg;
      this.cut(s.y, s.x, e.y, e.x + 1, this.lineWise, p !== "y");
      if (p === "p") {
        this.reg = old;
        this.put(false, 1);
      }
      if (p === "c") {
        if (this.lineWise) this.lines.splice(this.y, 0, "");
        this.startInsert();
      }
    }
    return true;
  }

  // ── 명령줄 ───────────────────────────────────────────

  private commandKey(k: KeyInput) {
    if (k.ctrl) {
      if (k.key.toLowerCase() === "u") this.cmd = this.cmd[0];
      return;
    }
    if (k.key === "Escape") {
      this.mode = "normal";
      this.cmd = "";
      return;
    }
    if (k.key === "Backspace") {
      this.cmd = this.cmd.slice(0, -1);
      if (!this.cmd) this.mode = "normal";
      return;
    }
    if (k.key === "ArrowUp" || k.key === "ArrowDown") {
      this.historyAt = Math.max(0, Math.min(this.history.length, this.historyAt + (k.key === "ArrowUp" ? -1 : 1)));
      this.cmd = this.history[this.historyAt] ?? ":";
      return;
    }
    if (k.key !== "Enter") {
      if (k.key.length === 1 || !/^[A-Z][a-z]+/.test(k.key)) this.cmd += k.key;
      return;
    }
    const cmd = this.cmd;
    this.history.push(cmd);
    this.mode = "normal";
    this.cmd = "";
    this.msg = "";
    if (cmd[0] === ":") return this.ex(cmd.slice(1).trim());
    this.lastDir = cmd[0] === "/" ? 1 : -1;
    if (cmd.length > 1) this.last = vimRegex(cmd.slice(1));
    if (this.last && !this.search(this.last, this.lastDir)) this.msg = `E486: Pattern not found: ${cmd.slice(1)}`;
  }
  private ex(cmd: string) {
    const set = cmd.match(/^se?t?\s+(.+)$/);
    if (set && /^set?\s/.test(cmd)) {
      for (const o of set[1].split(/\s+/)) {
        if (/^(nu|number)$/.test(o)) this.number = true;
        else if (/^(nonu|nonumber)$/.test(o)) this.number = false;
        else if (/^(ai|autoindent|si|smartindent|ci|cindent)$/.test(o)) this.autoindent = true;
        else if (/^no(ai|autoindent|si)$/.test(o)) this.autoindent = false;
      }
      return;
    }
    const m = cmd.match(/^(%|(?:\d+|\.|\$|\.\+\d+|'<)(?:,(?:\d+|\.|\$|\.\+\d+|\+\d+|'>))?)?\s*(.*)$/)!;
    const at = (s: string) => (s === "." ? this.y : s === "$" ? this.lines.length - 1 : s.startsWith(".+") || s.startsWith("+") ? this.y + Number(s.replace(/^\.?\+/, "")) : Number(s) - 1);
    let [y1, y2] = [this.y, this.y];
    if (m[1] === "%") [y1, y2] = [0, this.lines.length - 1];
    else if (m[1]) {
      const r = m[1].split(",").map(at);
      [y1, y2] = [r[0], Math.min(this.lines.length - 1, r[1] ?? r[0])];
    }
    const body = m[2];
    if (!body) {
      if (m[1]) this.y = y2;
      return;
    }
    const sub = body.match(/^s(?:ubstitute)?([/#|,@!])/);
    if (sub) {
      const d = sub[1];
      const list: string[] = [];
      let cur = "";
      for (let i = sub[0].length; i < body.length; i++) {
        if (body[i] === "\\" && i + 1 < body.length) cur += body[i] === "\\" && body[i + 1] === d ? body[++i] : body[i] + body[++i];
        else if (body[i] === d) {
          list.push(cur);
          cur = "";
        } else cur += body[i];
      }
      list.push(cur);
      const [from, to = "", flags = ""] = list;
      const re = new RegExp((from ? vimRegex(from) : (this.last ?? /$^/)).source, (flags.includes("g") ? "g" : "") + (flags.includes("i") ? "i" : ""));
      this.last = new RegExp(re.source);
      this.snap();
      let n = 0;
      for (let y = y1; y <= y2; y++) {
        const next = this.lines[y].replace(re, (...a) => {
          n++;
          return to.replace(/\\(\d|&|[\s\S])|&/g, (all, e) => (all === "&" ? a[0] : /\d/.test(e) ? (a[Number(e)] ?? "") : e === "t" ? "\t" : e === "r" || e === "n" ? "\n" : e));
        });
        if (next !== this.lines[y]) {
          this.lines[y] = next;
          this.y = y;
          this.dirty = true;
        }
      }
      this.lines = this.lines.flatMap((l) => l.split("\n"));
      this.msg = n ? (n > 1 ? `${n} substitutions on ${y2 - y1 + 1} lines` : "") : `E486: Pattern not found: ${from}`;
      return;
    }
    const g = body.match(/^(g|v)\/((?:\\.|[^\\/])*)\/(.*)$/);
    if (g) {
      const re = vimRegex(g[2]);
      if (g[3] === "d") {
        this.snap();
        this.lines = this.lines.filter((l) => re.test(l) === (g[1] === "v"));
        if (!this.lines.length) this.lines = [""];
        this.dirty = true;
      }
      return;
    }
    if (/^d(elete)?$/.test(body)) {
      this.snap();
      return this.cut(y1, 0, y2, 0, true, true);
    }
    if (/^y(ank)?$/.test(body)) return this.cut(y1, 0, y2, 0, true, false);
    const cp = body.match(/^(t|co|copy|m|move)\s*(\d+|\.|\$)$/);
    if (cp) {
      this.snap();
      const part = this.lines.slice(y1, y2 + 1);
      let to = at(cp[2]) + 1;
      if (cp[1].startsWith("m")) {
        this.lines.splice(y1, part.length);
        if (to > y1) to -= part.length;
      }
      this.lines.splice(to, 0, ...part);
      this.dirty = true;
      return;
    }
    const sh = body.match(/^([<>])+$/);
    if (sh) {
      this.snap();
      return this.shift(y1, y2, sh[1]);
    }
    const r = body.match(/^r(?:ead)?\s+(.+)$/);
    if (r) {
      try {
        const add = toLines(this.file.read(r[1]));
        this.snap();
        this.lines.splice(this.y + 1, 0, ...add);
        this.dirty = true;
      } catch {
        this.msg = `E484: Can't open file ${r[1]}`;
      }
      return;
    }
    const w = body.match(/^(w|wq|x|q|wa|qa|wqa|xa|e|noh|nohlsearch|syntax|up|undo|redo)(!?)(?:\s+(.*))?$/);
    if (!w) {
      this.msg = `E492: Not an editor command: ${cmd}`;
      return;
    }
    const [, c, bang, name] = w;
    if (/^(w|x|up)/.test(c)) {
      const path = name || this.path;
      const err = this.write(path);
      if (err) {
        this.msg = err;
        return;
      }
      const fresh = !this.existed && path === this.path;
      this.path ||= path;
      this.existed = true;
      this.msg = `"${path}"${fresh ? " [New]" : ""} ${this.lines.length}L, ${this.lines.join("\n").length + 1}B written`;
    }
    if (/^(wq|x|xa|wqa)$/.test(c)) this.done = true;
    if (c === "q" || c === "qa") {
      if (this.dirty && !bang) this.msg = "E37: No write since last change (add ! to override)";
      else this.done = true;
    }
    if (c === "e" && bang) {
      this.lines = toLines(this.file.text ?? "");
      this.dirty = false;
    }
  }

  render(rows: number, cols: number): ScreenFrame {
    const gutter = this.number ? Math.max(4, String(this.lines.length).length + 1) : 0;
    const body = this.view(rows - 1, cols, gutter, this.number);
    while (body.lines.length < rows - 1) body.lines.push({ text: "~", style: "dim" });
    const pos = `${this.y + 1},${this.x + 1}`;
    if (this.mode === "command") return { lines: [...body.lines, { text: this.cmd }], cursor: { row: rows - 1, col: this.cmd.length } };
    const left = this.mode === "insert" ? "-- INSERT --" : this.mode === "replace" ? "-- REPLACE --" : this.mode === "visual" ? (this.lineWise ? "-- VISUAL LINE --" : "-- VISUAL --") : this.msg;
    return { lines: [...body.lines, { text: left.slice(0, cols - 16).padEnd(Math.max(0, cols - 18)) + (this.pending + " ").padEnd(5) + pos }], cursor: body.cursor };
  }
}

/** vim 정규식 → JS (기본 magic 모드) */
function vimRegex(src: string): RegExp {
  const ci = /\\c/.test(src);
  let s = src.replace(/\\c/g, "");
  if (s.startsWith("\\v")) s = s.slice(2);
  else s = s.replace(/\\([(){}+?|=])|\[[^\]]*\]|([(){}+?|])/g, (m, esc, bare) => (esc ? (esc === "=" ? "?" : esc) : bare ? `\\${bare}` : m));
  s = s.replace(/\\</g, "\\b(?=\\w)").replace(/\\>/g, "\\b(?<=\\w)");
  try {
    return new RegExp(s, ci ? "i" : "");
  } catch {
    return new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  }
}

export class Nano extends Editor {
  private ask: { label: string; text: string; run(answer: string | null): void; yn?: boolean } | null = null;
  private msg: string;
  private clip: string[] = [];
  private cutting = false;
  private find = "";

  constructor(file: EditFile, at: number) {
    super(file, at);
    this.msg = this.existed ? `[ Read ${this.lines.length} lines ]` : file.path ? "[ New File ]" : "";
  }
  paste(text: string) {
    if (this.ask) this.ask.text += text.replace(/\n/g, "");
    else this.insert(text);
  }
  private saveAs(then?: () => void) {
    this.ask = {
      label: "File Name to Write: ",
      text: this.path,
      run: (a) => {
        if (a === null) return void (this.msg = "[ Cancelled ]");
        const err = this.write(a);
        if (err) return void (this.msg = `[ Error writing ${a}: No such file or directory ]`);
        this.path = a;
        this.msg = `[ Wrote ${this.lines.length} lines ]`;
        then?.();
      },
    };
  }
  key(k: KeyInput) {
    const ctrl = k.ctrl ? k.key.toLowerCase() : "";
    if (this.ask) {
      const q = this.ask;
      if (ctrl === "c" || k.key === "Escape") {
        this.ask = null;
        this.msg = "[ Cancelled ]";
        if (!q.yn) q.run(null);
      } else if (q.yn) {
        if (/^[yn]$/i.test(k.key) && !k.ctrl) {
          this.ask = null;
          q.run(k.key.toLowerCase());
        }
      } else if (k.key === "Enter") {
        this.ask = null;
        q.run(q.text);
      } else if (k.key === "Backspace") q.text = q.text.slice(0, -1);
      else if (!k.ctrl && !k.alt && (k.key.length === 1 || !/^[A-Z][a-z]+/.test(k.key))) q.text += k.key;
      return;
    }
    this.msg = "";
    const cut = this.cutting;
    this.cutting = false;
    if (k.alt) {
      if (k.key === "6") {
        this.clip = [this.line];
        this.y++;
      } else if (k.key.toLowerCase() === "u") this.msg = "[ 실행 취소는 vim의 u를 쓰세요 ]";
      return this.clamp();
    }
    if (k.ctrl) {
      switch (ctrl) {
        case "o": return this.saveAs();
        case "s": {
          const err = this.write(this.path);
          this.msg = err ? `[ ${err} ]` : `[ Wrote ${this.lines.length} lines ]`;
          return;
        }
        case "x":
          if (!this.dirty) this.done = true;
          else this.ask = { label: "Save modified buffer? (Y/N, ^C 취소)", text: "", yn: true, run: (a) => (a === "y" ? this.saveAs(() => (this.done = true)) : void (this.done = true)) };
          return;
        case "k":
          this.clip = cut ? [...this.clip, this.line] : [this.line];
          this.cutting = true;
          this.lines.splice(this.y, 1);
          if (!this.lines.length) this.lines = [""];
          this.dirty = true;
          this.x = 0;
          return this.clamp();
        case "u":
          if (this.clip.length) {
            this.lines.splice(this.y, 0, ...this.clip);
            this.y += this.clip.length;
            this.x = 0;
            this.dirty = true;
          }
          return this.clamp();
        case "w": case "q":
          this.ask = {
            label: `Search${this.find ? ` [${this.find}]` : ""}: `,
            text: "",
            run: (a) => {
              if (a === null) return;
              this.find = a || this.find;
              if (this.find && !this.search(new RegExp(this.find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), ctrl === "w" ? 1 : -1)) this.msg = `[ "${this.find}" not found ]`;
            },
          };
          return;
        case "\\":
          this.ask = { label: "Search (to replace): ", text: "", run: (a) => a && (this.ask = { label: "Replace with: ", text: "", run: (b) => {
            if (b === null) return;
            const n = this.lines.join("\n").split(a).length - 1;
            this.lines = this.lines.map((l) => l.split(a).join(b));
            this.dirty ||= n > 0;
            this.msg = `[ Replaced ${n} occurrences ]`;
          } }) };
          return;
        case "_": case "-": case "/":
          this.ask = { label: "Enter line number, column number: ", text: "", run: (a) => void (a && ((this.y = Number(a.split(",")[0]) - 1), this.clamp())) };
          return;
        case "a": this.x = 0; return;
        case "e": this.x = this.line.length; return;
        case "y": this.y -= 20; return this.clamp();
        case "v": this.y += 20; return this.clamp();
        case "d": return this.del();
        case "c": this.msg = `[ line ${this.y + 1}/${this.lines.length}, col ${this.x + 1} ]`; return;
        case "g": this.msg = "[ ^O 저장  ^X 나가기  ^W 찾기  ^K 잘라내기  ^U 붙이기  ^\\ 바꾸기 ]"; return;
      }
      return;
    }
    switch (k.key) {
      case "Enter": return this.insert("\n");
      case "Tab": return this.insert("\t");
      case "Backspace": return this.backspace();
      case "Delete": return this.del();
      case "ArrowLeft": if (this.x > 0) this.x--; else if (this.y > 0) { this.y--; this.x = this.line.length; } return;
      case "ArrowRight": if (this.x < this.line.length) this.x++; else if (this.y < this.lines.length - 1) { this.y++; this.x = 0; } return;
      case "ArrowUp": this.y--; return this.clamp();
      case "ArrowDown": this.y++; return this.clamp();
      case "Home": this.x = 0; return;
      case "End": this.x = this.line.length; return;
      case "PageUp": this.y -= 20; return this.clamp();
      case "PageDown": this.y += 20; return this.clamp();
    }
    if (k.key.length === 1 || !/^[A-Z][a-z]+/.test(k.key)) this.insert(k.key);
  }
  private clamp() {
    this.y = Math.max(0, Math.min(this.y, this.lines.length - 1));
    this.x = Math.max(0, Math.min(this.x, this.line.length));
  }
  render(rows: number, cols: number): ScreenFrame {
    const title = `  GNU nano 8.4${(this.path || "New Buffer").padStart(Math.floor(cols / 2))}${this.dirty ? "  Modified" : ""}`.padEnd(cols);
    const height = rows - 4;
    const body = this.view(height, cols, 0, false);
    while (body.lines.length < height) body.lines.push({ text: "" });
    const help: ScreenLine[] = this.ask
      ? [{ text: this.ask.yn ? " Y Yes" : "^G Help    M-D DOS Format", style: "bar" }, { text: this.ask.yn ? " N No     ^C Cancel" : "^C Cancel  M-A Append", style: "bar" }]
      : [{ text: "^G Help   ^O Write Out ^W Where Is ^K Cut   ^\\ Replace", style: "bar" }, { text: "^X Exit   ^S Save      ^/ Go To    ^U Paste ^C Location", style: "bar" }];
    const status = this.ask ? this.ask.label + this.ask.text : this.msg.padStart(Math.floor((cols + this.msg.length) / 2));
    return {
      lines: [{ text: title, style: "status" }, ...body.lines, { text: status, style: this.ask ? "status" : undefined }, ...help],
      cursor: this.ask ? { row: rows - 3, col: status.length } : { row: body.cursor.row + 1, col: body.cursor.col },
    };
  }
}
