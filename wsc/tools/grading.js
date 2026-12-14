#!/usr/bin/env node
// 기출 채점 항목·채점 내용·채점 명령 추출 → data/grading.json
// 사용법: node tools/grading.js [--show 2024-1]
// - 배점 항목 표: 번호·그룹·제목·배점
// - 채점 상세: 항목별 원문 블록(장비, 명령, 기대 출력) — 적색 제외본(corpus .txt), PDF는 원본을 pdftotext -raw 로 다시 읽음(읽기 전용)
// - 채점 명령: 원본 채점 스크립트가 있으면 그것, 없으면 채점 상세에서 명령 줄을 골라냄
// - 2022(채점지 없음): 기출솔루션/2022-N 의 역설계 체크리스트 사용
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const SRC = require('./originals')(); // 기출 원본 폴더(tools/originals.js)
const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/catalog.json'), 'utf8'));

const PTS = /^\d{1,2}\.\d{1,2}$/;
const DETAIL_HDR = /채점\s*\n?\s*번호\s*\n?\s*채점 내용|배점번호\s*세\s*부\s*항\s*목/;
const CMD = new RegExp('^(sudo |ip |ping|traceroute|tracert|dig |host |nslookup|curl|wget|ssh |scp |openssl|systemctl|journalctl|cat |ls |grep|egrep|awk|sed |echo |nmap|nmcli|sysctl|ldap\\w+|slapcat|smbclient|samba-tool|wbinfo|kinit|klist|realm|id |getent|mount|df |lsblk|swanctl|ipsec |wg |openvpn|chronyc|timedatectl|date|rndc|named-check|postconf|postqueue|doveadm|mail |swaks|telnet|nc |ansible|docker|virsh|show |sh |debug |clear |Get-|Set-|Test-|Resolve-|Invoke-|Enter-|Start-|Stop-|gpupdate|gpresult|whoami|tnc |net |nltest|dcdiag|repadmin|certutil|ipconfig|route |netsh|for |if |mysql|psql|tail |head |wc |find |crontab|rsync|fail2ban|iptables|nft |ip6tables|tcpdump|snmpwalk|ntpq|hostname|uname|touch |rm |vtysh|enable$|conf |exit$|\\$|\\(|\'|"[\\d.]+")', 'i');

const pdfRaw = (rel) => execFileSync('pdftotext', ['-enc', 'UTF-8', '-raw', path.join(SRC, rel), '-'], { maxBuffer: 64 << 20 }).toString('utf8');
const corpus = (rel) => {
  const p = path.join(ROOT, 'corpus', rel + '.txt');
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
};

// ---------- 배점 항목 ----------
function itemsFromCells(text) {
  const head = text.split(/│\s*채점\s*\/?\s*번호|채점 방법|│ 순번 │ 채점 항목 │\s*│/)[0];
  const cells = head.split('│').map(s => s.replace(/\s+/g, ' ').trim());
  const items = []; let last = 0, group = '';
  for (let i = 0; i < cells.length - 2; i++) {
    const n = +cells[i];
    if (/^\d{1,2}$/.test(cells[i]) && n > last && n <= last + 10 && cells[i + 1] && !PTS.test(cells[i + 1]) && !/^\d+$/.test(cells[i + 1]) && PTS.test(cells[i + 2])) {
      items.push({ no: n, group, title: cells[i + 1], pts: +cells[i + 2] }); last = n; i += 2; continue;
    }
    if (cells[i] && !/^\d+(\.\d+)?$/.test(cells[i]) && cells[i].length < 30 && !/배점|번호|제목|내용|합\s*계|순번|채점/.test(cells[i])) group = cells[i];
  }
  return items;
}
function itemsFromPdf(text) {
  const sec = text.split(DETAIL_HDR)[0];
  const lines = sec.split(/합\s*계\s*\d|총점\s*\d/)[0].split('\n').map(s => s.trim()).filter(Boolean);
  const items = []; let last = 0, group = '';
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i];
    let hit = null;
    for (let n = last + 1; n <= last + 3 && !hit; n++) {
      const m = L.match(new RegExp(`(?:^|\\s)${n}\\s+(.+?)\\s+(\\d{1,2}\\.\\d{1,2})$`));
      if (m) { hit = { n, title: m[1], pts: +m[2], pre: L.slice(0, m.index).trim() }; break; }
      const m2 = L.match(new RegExp(`(?:^|\\s)${n}\\s+(.+)$`));
      if (m2 && lines[i + 1]) {
        if (new RegExp(`^${n}\\s`).test(lines[i + 1])) { group = m2[1]; break; } // 그룹 줄 뒤에 같은 번호 항목
        const m3 = lines[i + 1].match(/^(.*?)\s*(\d{1,2}\.\d{1,2})$/);
        if (m3 && !/^\d+\s/.test(lines[i + 1])) { hit = { n, title: `${m3[1]} ${m2[1]}`.trim(), pts: +m3[2], pre: L.slice(0, m2.index).trim() }; i++; }
      }
    }
    if (hit) { items.push({ no: hit.n, group: hit.pre && !/^\d+$/.test(hit.pre) ? hit.pre.replace(/^\d+\s*/, '') : group, title: hit.title, pts: hit.pts }); last = hit.n; group = hit.pre ? hit.pre.replace(/^\d+\s*/, '') || group : group; }
    else if (!/\d\.\d/.test(L) && !/^[\d\s.-]+$/.test(L) && L.length < 30 && !/번호|제목|배점|내용/.test(L)) group = L.replace(/^\d+\s*/, '');
  }
  return items;
}

