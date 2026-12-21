/** 메모리 안의 파일시스템. 처음부터 있던 파일(stock)과 사용자가 바꾼 것을 구분해 채점에 쓴다. */

export interface Node {
  type: "file" | "dir" | "link" | "dev";
  mode: number;
  owner: string;
  group: string;
  mtime: Date;
  content: string;
  target?: string;
  children?: Map<string, Node>;
  /** 설치 이미지나 패키지가 만든 항목이면 원래 내용·권한 */
  stock?: { content: string; mode: number; owner: string; group: string; target?: string };
  /** 인증서처럼 내용 비교가 의미 없는 파일 */
  opaque?: boolean;
  /** 읽을 때마다 계산하는 파일 (/proc/…) */
  gen?: () => string;
}

export class FsError extends Error {}
const ENOENT = "No such file or directory";
const EISDIR = "Is a directory";
const ENOTDIR = "Not a directory";
const EEXIST = "File exists";

export function normalize(path: string, cwd = "/"): string {
  const out: string[] = [];
  for (const p of (path.startsWith("/") ? path : `${cwd}/${path}`).split("/")) {
    if (!p || p === ".") continue;
    if (p === "..") out.pop();
    else out.push(p);
  }
  return "/" + out.join("/");
}
export const dirname = (p: string) => p.replace(/\/[^/]*$/, "") || "/";
export const basename = (p: string) => p.replace(/\/+$/, "").replace(/^.*\//, "") || "/";

export const newDir = (): Node => ({ type: "dir", mode: 0o755, owner: "root", group: "root", mtime: new Date(), content: "", children: new Map() });

export class Vfs {
  root = newDir();
  /** 마운트 지점 → 그 장치의 최상위 디렉터리 */
  mounts = new Map<string, Node>();
  /** 사용자가 지운 원래 파일 */
  removed = new Set<string>();
  private installing = 0;

  /** fn이 만든 파일은 "원래 있던 것"으로 친다 */
  asStock(fn: () => void) {
    this.installing++;
    try {
      fn();
    } finally {
      this.installing--;
    }
  }
  private mark(n: Node) {
    if (this.installing) n.stock = { content: n.content, mode: n.mode, owner: n.owner, group: n.group, target: n.target };
    return n;
  }

  /** 심볼릭 링크를 풀어 실제 경로와 노드를 찾는다. 마지막 항목이 없으면 node는 null */
  locate(path: string, follow = true, depth = 0): { path: string; node: Node | null } {
    if (depth > 20) throw new FsError("Too many levels of symbolic links");
    const parts = normalize(path).split("/").filter(Boolean);
    let cur = this.root;
    let at = "";
    for (let i = 0; i < parts.length; i++) {
      if (cur.type !== "dir") throw new FsError(ENOTDIR);
      const next = cur.children!.get(parts[i]);
      const here = `${at}/${parts[i]}`;
      const last = i === parts.length - 1;
      if (!next) {
        if (last) return { path: here, node: null };
        throw new FsError(ENOENT);
      }
      if (next.type === "link" && (!last || follow)) {
        const target = normalize(next.target!, at || "/");
        return this.locate([target, ...parts.slice(i + 1)].join("/"), follow, depth + 1);
      }
      cur = this.mounts.get(here) ?? next;
      at = here;
    }
    return { path: at || "/", node: this.mounts.get(at || "/") ?? cur };
  }
  get(path: string, follow = true): Node | null {
    try {
      return this.locate(path, follow).node;
    } catch {
      return null;
    }
  }
  exists = (path: string) => this.get(path) !== null;
  isDir = (path: string) => this.get(path)?.type === "dir";
  need(path: string, follow = true): Node {
    const n = this.locate(path, follow).node;
    if (!n) throw new FsError(ENOENT);
    return n;
  }

  read(path: string): string {
    const n = this.need(path);
    if (n.type === "dir") throw new FsError(EISDIR);
    return n.gen ? n.gen() : n.content;
  }
  readOr = (path: string, other = "") => {
    const n = this.get(path);
    return n && n.type !== "dir" ? (n.gen ? n.gen() : n.content) : other;
  };

  private parent(real: string): Node {
    const p = this.locate(dirname(real)).node;
    if (!p) throw new FsError(ENOENT);
    if (p.type !== "dir") throw new FsError(ENOTDIR);
    return p;
  }
  private attach(real: string, n: Node): Node {
    this.parent(real).children!.set(basename(real), this.mark(n));
    this.removed.delete(real);
    return n;
  }

  write(path: string, content: string, append = false, opaque = false): Node {
    const { path: real, node } = this.locate(path);
    if (node) {
      if (node.type === "dir") throw new FsError(EISDIR);
      if (node.type === "dev" || node.gen) return node;
      node.content = append ? node.content + content : content;
      node.opaque = append ? node.opaque : opaque;
      node.mtime = new Date();
      return this.installing ? this.mark(node) : node;
    }
    return this.attach(real, { type: "file", mode: 0o644, owner: "root", group: "root", mtime: new Date(), content, opaque });
  }
  mkdir(path: string, parents = false): void {
    if (parents) {
      const parts = normalize(path).split("/").filter(Boolean);
      for (let i = 1; i <= parts.length; i++) {
        const p = "/" + parts.slice(0, i).join("/");
        const n = this.locate(p);
        if (!n.node) this.attach(n.path, newDir());
        else if (n.node.type !== "dir") throw new FsError(i === parts.length ? EEXIST : ENOTDIR);
      }
      return;
    }
    const { path: real, node } = this.locate(path);
    if (node) throw new FsError(EEXIST);
    this.attach(real, newDir());
  }
  symlink(target: string, path: string) {
    const { path: real, node } = this.locate(path, false);
    if (node) throw new FsError(EEXIST);
    this.attach(real, { type: "link", mode: 0o777, owner: "root", group: "root", mtime: new Date(), content: "", target });
  }
  /** 이미 만들어진 노드를 붙인다 (cp·mv·장치 파일) */
  put(path: string, n: Node) {
    const { path: real } = this.locate(path, false);
    return this.attach(real, n);
  }
  remove(path: string) {
    const { path: real, node } = this.locate(path, false);
    if (!node) throw new FsError(ENOENT);
    if (this.mounts.has(real)) throw new FsError("Device or resource busy");
    this.parent(real).children!.delete(basename(real));
    if (node.stock && !this.installing) this.removed.add(real);
  }
  clone(n: Node): Node {
    const { stock: _, ...rest } = n;
    return { ...rest, mtime: new Date(), content: n.gen ? n.gen() : n.content, gen: undefined, children: n.children && new Map([...n.children].map(([k, c]) => [k, this.clone(c)])) };
  }
  list(path: string): string[] {
    const n = this.need(path);
    if (n.type !== "dir") throw new FsError(ENOTDIR);
    return [...n.children!.keys()].sort((a, b) => a.localeCompare(b, "en"));
  }
  /** 경로와 노드를 깊이 우선으로 훑는다 (링크는 따라가지 않음) */
  *walk(path = "/", node?: Node | null): Generator<[string, Node]> {
    const n = this.mounts.get(path) ?? (node === undefined ? this.get(path, false) : node);
    if (!n) return;
    yield [path, n];
    if (n.children) for (const k of [...n.children.keys()].sort()) yield* this.walk(path === "/" ? `/${k}` : `${path}/${k}`, n.children.get(k));
  }
}

export function modeString(n: Node): string {
  const bits = "rwxrwxrwx".split("").map((c, i) => (n.mode & (1 << (8 - i)) ? c : "-"));
  if (n.mode & 0o4000) bits[2] = bits[2] === "x" ? "s" : "S";
  if (n.mode & 0o2000) bits[5] = bits[5] === "x" ? "s" : "S";
  if (n.mode & 0o1000) bits[8] = bits[8] === "x" ? "t" : "T";
  return { file: "-", dir: "d", link: "l", dev: "b" }[n.type] + bits.join("");
}
/** chmod의 숫자·기호 표기를 적용한다. 잘못된 표기면 null */
export function applyMode(mode: number, spec: string, isDir: boolean): number | null {
  if (/^[0-7]{3,4}$/.test(spec)) return parseInt(spec, 8);
  for (const part of spec.split(",")) {
    const m = part.match(/^([ugoa]*)([+\-=])([rwxXst]*)$/);
    if (!m) return null;
    const who = m[1] && !m[1].includes("a") ? m[1] : "ugo";
    let bits = 0;
    for (const w of who)
      for (const p of m[3]) {
        const v = { r: 4, w: 2, x: 1, X: isDir || mode & 0o111 ? 1 : 0, s: 0, t: 0 }[p]!;
        bits |= v << { u: 6, g: 3, o: 0 }[w]!;
        if (p === "s") bits |= w === "u" ? 0o4000 : w === "g" ? 0o2000 : 0;
        if (p === "t") bits |= 0o1000;
      }
    const mask = [...who].reduce((a, w) => a | (7 << { u: 6, g: 3, o: 0 }[w]!), 0);
    mode = m[2] === "+" ? mode | bits : m[2] === "-" ? mode & ~bits : (mode & ~mask) | bits;
  }
  return mode;
}
