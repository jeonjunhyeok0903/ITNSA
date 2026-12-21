/**
 * 브라우저 터미널. 시뮬레이터 하나를 붙여 쓴다.
 * 글자 입력은 숨은 textarea로 받아 붙여넣기·한글 입력기도 처리한다.
 */
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type Ref } from "react";
import type { ScreenFrame, Simulator } from "../types";

export type RowStyle = "ok" | "bad" | "info" | "hint";
interface Row {
  id: number;
  text: string;
  style?: RowStyle;
}

export interface TerminalHandle {
  print(text: string, style?: RowStyle): void;
  focus(): void;
}

/** 줄을 가로챈 결과. null이면 터미널이 sim.exec를 그대로 실행한다 */
export interface Intercept {
  output?: string;
  style?: RowStyle;
}

interface Props {
  sim: Simulator;
  /** Enter를 눌렀을 때 먼저 불린다 (훈련 모드의 정답 확인) */
  onSubmit?: (line: string) => Intercept | null;
  /** 명령이 실행된 뒤 */
  onChange?: () => void;
  /** 프롬프트 대신 보여줄 글자 (파일 작성 훈련). 여러 줄을 한꺼번에 붙여넣으면 줄마다 다시 부른다 */
  prompt?: () => string | undefined;
  /** 시작할 때 보여줄 안내 */
  intro?: string;
  className?: string;
  ref?: Ref<TerminalHandle>;
}

const MAX_ROWS = 3000;

/** PowerShell 자동완성에서 지금 고른 후보. menu면 목록을 펼친 상태(Ctrl+Space) */
interface Pick {
  before: string;
  beforeAt: number;
  head: string;
  tail: string;
  list: string[];
  at: number;
  menu: boolean;
}

