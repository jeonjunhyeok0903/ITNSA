// 노션에 이미 올라간 솔루션 페이지를 --style 모양으로 "부분 수정"하기 위한 update_content 목록 생성
// node tools/notion_style_ops.js <plain 폴더> <style 폴더> <id...>  →  <style 폴더>/<id>/ops.json
//   plain = notion_split.js 결과(옵션 없이), style = notion_split.js --style 결과
// 각 파일(00.md = 과제 페이지, NN.md = 섹션 페이지)마다 [{old_str,new_str,replace_all_matches?}] 목록.
// 노션 저장형: `x` → <code>x</code>, [ ] 는 \[ \] 로 보인다. 도메인(점 포함 이름)은 자동 링크될 수 있어 두 형태를 모두 넣는다.
const fs = require('fs'), path = require('path');
const [plainDir, styleDir, ...ids] = process.argv.slice(2);
const SAFE = /^[A-Za-z0-9가-힣 :._\-·,/()]+$/;

function headOps(pl, st, next) {
  // pl: "## 5-1. PUBROOT — …", st: 색칠된 줄. 호스트 묶음까지만 바꾼다.
  const m = st.match(/^(#{2,3} (?:\d+(?:-\d+)*\.\s+)?)((?:<span color="red">[^<]+<\/span>(?:\s*(?:·|\/|,)\s*)?)+)/);
  if (!m) return null;
  const plainRun = m[2].replace(/<span color="red">([^<]+)<\/span>/g, '$1');
  const prefix = m[1] + plainRun;
  if (!pl.startsWith(prefix)) return null;
  const rest = pl.slice(prefix.length);
  const tail = rest === '' ? '\n' : (rest[0] === ' ' || rest[0] === '(' ? rest[0] : '');
  const names = plainRun.match(/[A-Za-z0-9][A-Za-z0-9._-]*/g);
  const variants = [[prefix, m[1] + m[2]]];
  if (names.some((x) => x.includes('.'))) {
    const linked = plainRun.replace(/[A-Za-z0-9][A-Za-z0-9._-]*/g, (x) => (x.includes('.') ? `[${x}](http://${x})` : x));
    variants.push([m[1] + linked, m[1] + m[2]]);
  }
  return variants.map(([o, n]) => ({ old_str: '\n' + o + tail, new_str: '\n' + n + (tail === '\n' ? (next ? '\n\n' + next + '\n' : '\n') : tail) }));
}
function codeLine(l) { // "`/etc/x` 설명" → "<code>/etc/x</code>" (앞부분만)
  const m = l.match(/^`([^`]+)`/); if (!m || /[<>&*]/.test(m[1])) return null;
  return `<code>${m[1]}</code>`;
}
function firstOp(plainLines, styledFirst) {
  // 페이지 맨 앞에 "---" 넣기: 첫 줄의 앞 몇 글자(노션 저장형과 같은 안전한 글자만)를 바꾼다
  const l = plainLines[0] || '';
  let pre = '';
  const lm = l.match(/^(- |\d+\. )?(.*)$/);
  const lead = lm[1] || '', text = lm[2];
  for (const ch of text) { if (!SAFE.test(ch)) break; pre += ch; if (pre.length >= 12) break; }
  pre = pre.trimEnd();
  if (pre.length < 2) return null;
  return { old_str: lead + pre, new_str: '---\n\n' + lead + pre, _first: true };
}
for (const id of ids) {
  const files = fs.readdirSync(path.join(plainDir, id)).filter((f) => f.endsWith('.md')).sort();
  const out = {}; let bad = []; const startNeeded = [];
  for (const f of files) {
    const P = fs.readFileSync(path.join(plainDir, id, f), 'utf8').replace(/\n$/, '').split('\n');
    let S = fs.readFileSync(path.join(styleDir, id, f), 'utf8').replace(/\n$/, '').split('\n');
    if (S[0] === '---') S = S.slice(2);
    const ops = []; let i = 0, j = 0;
    while (i < P.length && j < S.length) {
      if (P[i] === S[j]) { i++; j++; continue; }
      if (/^#{2,3} /.test(P[i])) {
        // 3과제: 제목 뒤에 "", "- X 설정", "" 가 끼어들었는지
        let next = null;
        if (S[j + 1] === '' && /^- .+ 설정$/.test(S[j + 2] || '') && S[j + 3] === '') next = S[j + 2];
        const hs = headOps(P[i], S[j], next);
        if (!hs) { bad.push(`${f}: ${P[i]}`); i++; j++; continue; }
        if (i === 0) hs.forEach((h) => { h.old_str = h.old_str.slice(1); h.new_str = '---\n\n' + h.new_str.slice(1); });
        ops.push(...hs);
        i++; j += next ? 4 : 1; continue;
      }
      if (S[j] === '- ' + P[i]) {
        const c = codeLine(P[i]);
        if (c) ops.push({ old_str: (i === 0 ? '' : '\n') + c, new_str: (i === 0 ? '---\n\n' : '\n') + '- ' + c });
        else bad.push(`${f}: ${P[i]}`);
        i++; j++; continue;
      }
      bad.push(`${f}: 맞춤 실패 ${P[i]} || ${S[j]}`); i++; j++;
    }
    const firstChanged = ops.some((o) => o.new_str.startsWith('---'));
    if (!firstChanged) { const fo = firstOp(P); if (fo) ops.unshift(fo); else startNeeded.push(f); }
    // 같은 old_str 합치기(여러 번 나오면 replace_all), 긴 것부터
    const map = new Map();
    for (const o of ops) { const k = o.old_str; if (map.has(k)) map.get(k).replace_all_matches = true; else map.set(k, { old_str: o.old_str, new_str: o.new_str, _first: o._first }); }
    // 페이지에 같은 문자열이 여러 번 있으면(노션 저장형 → md 형태로 되돌려 세어 봄) replace_all
    const plainText = '\n' + P.join('\n') + '\n';
    for (const o of map.values()) {
      if (o._first) continue;
      const probe = o.old_str.replace(/<code>([^<]*)<\/code>/g, '`$1`').replace(/\[([^\]]+)\]\(http:\/\/[^)]+\)/g, '$1');
      if (plainText.split(probe).length > 2) o.replace_all_matches = true;
    }
    const list = [...map.values()].sort((a, b) => (a._first ? -1 : b._first ? 1 : b.old_str.length - a.old_str.length));
    // 첫 줄 구분선 op 의 old_str 이 페이지에 여러 번 나오면 위험 → 표시
    const fi = list.findIndex((o) => o._first);
    if (fi >= 0) {
      const probe = list[fi].old_str.replace(/<code>([^<]*)<\/code>/g, '`$1`');
      if (P.join('\n').split(probe).length > 2) { list.splice(fi, 1); startNeeded.push(f); }
    }
    list.forEach((o) => delete o._first);
    out[f] = list;
  }
  out._start = startNeeded;
  fs.writeFileSync(path.join(styleDir, id, 'ops.json'), JSON.stringify(out));
  const n = Object.values(out).reduce((a, l) => a + l.length, 0);
  console.log(id, '페이지', files.length, 'op', n, '맨앞삽입', startNeeded.length, '바이트', Buffer.byteLength(JSON.stringify(out)), bad.length ? '\n  ! ' + bad.join('\n  ! ') : '');
}