// ---------- 채점 상세 블록 ----------
function splitBlocks(lines, isMark) {
  const blocks = {}; let cur = null, last = 0;
  for (const L of lines) {
    const n = isMark(L, last);
    if (n) { cur = n; last = n; blocks[cur] = []; continue; }
    if (cur) blocks[cur].push(L);
  }
  return blocks;
}
function detailFromPdf(text) {
  const parts = text.split(DETAIL_HDR);
  const body = (parts[1] || '').split('\n').filter(l => !/^-\s*\d+\s*-$/.test(l.trim()));
  // 주의 사항 문단 건너뛰기
  return splitBlocks(body, (L, last) => { const t = L.trim(); return /^\d{1,2}$/.test(t) && +t > last && +t <= last + 3 ? +t : 0; });
}
function detailFromCells(text) {
  const idx = text.search(/│\s*채점\s*\/?\s*번호|│ 순번 │ 채점 항목/);
  const body = idx >= 0 ? text.slice(idx) : text;
  // "│ N\n" 또는 "│ N │" 를 줄 경계로 바꿔서 블록화
  const norm = body.replace(/│\s*(\d{1,2})\s*(\n|│)/g, '\n@@$1@@\n').replace(/│/g, '\n');
  return splitBlocks(norm.split('\n'), (L, last) => { const m = L.match(/^@@(\d{1,2})@@$/); return m && +m[1] > last && +m[1] <= last + 10 ? +m[1] : 0; });
}
function scriptBlocks(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  return splitBlocks(lines, (L, last) => {
    const m = L.match(/^\s*(?:<배점번호\s*(\d+)>|#\s*(\d+)번|(\d+)[.)]\s*$)/);
    const n = m ? +(m[1] || m[2] || m[3]) : 0;
    return n && n > last ? n : 0;
  });
}
const clean = (arr) => arr.map(s => s.replace(/\s+$/, '')).join('\n').replace(/^\s*\n|\n\s*$/g, '').replace(/\n{3,}/g, '\n\n');
function guessHost(lines) {
  for (const L of lines.slice(0, 6)) {
    const t = L.trim().replace(/^\[\s*|\s*\]$/g, '');
    if (!t) continue;
    const m = t.match(/^([A-Za-z][\w.-]*)\s*(?:에서|및)/); if (m) return m[1];
    if (/[가-힣]/.test(t)) continue; // 비고 문장은 건너뜀
    if (/^[A-Za-z][\w.-]*(?:\s*(?:,|및|and|\/|\]\s*and\s*\[)\s*[A-Za-z][\w.-]*)*$/.test(t) && t.length <= 60 && !CMD.test(t)) return t.replace(/\]\s*and\s*\[/g, ', ');
    break;
  }
  return '';
}
// 채점스크립트 블록 → 명령. [ 장비 ] 줄: 첫 장비는 it.host가 맡고, 명령이 나온 뒤 바뀌는 장비는 '# 장비: X'로 남긴다
// (예전에는 모두 버려서 두 번째 장비 명령까지 첫 장비에서 실행됐음. '# 장비:'는 패키지·vmlab/grade.ps1이 읽는 형식)
function scriptCmds(lines) {
  const out = [];
  for (const raw of lines) {
    const s = raw.replace(/\s+$/, '');
    if (!s.trim() || /^={5,}/.test(s)) continue;
    const m = s.match(/^\s*\[\s*(.*?)\s*\]\s*$/);
    if (!m) { out.push(s); continue; }
    const dev = `# 장비: ${m[1].replace(/\s*\]\s*(?:and|,)\s*\[\s*/g, ', ')}`;
    if (!out.length) continue;
    if (out[out.length - 1].startsWith('# 장비:')) out[out.length - 1] = dev; else out.push(dev);
  }
  while (out.length && out[out.length - 1].startsWith('# 장비:')) out.pop();
  return out;
}
const cmdLines = (lines) => lines.map(s => s.trim()).filter(s => s && ((CMD.test(s) && !/^(“|")[^|]*$/.test(s)) || (/\|\s*\S/.test(s) && !/[가-힣]/.test(s))));

// ---------- 2022 역설계 ----------
function reverse2022(id) {
  const md = fs.readFileSync(path.join(ROOT, '기출솔루션', id, '솔루션.md'), 'utf8');
  const sec = md.split(/^## .*채점 체크리스트.*$/m)[1] || '';
  const items = [];
  for (const L of sec.split('\n')) {
    const c = L.split('|').map(s => s.trim());
    if (c.length >= 6 && /^\d+$/.test(c[1])) items.push({ no: +c[1], group: '', title: c[2], pts: +c[4] || 1, host: '', detail: `(역설계) ${c[3]}`, cmds: [] });
  }
  return items;
}

// ---------- main ----------
const out = {};
for (const t of cat.tasks.filter(x => x.generator !== false)) {
  let items = [], detail = {}, src = '';
  if (t.year === 2022) { items = reverse2022(t.id); src = 'reverse'; }
  else if (t.grading) {
    if (/\.pdf$/i.test(t.grading)) { const raw = pdfRaw(t.grading); items = itemsFromPdf(raw); detail = detailFromPdf(raw); src = 'pdf'; }
    else { const txt = corpus(t.grading) || ''; items = itemsFromCells(txt); detail = detailFromCells(txt); src = 'sheet'; }
  }
  const script = t.script && fs.existsSync(path.join(SRC, t.script)) ? scriptBlocks(fs.readFileSync(path.join(SRC, t.script), 'utf8')) : null;
  // 표에서 못 뽑은 번호가 상세/스크립트에 있으면 보충
  const known = new Set(items.map(i => i.no));
  // 표에서 빠진 번호 = 적색(제외) 항목 → 표 추출이 실패한 경우에만 보충
  if (items.length < 3) for (const n of Object.keys(script || detail).map(Number)) if (!known.has(n) && n < 60) items.push({ no: n, group: '', title: `채점 항목 ${n}`, pts: 1 });
  items.sort((a, b) => a.no - b.no);
  for (const it of items) {
    const d = detail[it.no] || [];
    if (it.detail == null) it.detail = clean(d);
    if (!it.host) it.host = guessHost(d) || (script && script[it.no] ? guessHost(script[it.no]) : '');
    if (!it.cmds || !it.cmds.length) it.cmds = script && script[it.no] ? scriptCmds(script[it.no]) : cmdLines(d);
  }
  const total = Math.round(items.reduce((s, i) => s + (i.pts || 0), 0) * 100) / 100;
  out[t.id] = { id: t.id, section: t.section, year: t.year, source: src, script: !!script, total, items };
}
fs.writeFileSync(path.join(ROOT, 'data/grading.json'), JSON.stringify(out, null, 1), 'utf8');
const show = process.argv.indexOf('--show');
if (show > 0) {
  const g = out[process.argv[show + 1]];
  for (const i of g.items) console.log(`${i.no}. [${i.group}] ${i.title} (${i.pts}) @${i.host} | detail ${i.detail.length}자 | cmds ${i.cmds.length}`);
} else {
  for (const g of Object.values(out)) console.log(`${g.id} ${g.source.padEnd(7)} 항목 ${String(g.items.length).padStart(2)} 합계 ${String(g.total).padStart(5)} 상세있음 ${g.items.filter(i => i.detail).length} 명령있음 ${g.items.filter(i => i.cmds.length).length} 호스트 ${g.items.filter(i => i.host).length}${g.script ? ' (스크립트)' : ''}`);
}
