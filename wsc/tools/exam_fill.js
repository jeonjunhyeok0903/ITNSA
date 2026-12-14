#!/usr/bin/env node
// 기출PDF 모음의 빈 자리 채우기 (2026-12-03 사용자 요청: 채점지·스크립트가 없는 기출은 양식에 맞춰 작성)
//  - 2022-1~4 : 채점지 없음 → data/grading_2022_reverse.js 로 data/exam_fill/<id>/채점기준표.md(편집용 원본) → 기출PDF의 채점기준표.pdf, 채점스크립트.txt
//  - 출력 폴더에는 과제지.pdf · 채점기준표.pdf · 채점스크립트.txt 세 개만 둔다(사용자 지시 2026-12-03). 역설계/작성 여부는 파일 안 머리말에 적는다.
//  - 2021-4, 2023-1~4, 2024-1~4 : 채점 스크립트 없음 → 원본 채점지 상세(data/grading.json detail)에서 장비·명령 줄을 골라
//    기출 채점스크립트 형식(<배점번호 N> / [ 장비 ] / 명령)으로 작성. data/grading_cmds_manual.js(채점지 그림을 보고 옮겨 적은 명령)가 있으면 그것을 먼저 쓰고,
//    명령이 그림뿐인 나머지 항목은 기출솔루션 검증 명령으로 보충. manual의 red 항목(원본 적색 = 나중에 추가된 항목)은 적색 제거 규칙에 따라 뺀다.
// 사용법(PowerShell — PDF 인쇄 때문): node tools/exam_fill.js [--no-pdf]
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(require('./originals')(), '2027 WSC', '기출PDF'); // 기록 폴더(tools/originals.js)
const G = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/grading.json'), 'utf8'));
for (const g of Object.values(G)) if (g.items) g.items = g.items.filter(i => !i.extra); // grading_fill.js의 추가 작성 항목(출제용)은 기출 채점지가 아님
const R = require(path.join(ROOT, 'data/grading_2022_reverse.js'));
const M = require(path.join(ROOT, 'data/grading_cmds_manual.js'));
const noPdf = process.argv.includes('--no-pdf');
const f2 = n => Number(n).toFixed(2);
const dirOf = id => { const [y, s] = id.split('-'); const d = path.join(OUT, y, `${s}과제`); fs.mkdirSync(d, { recursive: true }); return d; };

