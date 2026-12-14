// data/grading.json(원본 자동 추출) 위에 손으로 정리한 채점 명령을 덮어쓴다. grading.json 자체는 건드리지 않는다.
//  - data/grading_cmds_manual.js : 채점지가 그림이라 추출 안 된 명령 + 적색(제외) 번호
//  - data/grading_2022_reverse.js : 채점지가 없는 2022의 역설계 명령·기대 결과
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');

// "[ 장비 ]" → "# 장비: 장비" (vmlab/grade.ps1이 읽는 형식. 그대로 두면 명령으로 실행된다)
const toScript = l => { const m = l.match(/^\[\s*(.+?)\s*\]$/); return m ? `# 장비: ${m[1]}` : l; };

// 워드/PDF에서 따라온 긴 대시·굽은 따옴표는 그대로 실행하면 실패한다
const plain = s => s.replace(/[–—](?=[A-Za-z])/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
// 채점지에서 명령과 함께 긁힌 설명·출력 예시 줄 → 주석(실행 안 함)
const NOT_CMD = [/^PING [\w.:]+ \(/, /^traceroute to /, /^\(\d+\)/, /^\* /, /^\(이하 ?생략\)/, /GUI 작업$/, / 입력$/, /^(Mail|SSH)( 서버)? 구성$/,
  /^IP (ID|주소|Phone)/, /^Ansible 디렉토리/, /[가-힣].*(니다|세요)\.?$/, / -> .*[가-힣]/];
function safeLine(line) {
  const s = line.trim();
  if (!s || s.startsWith('#')) return line;
  const t = plain(s);
  if (NOT_CMD.some(re => re.test(s))) return `# ${s}`;
  // 대상이 '*'뿐인 삭제는 실행 위치에 따라 다 지울 수 있어 자동 채점에서 뺀다
  if (/^rm\s+-[rf]+\s+\*$/.test(t)) return `# [주의] 삭제 명령 — 위치를 확인하고 직접 실행: ${t}`;
  return t;
}

function pack(it, lines) {
  // 옮겨 적은 명령 속 원본 암호(셸 이스케이프 형태)는 통일 암호로. *가 파일명으로 풀리지 않게 따옴표로 감싼다
  const cmds = lines.map(l => toScript(l.replace(/Skill39\\!\\@\\#/g, "'Skill39**'")));
  const first = (cmds[0] || '').match(/^# 장비: (.+)$/);
  if (first) { it.host = first[1]; cmds.shift(); }
  it.cmds = cmds;
}

function merge(grading) {
  const manual = require(path.join(ROOT, 'data/grading_cmds_manual.js'));
  const reverse = require(path.join(ROOT, 'data/grading_2022_reverse.js'));
  const out = JSON.parse(JSON.stringify(grading));

  for (const [id, m] of Object.entries(manual)) {
    if (!out[id]) continue;
    const red = new Set(m.red || []);
    out[id].items = out[id].items.filter(it => !red.has(it.no));
    for (const it of out[id].items) {
      if (!m[it.no]) continue;
      pack(it, m[it.no]);
      it.detail = it.cmds.join('\n');
    }
  }

  for (const [id, r] of Object.entries(reverse)) {
    if (!out[id]) continue;
    const byNo = new Map(r.groups.flatMap(g => g.items).map(x => [x.no, x]));
    for (const it of out[id].items) {
      const x = byNo.get(it.no);
      if (!x || it.cmds.length) continue;
      pack(it, x.checks.flatMap(c => [...(c.h ? [`[ ${c.h} ]`] : []), ...(c.c || []), ...(c.e || []).map(e => `# → ${e.replace(/[«»]/g, '')}`)]));
    }
  }
  // 그래도 명령이 없는 항목: 기출솔루션 '채점 확인' 장의 해당 번호 메모를 주석으로 붙인다(실행되지 않음, 실검증 전)
  for (const [id, g] of Object.entries(out)) {
    const empty = g.items.filter(it => !it.cmds.length);
    const file = path.join(ROOT, '기출솔루션', id, '솔루션.md');
    if (!empty.length || !fs.existsSync(file)) continue;
    const md = fs.readFileSync(file, 'utf8').replace(/\r/g, '');
    const at = md.search(/^## .*채점 확인/m);
    if (at < 0) continue;
    const lines = md.slice(at).split('\n').filter(l => !l.startsWith('|') && !l.startsWith('#'));
    for (const it of empty) {
      const memo = lines.filter(l => l.includes(`[${it.no}]`)).map(l => '# ' + l.replace(/^\s*[-*]\s*/, '').replace(/\*\*|`/g, ''));
      if (memo.length) it.cmds = ['# 수동 확인 (기출솔루션 검증 메모 — 원본 채점 명령 아님, 실검증 전)', ...memo];
    }
  }
  for (const [id, g] of Object.entries(out)) for (const it of g.items) {
    if (!it.cmds.length) {
      const memo = (it.detail || '').split('\n').map(l => l.trim()).filter(Boolean).slice(0, 8).map(l => `# ${l}`);
      it.cmds = [`# 수동 확인 — ${it.title}: ${memo.length ? '원본 채점지 설명' : `원본 채점지가 그림 (기출솔루션/${id} 참고)`}`, ...memo];
    }
    it.cmds = it.cmds.map(safeLine);
    if (it.detail) it.detail = plain(it.detail);
  }
  applyDeb13(out);
  return out;
}

// data/grading_deb13.js: 원본 명령이 옛 데비안(rsyslog 파일·isc-dhcp 리스)을 가정한 줄을 Debian 13.2 명령으로 바꾼다.
// 채점스크립트에는 바꾼 줄 위에 "# Debian 13 대체" 주석(원본 명령)을 남기고, 채점기준표(detail)의 같은 줄도 바꾼다. it.deb13 = 바꾼 목록(출처.md용)
function applyDeb13(out) {
  const { rules, verified } = require(path.join(ROOT, 'data/grading_deb13.js'));
  const status = (verified && verified.label) || '실검증 전';
  for (const [id, byNo] of Object.entries(rules)) {
    if (!out[id]) continue;
    for (const [no, list] of Object.entries(byNo)) {
      const it = out[id].items.find(x => String(x.no) === String(no));
      if (!it) throw new Error(`data/grading_deb13.js: ${id} ${no}번 채점 항목이 없음`);
      for (const r of list) {
        if (!it.cmds.includes(r.from)) throw new Error(`data/grading_deb13.js: ${id} ${no}번에 원본 명령이 없음 — ${r.from}`);
        const note = `# Debian 13 대체(${status}) — 원본: ${r.from}`;
        it.cmds = it.cmds.flatMap(c => c === r.from ? [note, ...r.to] : [c]);
        if (it.detail) it.detail = it.detail.split('\n').flatMap(l => l.trim() === r.from ? (r.to.length ? r.to : []) : [l]).join('\n');
      }
      it.deb13 = list;
      it.deb13Status = status;
    }
  }
}

module.exports = merge;
