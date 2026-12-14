/** Windows Server 2025 PowerShell 시뮬레이터 */
import { Repl, squash } from "@/cm/core/repl";
import type { Fact, Problem, Simulator } from "@/cm/core/types";
import { canonicalLine, commandsIn, isQueryLine } from "./canonical";
import { CATALOG, type CmdletDef, FEATURES, IGNORED, makeParam } from "./catalog";
import { NATIVE } from "./native";
import { Incomplete, parse, PsSyntax, type Stmt } from "./parser";
import { Ps } from "./runtime";
import { Win } from "./system";

export class WindowsSim extends Repl<void> implements Simulator {
  readonly sys: Win;
  readonly ps: Ps;
  private learned = new Set<string>();

  constructor(env: Problem["env"] = {}) {
    super();
    this.sys = new Win(env);
    this.ps = new Ps(this.sys, (s) => void (this.out += s));
  }
  banner() {
    return "Windows PowerShell\nCopyright (C) Microsoft Corporation. All rights reserved.\n";
  }
  prompt() {
    if (this.question) return this.question.prompt;
    return this.buf ? ">> " : `PS ${this.sys.cwd}> `;
  }

  protected submit(line: string): string {
    if (!this.buf && line.trim()) this.ps.history.push(line);
    this.failed = this.ps.erred = false;
    const src = this.buf ? `${this.buf}\n${line}` : line;
    let list: Stmt[];
    try {
      list = parse(src);
    } catch (e) {
      // 빈 줄을 넣으면 이어 쓰기를 끝낸다 (here-string 안은 제외)
      if (e instanceof Incomplete && (line.trim() || !this.buf || /@["']\s*\n/.test(src))) {
        this.buf = src;
        return "";
      }
      this.buf = "";
      this.failed = true;
      if (e instanceof Incomplete) return "Missing closing '}' or ')' in statement block.\n    + FullyQualifiedErrorId : MissingEndCurlyBrace\n\n";
      if (e instanceof PsSyntax) return `At line:1 char:1\n+ ${line}\n${e.message}\n    + CategoryInfo          : ParserError: (:) [], ParentContainsErrorRecordException\n\n`;
      throw e;
    }
    this.buf = "";
    if (this.learned.size) {
      const key = canonicalLine(this.ps, src);
      if (this.learned.has(key)) {
        this.sys.record("실행한 명령", key);
        return "";
      }
    }
    return this.start(this.ps.top(list, src));
  }
  protected finish() {
    this.failed = this.ps.erred;
  }
  protected knows(name: string) {
    return this.ps.knows(name);
  }

  canonical(line: string): string {
    return this.buf || this.question ? squash(line) : canonicalLine(this.ps, line);
  }
  isQuery(line: string): boolean {
    return !this.buf && !this.question && isQueryLine(this.ps, line);
  }
  facts(): Fact[] {
    return this.sys.facts();
  }
  lineFacts(_file: string, line: string): string[] {
    return [squash(line)];
  }

  learn(lines: string[]) {
    for (const line of lines) {
      let found = false;
      for (const c of commandsIn(line)) {
        const name = c.name.t === "str" ? c.name.v : "";
        if (!name) continue;
        const def = this.ps.lookup(name);
        if (!def) {
          if (/^[A-Za-z]+-[A-Za-z]\w+$/.test(name)) {
            const [verb, noun] = name.split(/-(.*)/);
            this.ps.learned.set(name.toLowerCase(), { name, verb, noun, params: [makeParam("Argument1", 0), makeParam("Argument2", 1), makeParam("Argument3", 2), ...this.dynamic(c.args, [])] });
            found = true;
          } else if (!(name.toLowerCase().replace(/\.exe$/, "") in NATIVE) && !/[\\/]|\.ps1$/.test(name)) {
            this.ps.natives.add(name.toLowerCase().replace(/\.(exe|msc)$/, ""));
            found = true;
          }
          continue;
        }
        if (this.ps.locked(def)) {
          this.ps.unlocked.add(def.name.toLowerCase());
          found = true;
        }
        const more = this.dynamic(c.args, def.params);
        if (more.length) {
          this.ps.learned.set(def.name.toLowerCase(), { ...def, params: [...def.params, ...more] });
          found = true;
        }
        if (/^install-windowsfeature$/i.test(def.name))
          for (const a of c.args)
            if (!("param" in a))
              for (const e of a.value.t === "array" ? a.value.items : [a.value])
                if (e.t === "str" && !this.sys.featureName(e.v)) {
                  this.sys.extraFeatures.add(e.v);
                  found = true;
                }
      }
      if (!found && line.trim()) this.learned.add(canonicalLine(this.ps, line));
    }
  }
  /** 표에 없는 매개변수를 정답에 쓰인 모양대로 만든다 */
  private dynamic(args: ReturnType<typeof commandsIn>[number]["args"], have: CmdletDef["params"]) {
    return args.flatMap((a, i) => {
      if (!("param" in a) || have.some((p) => p.name.toLowerCase().startsWith(a.param.toLowerCase()))) return [];
      const next = args[i + 1];
      return [makeParam(a.param + (a.value || (next && !("param" in next)) ? "" : "?"))];
    });
  }

  readFile = (path: string) => this.sys.read(this.sys.path(path));
  writeFile(path: string, content: string, append = false) {
    const p = this.sys.path(path);
    this.sys.mkdir(p.replace(/\\[^\\]*$/, ""));
    this.sys.write(p, content, append);
  }
  addDisk = (size: string) => this.sys.addDisk(size);

  complete(line: string): { line: string; output?: string } {
    if (this.question) return { line };
    const last = line.match(/[^\s|;({,=]*$/)![0];
    const head = line.slice(0, line.length - last.length);
    const cmd = head.match(/(?:^|[|;({=]\s*)([\w-]+)\s+[^|;]*$/)?.[1];
    const def = cmd ? this.ps.lookup(cmd) : undefined;
    const low = last.toLowerCase();
    let list: string[];
    if (def && last.startsWith("-")) {
      const used = new Set([...head.matchAll(/\s-(\w+)/g)].map((m) => m[1].toLowerCase()));
      const hit = def.params.filter((p) => `-${p.name}`.toLowerCase().startsWith(low) && !used.has(p.name.toLowerCase()));
      // 공통 매개변수는 다른 후보가 없을 때만
      const own = hit.filter((p) => !IGNORED.has(p.name.toLowerCase()));
      list = (own.length ? own : hit).map((p) => `-${p.name}`);
    } else if (def && /^(Install|Uninstall|Get)-WindowsFeature$/.test(def.name)) list = Object.keys(FEATURES).filter((f) => f.toLowerCase().startsWith(low));
    else if (def && /-Service$/.test(def.name)) list = [...this.sys.services.values()].map((s) => s.name).filter((n) => n.toLowerCase().startsWith(low));
    else if (def && /-InterfaceAlias\s+$/i.test(head)) list = this.sys.nics.map((n) => n.name).filter((n) => n.toLowerCase().startsWith(low));
    else if (!cmd || /[|;({=]\s*$/.test(head)) list = [...[...CATALOG.values()].filter((d) => d.name.toLowerCase().startsWith(low) && !this.ps.locked(d)).map((d) => d.name), ...(low.includes("-") ? [] : Object.keys(NATIVE).filter((n) => n.startsWith(low)))];
    else {
      const dir = last.includes("\\") ? last.slice(0, last.lastIndexOf("\\") + 1) : "";
      const at = this.sys.path(dir || ".");
      list = this.sys.children(at).map((f) => dir + f.path.replace(/^.*\\/, "")).filter((n) => n.toLowerCase().startsWith(low));
    }
    if (!list.length) return { line };
    list.sort();
    if (list.length === 1) return { line: head + list[0] };
    let common = list[0];
    for (const x of list) while (!x.toLowerCase().startsWith(common.toLowerCase())) common = common.slice(0, -1);
    if (common.length > last.length) return { line: head + common };
    return { line, output: list.slice(0, 120).join("  ") };
  }
}

export const createWindows = (problem: Problem): Simulator => new WindowsSim(problem.env);
export const WINDOWS_DEVICES = [{ id: "server", label: "Windows Server 2025" }];