// ---------------- 2022 채점기준표 ----------------
function sheet2022(id, t) {
  const sec = id.split('-')[1];
  const items = t.groups.flatMap(g => g.items.map(it => ({ ...it, group: g.name }))).sort((a, b) => a.no - b.no);
  const runs = []; // 연속된 같은 영역 묶기
  for (const it of items) { const last = runs[runs.length - 1]; if (last && last.group === it.group) last.items.push(it); else runs.push({ group: it.group, items: [it] }); }
  let rows = '', gno = 0;
  for (const r of runs) {
    gno++;
    r.items.forEach((it, i) => {
      rows += '<tr>' + (i === 0 ? `<td rowspan="${r.items.length}">${gno}</td><td rowspan="${r.items.length}">${r.group}</td>` : '')
        + `<td>${it.no}</td><td class="l">${it.title}</td><td>${f2(it.pts)}</td></tr>`;
    });
  }
  const sum = items.reduce((a, b) => a + b.pts, 0);
  rows += `<tr><td colspan="4"><b>합계</b></td><td><b>${f2(sum)}</b></td></tr>`;
  let md = `# 2022년 전국기능경기대회 경기 과제 채점기준표

| 직 종 명 | IT네트워크시스템 | 과 제 명 | ${t.name} | 과제번호 | 제 ${sec} 과제 |
|---|---|---|---|---|---|
| 경기시간 | ${t.time} | 비 번 호 |  | 심사위원 확인 | (인) |

> 2022년 기출은 채점지가 배포되지 않아, 과제지 요구사항과 기출솔루션(${id}) 검증 절차로 **역설계**한 채점기준표입니다. 배점은 같은 섹션 다른 연도 관례에 맞춘 추정값입니다(합계 ${f2(sum)}점).

## 1. 배점 항목

<table class="score"><thead><tr><th>번호</th><th>제목</th><th>번호</th><th>내용</th><th>배점</th></tr></thead><tbody>${rows}</tbody></table>

<!-- pagebreak -->

## 2. 채점 상세

<!-- grade-detail -->

### 주의사항
별도 명시가 없는 경우 ${sec === '2' ? 'Administrator' : sec === '1' ? 'root' : '관리자'} 또는 기본 사용자 계정으로 로그인하여 채점을 수행합니다.
선수 요구 사항에 따라 캐시 값을 적절히 삭제 후 채점을 다시 진행할 수 있습니다.
채점 명령 수행 후 ICMP, DNS 등 일부 테스트에서 timeout이 발생할 수 있습니다. 이 경우 동일 명령을 다시 수행하여 재채점 할 수 있습니다.
출력 값의 순서는 다를 수 있으며 함께 출력되는 난수 값은 무시합니다.
굵게 표시된 출력 값이 모두 일치해야 정답으로 인정합니다(부분 점수 없음).
`;
  for (const it of items) {
    md += `\n### ${it.no}\n${it.title} (${f2(it.pts)})\n`;
    for (const c of it.checks) {
      if (c.h) md += `@${c.h}\n`;
      if (c.n) md += `${c.n}\n`;
      if (c.c && c.c.length) md += '```\n' + c.c.join('\n') + (c.e && c.e.length ? '\n' + c.e.join('\n') : '') + '\n```\n';
    }
  }
  return md;
}
function script2022(id, t) {
  const items = t.groups.flatMap(g => g.items).sort((a, b) => a.no - b.no);
  let s = `# ${id.replace('-', '년 제')}과제 채점 스크립트 (역설계 — 2022 기출은 채점지가 없어 기출솔루션 검증 절차로 작성)\n# 형식은 기출 채점스크립트와 같음: <배점번호 N> → [ 채점 장비 ] → 명령. "# →" 줄은 기대 결과\n`;
  for (const it of items) {
    s += `\n<배점번호 ${it.no}>  ${it.title} (${f2(it.pts)})\n`;
    for (const c of it.checks) {
      if (c.h) s += `\n[ ${c.h} ]\n\n`;
      if (c.n) s += `# ${c.n.replace(/[«»]/g, '')}\n`;
      for (const cmd of c.c || []) s += cmd + '\n';
      for (const e of c.e || []) s += `# → ${e.replace(/[«»]/g, '')}\n`;
    }
  }
  return s;
}