export default function Terminal({ sim, onSubmit, onChange, prompt, intro, className = "", ref }: Props) {
  const [rows, setRows] = useState<Row[]>([]);
  const [line, setLine] = useState("");
  const [cursor, setCursor] = useState(0);
  const [composing, setComposing] = useState("");
  const [pick, setPick] = useState<Pick | null>(null);
  const [focused, setFocused] = useState(false);
  const [size, setSize] = useState({ rows: 24, cols: 80, ch: 8.4 });
  const [, redraw] = useState(0);
  const nextId = useRef(0);
  const history = useRef<string[]>([]);
  const historyAt = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const ruler = useRef<HTMLSpanElement>(null);

  const screen = sim.screen && !sim.screen.done ? sim.screen : null;
  const livePrompt = () => prompt?.() ?? sim.prompt();
  const shownPrompt = livePrompt();
  const fileLine = prompt?.() !== undefined;

  const print = useCallback((text: string, style?: RowStyle) => {
    if (!text) return;
    const lines = text.replace(/\n$/, "").split("\n");
    setRows((old) => [...old, ...lines.map((t) => ({ id: nextId.current++, text: t, style }))].slice(-MAX_ROWS));
  }, []);

  useImperativeHandle(ref, () => ({ print, focus: () => input.current?.focus() }), [print]);

  // 새 장비가 붙으면 화면을 비운다
  useEffect(() => {
    setRows([]);
    setLine("");
    setCursor(0);
    setPick(null);
    history.current = [];
    historyAt.current = 0;
    print(intro ?? sim.banner?.() ?? "", intro ? "info" : undefined);
    input.current?.focus();
  }, [sim, intro, print]);

  useLayoutEffect(() => {
    const el = box.current;
    if (el && !screen) el.scrollTop = el.scrollHeight;
  }, [rows, line, screen, shownPrompt, pick]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const r = ruler.current!.getBoundingClientRect();
      const ch = r.width / 10 || 8.4;
      setSize({ rows: Math.max(8, Math.floor((el.clientHeight - 24) / (r.height || 20))), cols: Math.max(40, Math.floor((el.clientWidth - 28) / ch)), ch });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const edit = (text: string, at = text.length) => {
    setLine(text);
    setCursor(Math.max(0, Math.min(at, text.length)));
    setPick(null);
  };

  const choose = (p: Pick, to: number) => {
    const at = ((to % p.list.length) + p.list.length) % p.list.length;
    edit(p.head + p.list[at] + p.tail, p.head.length + p.list[at].length);
    setPick({ ...p, at });
  };
  /** 목록을 글자 칸에 맞춰 위에서 아래로 채운다 (PowerShell과 같은 순서). 화면보다 길면 고른 줄 근처만 */
  const menuGrid = (p: Pick) => {
    const width = Math.min(size.cols, Math.max(...p.list.map((x) => x.length)) + 2);
    const high = Math.ceil(p.list.length / Math.max(1, Math.floor(size.cols / width)));
    const show = Math.min(high, Math.max(3, size.rows - 3));
    const top = Math.max(0, Math.min(high - show, (p.at % high) - Math.floor(show / 2)));
    return { width, high, top, show };
  };
  /** 펼친 목록에서 쓰는 키. 처리했으면 true. 그 밖의 키는 고른 것을 남기고 평소대로 */
  const menuKey = (p: Pick, key: string, ctrl: boolean, shift: boolean) => {
    const { high } = menuGrid(p);
    const n = p.list.length;
    if (ctrl ? key === " " : key === "Tab") choose(p, p.at + (shift ? -1 : 1));
    else if (ctrl) return false;
    else if (key === "ArrowDown") choose(p, p.at + 1);
    else if (key === "ArrowUp") choose(p, p.at - 1);
    else if (key === "ArrowRight") choose(p, p.at + high < n ? p.at + high : p.at % high);
    else if (key === "ArrowLeft") choose(p, p.at >= high ? p.at - high : p.at + high * Math.floor((n - 1 - p.at) / high));
    else if (key === "Enter") setPick(null);
    else if (key === "Escape") edit(p.before, p.beforeAt);
    else return false;
    return true;
  };
  const startPick = (menu: boolean, back = false) => {
    const { head, list } = sim.candidates!(line.slice(0, cursor));
    if (!list.length) return;
    choose({ before: line, beforeAt: cursor, head, tail: line.slice(cursor), list, at: 0, menu: menu && list.length > 1 }, back ? -1 : 0);
  };

  const submit = (text: string) => {
    const hidden = sim.hideInput;
    print(livePrompt() + (hidden ? "" : text) || " ");
    if (text.trim() && !hidden && history.current.at(-1) !== text) history.current.push(text);
    historyAt.current = history.current.length;
    edit("");
    const hit = onSubmit?.(text);
    if (hit) print(hit.output ?? "", hit.style);
    else {
      const out = sim.exec(text);
      if (out === "\f") setRows([]);
      else print(out);
    }
    onChange?.();
  };

  const insert = (text: string) => {
    if (screen) {
      screen.paste(text.replace(/\r/g, "")); // 줄바꿈은 Enter로 처리된다
      afterScreen();
      return;
    }
    let cur = line;
    let at = cursor;
    const chars = [...text.replace(/\r/g, "")];
    for (let i = 0; i < chars.length; i++) {
      const c = chars[i];
      // 붙여넣은 명령이 vim을 열었으면 나머지는 vim에 들어간다
      if (sim.screen && !sim.screen.done) {
        sim.screen.paste(chars.slice(i).join(""));
        afterScreen();
        break;
      }
      if (c === "\n") {
        submit(cur);
        cur = "";
        at = 0;
        continue;
      }
      if (c === "?" && !fileLine && sim.help) {
        const help = sim.help(cur.slice(0, at));
        if (help !== null) {
          print(`${livePrompt()}${cur}?`);
          print(help);
          continue;
        }
      }
      cur = cur.slice(0, at) + c + cur.slice(at);
      at += c.length;
    }
    edit(cur, at);
  };

  const afterScreen = () => {
    redraw((n) => n + 1);
    if (!sim.screen || sim.screen.done) {
      print(sim.resume?.() ?? "");
      onChange?.();
    }
  };

  const recall = (step: number) => {
    const h = history.current;
    historyAt.current = Math.max(0, Math.min(h.length, historyAt.current + step));
    edit(h[historyAt.current] ?? "");
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    const { key, ctrlKey: ctrl, altKey: alt, shiftKey: shift, metaKey } = e;
    if (metaKey || ["Shift", "Control", "Alt", "Meta", "F5", "F11", "F12", "HangulMode", "Process"].includes(key)) return;
    const selected = !window.getSelection()?.isCollapsed;
    if (ctrl && key.toLowerCase() === "c" && (selected || shift)) return; // 복사
    if (ctrl && key.toLowerCase() === "v") return; // 붙여넣기는 paste 이벤트로

    if (screen) {
      if (key.length === 1 && !ctrl && !alt) return; // 글자는 input 이벤트로
      e.preventDefault();
      screen.key({ key, ctrl, alt, shift });
      afterScreen();
      return;
    }
    const stop = () => e.preventDefault();
    if (pick?.menu && menuKey(pick, key, ctrl, shift)) return stop();
    if (pick && key !== "Tab") setPick(null); // 다른 키를 누르면 고른 후보로 정해진다
    if (ctrl) {
      switch (key.toLowerCase()) {
        case " ":
          if (fileLine || !sim.candidates) return;
          stop();
          return startPick(true);
        case "a": stop(); return setCursor(0);
        case "e": stop(); return setCursor(line.length);
        case "u": stop(); return edit(line.slice(cursor), 0);
        case "k": stop(); return edit(line.slice(0, cursor), cursor);
        case "w": { stop(); const head = line.slice(0, cursor).replace(/\S+\s*$/, ""); return edit(head + line.slice(cursor), head.length); }
        case "p": stop(); return recall(-1);
        case "n": stop(); return recall(1);
        case "l": stop(); return setRows([]);
        case "c":
          stop();
          print(`${shownPrompt}${line}^C`);
          sim.interrupt?.();
          edit("");
          return onChange?.();
        case "d": {
          stop();
          const out = line ? null : (sim.eof?.() ?? null);
          if (out === null) return;
          print(`${shownPrompt}^D`);
          print(out);
          return onChange?.();
        }
        case "z": {
          stop();
          const out = fileLine ? null : (sim.ctrlZ?.(line) ?? null);
          print(`${shownPrompt}${line}^Z`);
          if (out !== null) print(out);
          edit("");
          return onChange?.();
        }
      }
      return;
    }
    switch (key) {
      case "Enter": stop(); return submit(line);
      case "Tab": {
        stop();
        if (fileLine) return insert("\t");
        if (sim.candidates) return pick ? choose(pick, pick.at + (shift ? -1 : 1)) : startPick(false, shift);
        const r = sim.complete?.(line.slice(0, cursor));
        if (!r) return;
        if (r.output) {
          print(shownPrompt + line);
          print(r.output);
        }
        return edit(r.line + line.slice(cursor), r.line.length);
      }
      case "Backspace": stop(); return cursor ? edit(line.slice(0, cursor - 1) + line.slice(cursor), cursor - 1) : undefined;
      case "Delete": stop(); return edit(line.slice(0, cursor) + line.slice(cursor + 1), cursor);
      case "ArrowLeft": stop(); return setCursor(Math.max(0, cursor - 1));
      case "ArrowRight": stop(); return setCursor(Math.min(line.length, cursor + 1));
      case "ArrowUp": stop(); return recall(-1);
      case "ArrowDown": stop(); return recall(1);
      case "Home": stop(); return setCursor(0);
      case "End": stop(); return setCursor(line.length);
    }
  };

  const onPaste = (e: ClipboardEvent) => {
    e.preventDefault();
    const text = e.clipboardData.getData("text");
    if (screen) {
      screen.paste(text.replace(/\r/g, ""));
      afterScreen();
    } else insert(text);
  };

  const frame: ScreenFrame | null = screen ? screen.render(size.rows, size.cols) : null;
  const shown = sim.hideInput ? "" : line.slice(0, cursor) + composing + line.slice(cursor);
  const caret = sim.hideInput ? 0 : cursor + composing.length;

  return (
    <div
      ref={box}
      className={`term ${className}`}
      onMouseUp={() => {
        if (window.getSelection()?.isCollapsed) input.current?.focus();
      }}
    >
      <span ref={ruler} className="term-ruler" aria-hidden="true">
        0123456789
      </span>
      {frame ? (
        <div className="term-screen">
          {frame.lines.map((l, i) => (
            <div key={i} className={`term-row ${l.style ? `term-${l.style}` : ""}`}>
              {frame.cursor.row === i ? <WithCaret text={l.text} at={frame.cursor.col} on={focused} extra={composing} /> : l.text || " "}
            </div>
          ))}
        </div>
      ) : (
        <>
          {rows.map((r) => (
            <div key={r.id} className={`term-row ${r.style ? `term-${r.style}` : ""}`}>
              {r.text || " "}
            </div>
          ))}
          <div className="term-row">
            <span className={fileLine ? "term-hint" : undefined}>{shownPrompt}</span>
            <WithCaret text={shown} at={caret} on={focused} />
          </div>
          {pick?.menu && <PickMenu pick={pick} {...menuGrid(pick)} />}
        </>
      )}
      <textarea
        ref={input}
        className="term-input"
        aria-label="터미널 입력"
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        rows={1}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onCompositionUpdate={(e) => setComposing(e.data)}
        onCompositionEnd={(e) => {
          setComposing("");
          e.currentTarget.value = "";
          insert(e.data);
        }}
        onInput={(e) => {
          if ((e.nativeEvent as InputEvent).isComposing) return;
          const el = e.currentTarget;
          const text = el.value;
          el.value = "";
          if (text) insert(text);
        }}
      />
    </div>
  );
}

function PickMenu({ pick, width, high, top, show }: { pick: Pick; width: number; high: number; top: number; show: number }) {
  return (
    <div role="listbox" aria-label="자동완성 후보">
      {Array.from({ length: show }, (_, r) => (
        <div key={r} className="term-row">
          {pick.list.map((x, i) =>
            i % high === top + r ? (
              <span key={i}>
                <span role="option" aria-selected={i === pick.at} className={i === pick.at ? "term-status" : undefined}>
                  {x}
                </span>
                {" ".repeat(Math.max(0, width - x.length))}
              </span>
            ) : null,
          )}
        </div>
      ))}
    </div>
  );
}

function WithCaret({ text, at, on, extra = "" }: { text: string; at: number; on: boolean; extra?: string }) {
  const t = text.slice(0, at) + extra + text.slice(at);
  const i = at + extra.length;
  return (
    <>
      {t.slice(0, i)}
      <span className={on ? "term-caret" : "term-caret term-caret-off"}>{t[i] ?? " "}</span>
      {t.slice(i + 1)}
    </>
  );
}
