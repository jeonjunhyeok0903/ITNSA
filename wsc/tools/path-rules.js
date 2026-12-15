// (a) 채점이 쓰는 시스템 경로(/etc·/var·/tmp… 아래) 판정 규칙 — tools/quality_report.js가 쓴다 (측정 보정 2026-12-11)
//   허용 목록: tools/rules/default_paths.json (generic = 상위 경로 확인을 멈추는 일반 폴더, defaults = 데비안 13.2 기본 경로, toolNames = 도구 기본 파일 이름)
//   판정 순서(경로가 과제지에 그대로 있으면 이 함수 전에 통과):
//     1) default  — 기본 경로 목록에 정확히 같은 경로가 있음
//     2) created  — 채점 명령 같은 줄에서 touch·cp(받는 쪽)·tee·mkdir·-out으로 새로 만듦, 또는 "cat a b > 파일"처럼 비지 않은 내용을 리디렉션으로 씀
//                   (cat 실제 파일·echo/printf 비지 않은 글자만 — echo ""·cat /dev/null·:·"> 파일"처럼 비우기만 하는 건 아님, 다른 명령의 출력은 불확실해서 아님),
//                   그 폴더도 일반·기본 폴더이거나 과제지에 있음
//     3) toolname — 일반 폴더가 아닌 상위 폴더가 과제지에 있고 나머지가 도구 기본 이름(cacert.pem·newcerts…)
//     4) name     — 일반 폴더가 아닌 상위 폴더와 나머지 이름(파일·하위 폴더 이름)이 모두 과제지에 직접 나옴
//     그 밖 = 미확인(과제지에 있어야 함): folder(상위 폴더만 있고 파일 이름 없음) / none — 불확실하면 항상 미확인
//     단 tools/rules/grading_env_deps.json에 있는 경로(원본 과제지에 경로가 없고 데비안 13에서 기본으로 없거나 확인 못 함)는 env = 채점 환경 의존(미확인과 따로 셈)
'use strict';
module.exports = function pathRules(DP, ENVD) {
  const norm = p => (String(p).replace(/\/+$/, '') || '/').toLowerCase();
  const GEN = new Set(DP.generic.map(x => norm(x.path)));
  const DEF = new Map(DP.defaults.map(x => [norm(x.path), x.why]));
  const ENV = new Map(((ENVD || {}).paths || []).map(x => [norm(x.path), x.why]));
  const TOOL = DP.toolNames.map(x => ({ name: x.name.toLowerCase(), why: x.why }));
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wordIn = (TTl, w) => new RegExp(`(^|[^\\w.-])${esc(w.toLowerCase())}([^\\w-]|$)`).test(TTl);
  // 한 줄 안의 단순 명령(; && || |로 나눔)이 새로 만드는 경로
  function madeBy(line) {
    const out = [];
    for (const seg of String(line).split(/;|&&|\|\||\|/)) {
      const t = seg.trim().split(/\s+/).map(x => x.replace(/^['"]+|['"]+$/g, '')).filter(Boolean);
      let i = 0; while (i < t.length && (/^(sudo|env|then|do|else)$/.test(t[i]) || /^\w+=/.test(t[i]))) i++;
      const cmd = (t[i] || '').split('/').pop(), args = [];
      for (const a of t.slice(i + 1)) { if (/^[<>]|^\d?>/.test(a)) break; if (!a.startsWith('-')) args.push(a); } // 리디렉션 뒤는 인자 아님
      if (cmd === 'touch' || cmd === 'mkdir' || cmd === 'tee') out.push(...args);
      else if (cmd === 'cp' && args.length >= 2) { const dest = args[args.length - 1]; out.push(dest); if (/\/$/.test(dest)) for (const s of args.slice(0, -1)) out.push(dest + s.split('/').pop()); }
      const k = t.indexOf('-out'); if (k >= 0 && t[k + 1]) out.push(t[k + 1]);
      // 리디렉션(> · >> · 1>)으로 비지 않은 내용을 씀: cat 실제 파일 / echo·printf 비지 않은 글자. 2>(오류 출력)·비우기는 아님
      const raw = seg.trim(), rm = raw.match(/(?:^|[^\d>&])(?:1)?>>?\s*(\/[^\s;|&<>]+)/);
      if (rm) {
        const before = raw.slice(0, rm.index + rm[0].indexOf('>') - (/1>$/.test(raw.slice(0, rm.index + rm[0].indexOf('>') + 1)) ? 1 : 0)).trim();
        const w = before.split(/\s+/).filter(Boolean), c0 = (w[0] || '').split('/').pop(), rest = w.slice(1).filter(x => !x.startsWith('-')).map(x => x.replace(/^['"]+|['"]+$/g, ''));
        const content = (c0 === 'cat' && rest.some(x => x && x !== '/dev/null')) || ((c0 === 'echo' || c0 === 'printf') && rest.some(x => x.length));
        if (content) out.push(rm[1].replace(/^['"]+|['"]+$/g, ''));
      }
    }
    return out.filter(x => x.startsWith('/')).map(norm);
  }
  // p: 채점 명령의 시스템 경로, ctx: { TTl: 과제지 본문(소문자), lines: 채점 명령 줄 }
  function classify(p, ctx) {
    const P = norm(p);
    if (DEF.has(P)) return { ok: true, cat: 'default', why: DEF.get(P) };
    if (P.includes('\\')) return { ok: false, cat: 'none', why: '과제지에 없음(Windows 시스템 경로는 기본 목록만 봄)' };
    if (/^\/tmp\/wsc-/.test(P) && (ctx.lines || []).some(l => new RegExp(`>\\s*${esc(P)}(?![\\w.-])`).test(l))) return { ok: true, cat: 'created', why: '채점이 명령 출력을 담는 임시 파일(/tmp/wsc-…)' };
    const made = (ctx.lines || []).find(l => madeBy(l).includes(P));
    if (made) {
      const dir = P.slice(0, P.lastIndexOf('/')) || '/';
      if (GEN.has(dir) || DEF.has(dir) || ctx.TTl.includes(dir) || ctx.lines.some(l => madeBy(l).includes(dir))) return { ok: true, cat: 'created', why: `채점이 만듦: ${made.trim().slice(0, 120)}` };
    }
    const parts = P.split('/').filter(Boolean);
    for (let k = parts.length - 1; k >= 1; k--) {
      const q = '/' + parts.slice(0, k).join('/');
      if (GEN.has(q)) break;
      if (!ctx.TTl.includes(q)) continue;
      const rest = parts.slice(k).join('/'), tn = TOOL.find(x => x.name === rest);
      if (tn) return { ok: true, cat: 'toolname', why: `상위 폴더 ${q}가 과제지에 있음 + ${tn.why}` };
      if (parts.slice(k).every(s => wordIn(ctx.TTl, s))) return { ok: true, cat: 'name', why: `상위 폴더 ${q}와 이름 ${rest}가 과제지에 있음` };
      return { ok: false, cat: 'folder', why: `상위 폴더 ${q}만 과제지에 있음(이름 ${rest} 없음)` };
    }
    return { ok: false, cat: 'none', why: '경로·상위 폴더가 과제지에 없고, 기본 경로·채점이 만드는 파일도 아님' };
  }
  // 채점 환경 의존: 미확인 판정(folder·none) 가운데 tools/rules/grading_env_deps.json 목록에 있는 경로
  function classifyEnv(p, ctx) {
    const c = classify(p, ctx);
    if (!c.ok && ENV.has(norm(p))) return { ok: false, cat: 'env', why: ENV.get(norm(p)) };
    return c;
  }
  return { classify: classifyEnv, madeBy };
};