// ---------------- 채점지 상세 → 스크립트 ----------------
const CMD = /^(show|ping|tracert|traceroute|ip|ip6tables|sysctl|curl|wget|dig|host|nslookup|Get-|Test-|Resolve-|Invoke-|Enter-|certutil|manage-bde|ipconfig|systemctl|cat|ls|grep|egrep|openssl|docker|virsh|swanctl|ipsec|wg|iptables|nft|nc|ssh|scp|smbclient|mount|umount|df|lsblk|mdadm|lvs|vgs|pvs|lvdisplay|journalctl|timedatectl|chronyc|hostnamectl|id|getent|ldapsearch|mail|nmap|ss|netstat|awk|sed|find|tail|head|telnet|net |dir |type |repadmin|dcdiag|w32tm|gpresult|gpupdate|echo|su |sudo|who|last|crontab|exportfs|showmount|rndc|named-checkconf|named-checkzone|kea|dhclient|nmcli|resolvectl|apt|dpkg|postconf|doveconf|rsync|borg|tar|ls|stat|getfacl|realm|klist|kinit|wbinfo|samba-tool|smbstatus|testparm|mysql|psql|ldapwhoami|php|python3|update-alternatives|Add-|Set-|New-|Remove-|Start-|Stop-|Restart-|Install-|Import-|Export-|Copy-|Write-|Select-|Format-|Clear-|Enable-|Disable-|Connect-|Send-|Measure-|Sort-|Where-|ForEach-|Out-|\$\w+\s*=|cmd |runas|whoami|nbtstat|route |arp |pathping|tnc |shutdown|reload|copy |write|debug|undebug|clear |crypto |configure|conf t|telnet |more |verify |dir$|vtysh)/;
const PROMPT = /^([A-Za-z][\w\-.]*)(?:\([^)]*\))?[#>]\s*(.+)$/;           // SW6#show vlan
const PSP = /^PS [A-Z]:\\[^>]*>\s*(.+)$/;                               // PS C:\> cmd
const SHP = /^\w+@([\w\-.]+):[^#$]*[#$]\s*(.+)$/;                       // root@host:~# cmd
function scriptFromDetail(id, it, hosts) {
  const out = [];
  let curHost = null, lastWasCmd = false;
  const lines = (it.detail || '').replace(/\r/g, '').split('\n');
  for (let raw of lines) {
    const l = raw.trim();
    if (!l) { lastWasCmd = false; continue; }
    let m;
    if ((m = PSP.exec(l)) || (m = SHP.exec(l))) { const cmd = m[2] || m[1]; if (SHP.test(l)) setHost(m[1]); out.push(cmd); lastWasCmd = true; continue; }
    if ((m = PROMPT.exec(l)) && hosts.has(m[1].toUpperCase()) && /^[a-z]/i.test(m[2])) { setHost(m[1]); out.push(m[2]); lastWasCmd = true; continue; }
    const hostKey = l.replace(/\s*\(.*\)$/, '').replace(/[\[\]]/g, '').trim();
    if (hosts.has(hostKey.toUpperCase()) && hostKey.length < 30) { setHost(hostKey); lastWasCmd = false; continue; }
    if (lastWasCmd && /[,|`]$/.test(out[out.length - 1] || '')) { out[out.length - 1] += ' ' + l; continue; }
    if (CMD.test(l) && !/^(ip address|ip route \d|traceroute to |Pinging |PING )/i.test(l) && !/:$/.test(l) && !/^\S+\[\d+\]:/.test(l) && l.length < 220) { out.push(l); lastWasCmd = true; continue; }
    lastWasCmd = false;
  }
  return out;
  function setHost(h) { if (curHost !== h) { curHost = h; out.push(`\n[ ${h} ]\n`); } }
}
// 기출솔루션 검증 줄에서 [N] 명령 보충
function solutionChecks(id) {
  const p = path.join(ROOT, '기출솔루션', id, '솔루션.md');
  if (!fs.existsSync(p)) return {};
  const md = fs.readFileSync(p, 'utf8').split(/\r?\n/);
  const res = {};
  for (let i = 0; i < md.length; i++) {
    if (!/^\*\*검증/.test(md[i])) continue;
    const block = [md[i]];
    if (/^\*\*검증\*\*\s*$/.test(md[i])) for (let k = i + 1; k < md.length && /^\s*-\s/.test(md[k]); k++) block.push(md[k]);
    const head = (md[i].match(/^\*\*검증([^*]*)\*\*/) || [])[1] || '';
    const headTags = [...head.matchAll(/\[(\d+)\]/g)].map(x => +x[1]);
    let text = block.join('\n').replace(/^\*\*검증[^*]*\*\*:?/, '');
    // [N] 태그로 구간 나누기
    const parts = text.split(/(\[\d+\](?:\s*~\s*\[\d+\])?)/);
    let tags = headTags.length ? headTags : [];
    for (const part of parts) {
      const t = part.match(/^\[(\d+)\](?:\s*~\s*\[(\d+)\])?$/);
      if (t) { const a = +t[1], b = t[2] ? +t[2] : a; tags = []; for (let n = a; n <= b; n++) tags.push(n); continue; }
      if (!tags.length || !part.includes('`')) continue;
      for (const n of tags) (res[n] = res[n] || []).push(part.trim());
    }
  }
  return res;
}
function fromSolution(seg) {
  // "HOST `cmd` → 기대 · HOST2 `cmd2`" → [ HOST ] / cmd / # → 기대
  const out = [];
  for (const piece of seg.split(/\s+[·\/]\s+|\n/)) {
    const cmds = [...piece.matchAll(/`([^`]+)`/g)].map(x => x[1]);
    if (!cmds.length) continue;
    const hm = piece.match(/^\s*-?\s*([A-Z][\w\-.]*(?:\s*\/\s*[A-Z][\w\-.]*)?)\s+(?:에서\s+)?(?:→\s*)?`/);
    if (hm) out.push(`\n[ ${hm[1]} ]\n`);
    for (const c of cmds) if (!/^(\d|[A-Z]:\\|https?:)/.test(c) || /^https?:/.test(c) === false) out.push(c);
    const exp = piece.split('→').slice(1).join('→').replace(/`/g, '').trim();
    if (exp) out.push(`# → ${exp}`);
  }
  return out;
}
function scriptFromSheet(id) {
  const t = G[id];
  const hj = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/hosts.json'), 'utf8'));
  const hosts = new Set();
  const hl = hj[id] && (hj[id].hosts || hj[id]);
  if (Array.isArray(hl)) hl.forEach(h => h && h.name && hosts.add(String(h.name).toUpperCase()));
  for (const it of t.items) if (it.host) it.host.split(/[,\/\s]+/).forEach(h => h && hosts.add(h.toUpperCase()));
  // 채점지 상세에서 단독 줄로 쓰인 대문자 장비명도 장비로 본다
  for (const it of t.items) for (const l of (it.detail || '').split('\n')) { const s = l.trim(); if (/^[A-Z][A-Z0-9\-_.]{1,20}$/.test(s) && !/^(OK|ACTIVE|UP|DOWN|FULL|TRUE|FALSE|ICMP|HTTP|HTTPS|DNS|NAT|VPN|IP|PC)$/.test(s)) hosts.add(s); }
  const sol = solutionChecks(id);
  let s = `# ${id.replace('-', '년 제')}과제 채점 스크립트 (원본 채점지 채점 상세에서 명령을 옮겨 작성 — 기출에 스크립트 파일이 없음)\n# 형식은 기출 채점스크립트와 같음. 기대 출력·판정은 원본 채점기준표 PDF 참고. "(솔루션 검증)" 표시는 채점지 명령이 그림이라 기출솔루션 검증 명령으로 보충한 것\n`;
  let filled = 0, fallback = 0, empty = 0;
  const man = M[id] || {}, red = new Set(man.red || []);
  for (const it of t.items) {
    if (red.has(it.no)) continue; // 원본 적색 항목(나중에 추가된 항목) — 적색 제거
    s += `\n<배점번호 ${it.no}>  ${it.title} (${f2(it.pts)})\n`;
    if (man[it.no]) { // 채점지 그림을 보고 옮겨 적은 명령
      s += man[it.no].map(l => /^\[/.test(l) ? `\n${l}\n` : l).join('\n').replace(/^\n/, '').replace(/\n{3,}/g, '\n\n') + '\n';
      filled++; continue;
    }
    let body = scriptFromDetail(id, it, hosts);
    const hasCmd = body.some(x => !x.startsWith('\n['));
    if (!hasCmd) {
      const segs = sol[it.no] || [];
      const alt = segs.flatMap(fromSolution);
      if (alt.some(x => !x.startsWith('\n[') && !x.startsWith('#'))) { body = ['# (솔루션 검증)', ...alt]; fallback++; }
      else { body = ['# 채점지의 명령·출력이 그림 또는 화면 확인 항목 — 원본 채점기준표 PDF 참고' + (it.detail ? ': ' + it.detail.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 2).join(' / ').slice(0, 120) : '')]; empty++; }
    } else filled++;
    s += body.join('\n').replace(/\n{3,}/g, '\n\n') + '\n';
  }
  return { s, filled, fallback, empty };
}

// ---------------- 실행 ----------------
for (const [id, t] of Object.entries(R)) {
  const d = dirOf(id);
  const src = path.join(ROOT, 'data', 'exam_fill', id); fs.mkdirSync(src, { recursive: true });
  const md = path.join(src, '채점기준표.md');
  fs.writeFileSync(md, sheet2022(id, t));
  fs.writeFileSync(path.join(d, '채점스크립트.txt'), script2022(id, t));
  if (!noPdf) { execFileSync(process.execPath, [path.join(__dirname, 'render.js'), md, path.join(d, '채점기준표.pdf')], { stdio: 'pipe', env: { ...process.env, WSC_NO_RED: '1' } }); }
  console.log(id, '채점기준표.pdf(역설계) + 채점스크립트.txt', noPdf ? '(md만)' : '');
}
for (const id of ['2021-4', '2023-1', '2023-2', '2023-3', '2023-4', '2024-1', '2024-2', '2024-3', '2024-4']) {
  const r = scriptFromSheet(id);
  fs.writeFileSync(path.join(dirOf(id), '채점스크립트.txt'), r.s);
  console.log(id, `채점스크립트.txt(작성) — 채점지 명령 ${r.filled} · 솔루션 보충 ${r.fallback} · 그림/화면 ${r.empty}`);
}
