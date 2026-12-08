// data/restructure/<id>.tsv 자동 분류 → <id>.cls.tsv (줄 \t 분류 \t 종류 \t 장 \t 원문)
// 분류: D 그대로 둠 · K 본문에 "- 작업 설명"으로 유지(// → -) · I issue 페이지로 · C 채점 확인 페이지로
// 사람이 검토해 data/restructure/overrides.txt 로 고친 뒤 notes_apply.js 로 적용
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..', 'data', 'restructure');
const ids = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(dir).filter((f) => /^\d{4}-\d\.tsv$/.test(f)).map((f) => f.slice(0, 6));
const ACT = /(넣는다|둔다|만든다|추가한다|설치한다|실행한다|재시작한다|복사한다|바꾼다|연다|지운다|켠다|끈다|등록한다|적용한다|옮긴다|받아 둔다)\.?$/;
for (const id of ids) {
  const out = fs.readFileSync(path.join(dir, id + '.tsv'), 'utf8').trim().split('\n').filter(Boolean).map((r) => {
    const [n, sec, kind, ...t] = r.split('\t'); const s = t.join('\t'); const b = s.replace(/^\s*\/\/\s*/, '');
    let c = 'I';
    if (kind === 'HDR') c = /^- (기준|계정|암호)/.test(s) ? 'D' : 'I';
    else if (kind === 'SEC' || kind === 'H3') c = 'I';
    else if (kind[0] === 'P') c = kind.endsWith('F') || /:$/.test(s.trim()) ? 'D' : /채점 ?\d|기대 출력|나와야/.test(b) ? 'C' : 'D';
    else if (kind.startsWith('//') && kind.endsWith('F')) c = 'K';
    else if (/채점|기대|나와야|확인:|검증/.test(b) && !/⚠️/.test(b)) c = 'C';
    else if (/^(모든 |먼저|이후|다음|재부팅)/.test(b) || ACT.test(b)) c = 'K';
    return [n, c, kind, sec, s].join('\t');
  });
  fs.writeFileSync(path.join(dir, id + '.cls.tsv'), out.join('\n') + '\n');
  const cnt = {}; out.forEach((r) => { const c = r.split('\t')[1]; cnt[c] = (cnt[c] || 0) + 1; });
  console.log(id, JSON.stringify(cnt));
}
