// 솔루션.md → 노션용 섹션 파일로 분할
// node split.js <기출솔루션 폴더> <출력 폴더> <id...>
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
const STYLE = args.includes('--style'); // 사용자 노션 예시 자료 스타일: 맨 위 구분선 + 제목 앞 호스트명 빨간색
const [src, out, ...ids] = args.filter((a) => a !== '--style');
const BIG = 30000;
let HOSTS = new Set();
function hostSet(id) {
  const s = new Set();
  try { for (const h of require('../data/hosts.json')[id] || []) { if (h.name) s.add(h.name.toLowerCase()); if (h.fqdn) s.add(h.fqdn.toLowerCase()); } } catch (e) {}
  return s;
}
// "## 5-1. PUBROOT — …" / "### DS1 · DS2" / "## fw.skill39.net (…)" → 앞쪽 호스트 토큰만 빨간색
function styleHeading(line) {
  const m = line.match(/^(#{2,3} )((?:\d+(?:-\d+)*\.\s+)?)(.*)$/);
  if (!m) return line;
  const isHost = (t) => { const x = t.toLowerCase(); return HOSTS.has(x) || [...HOSTS].some((h) => x.startsWith(h + '.')); };
  const toks = m[3].match(/^([A-Za-z0-9][A-Za-z0-9._-]*)((?:\s*(?:·|\/|,)\s*[A-Za-z0-9][A-Za-z0-9._-]*)*)(?=$|\s)/);
  if (!toks) return line;
  const run = toks[0]; const names = run.split(/\s*(?:·|\/|,)\s*/);
  // 하나 이상은 hosts.json에 있고, 나머지도 장비 이름 꼴(AS3, BR2 …)이어야 함
  if (!names.some(isHost) || !names.every((t) => isHost(t) || /^[A-Z][A-Z0-9-]*\d$/.test(t))) return line;
  const colored = run.replace(/[A-Za-z0-9][A-Za-z0-9._-]*/g, (n) => `<span color="red">${n}</span>`);
  return m[1] + m[2] + colored + m[3].slice(run.length);
}

function sanitize(text, title = '') {
  const lines = text.split('\n'); let fence = null; const res = [];
  for (let line of lines) {
    const m = line.match(/^\s*(`{3,}|~{3,})/);
    if (fence) { const c = line.trim(); if (/^(`{3,}|~{3,})$/.test(c) && c[0] === fence[0] && c.length >= fence.length) fence = null; res.push(line); continue; }
    if (m) { fence = m[1]; res.push(line); continue; }
    // 제목 한 단계 올림
    line = line.replace(/^(#{3,6}) /, (m, h) => (h.length === 3 ? '## ' : '### '));
    if (STYLE && /^#{2,3} /.test(line)) { const st = styleHeading(line); if (st !== line) { res.push(st); continue; } }
    // 인라인 코드 밖만 처리
    line = line.split(/(`+[^`]*`+)/).map((seg, i) => {
      if (i % 2 === 1) return seg;
      seg = seg.replace(/\[([^\]]+)\]\((?!https?:)[^)]*\)/g, '$1');      // 로컬 링크 → 텍스트
      seg = seg.replace(/(Skill39|Skills2022)\*\*/g, '$1\\*\\*');
      seg = seg.replace(/<(?=[A-Za-z/!])/g, '\\<');
      seg = seg.replace(/(?<!\\)~/g, '\\~');
      seg = seg.replace(/(?<!\\)\$/g, '\\$');
      return seg;
    }).join('');
    res.push(line);
  }
  if (STYLE) { // 코드 블록 바로 위의 "`파일경로` …" 한 줄 → "- `파일경로` …" (예시 자료의 '- 작업 설명' 줄)
    let inF = false;
    for (let i = 0; i < res.length; i++) {
      if (/^\s*(`{3,}|~{3,})/.test(res[i])) { inF = !inF; continue; }
      if (!inF && /^`[^`]+`/.test(res[i]) && /^\s*```/.test(res[i + 1] || '')) res[i] = '- ' + res[i];
    }
    // 3과제식 "### 장비" 바로 아래 코드 블록 → "- <서비스> 설정" 한 줄 추가
    const svc = title.replace(/^\d+(?:-\d+)*\.\s*/, '').split(' — ')[0].replace(/\s*\(.*\)\s*$/, '').replace(/\s+Config(?:uration)?$/i, '').trim();
    if (svc) for (let i = res.length - 2; i >= 0; i--)
      if (/^### <span color="red">/.test(res[i]) && /^\s*```/.test(res[i + 1])) res.splice(i + 1, 0, '', `- ${svc} 설정`, '');
  }
  const body = res.join('\n').replace(/\n{3,}/g, '\n\n').trim().replace(/\n+-{3,}$/, '') + '\n';
  return STYLE ? '---\n\n' + body : body;
}
function cleanTitle(h) {
  let t = h.replace(/^#+\s*/, '').trim();
  const marks = [];
  t = t.replace(/(\s*\[[^\]]+\](?:\s*~\s*\[[^\]]+\])?)+\s*$/, (m) => { marks.push(m.trim()); return ''; }).trim();
  return { title: t, marks: marks.join(' ') };
}
for (const id of ids) {
  HOSTS = hostSet(id);
  const t =fs.readFileSync(path.join(src, id, '솔루션.md'), 'utf8').replace(/\r\n/g, '\n');
  const parts = t.split(/^(?=## )/m);
  const dir = path.join(out, id); fs.mkdirSync(dir, { recursive: true });
  const index = [];
  const pre = parts[0].replace(/^# .*\n/, '');
  fs.writeFileSync(path.join(dir, '00.md'), sanitize(pre));
  parts.slice(1).forEach((p, i) => {
    const nl = p.indexOf('\n'); const { title, marks } = cleanTitle(p.slice(0, nl)); let body = p.slice(nl + 1);
    const head = marks ? `채점 번호: ${marks}\n\n` : '';
    const n = String(i + 1).padStart(2, '0');
    const entry = { n, title, size: 0, children: [] };
    if (Buffer.byteLength(body) > BIG) {
      const sub = body.split(/^(?=### )/m);
      fs.writeFileSync(path.join(dir, `${n}.md`), sanitize(head + sub[0], title));
      sub.slice(1).forEach((s, j) => {
        const nl2 = s.indexOf('\n'); const ct = cleanTitle(s.slice(0, nl2));
        const fn = `${n}-${String(j + 1).padStart(2, '0')}.md`;
        fs.writeFileSync(path.join(dir, fn), sanitize((ct.marks ? `채점 번호: ${ct.marks}\n\n` : '') + s.slice(nl2 + 1).replace(/^#### /gm, '### '), ct.title));
        entry.children.push({ file: fn, title: ct.title, size: fs.statSync(path.join(dir, fn)).size });
      });
    } else fs.writeFileSync(path.join(dir, `${n}.md`), sanitize(head + body, title));
    entry.size = fs.statSync(path.join(dir, `${n}.md`)).size;
    index.push(entry);
  });
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index, null, 1));
  console.log(id, index.map((e) => `${e.n} ${e.title} (${e.size}${e.children.length ? ' +' + e.children.length + 'sub' : ''})`).join('\n  '));
}
