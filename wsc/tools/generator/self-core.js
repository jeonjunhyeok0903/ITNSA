// 자가 채점 파일 만들기 — 채점스크립트.txt를 장비에서 바로 돌리는 파일로 바꾼다(1과제 bash, 2과제 PowerShell).
//   build(scriptTxt, section, title) → { name, text, items }  : 파일 하나를 장비마다 복사해 돌리면 자기 장비 것만 채점한다(장비 이름으로 고름)
//   parse(text) → [{ no, step, dev, ok }]                     : 돌린 결과(또는 "3 O" 같은 줄)를 붙여 넣은 글에서 번호별 O/X를 읽는다. "3-2 ADM O" = 3번의 2단계
//   merge(items, rows) → { 번호: true | false | null }         : 장비가 여러 대이거나 단계가 있는 번호는 모두 O일 때 O, 아직 안 돌린 것이 있으면 null
//   left(items, rows) → ['3-2 ADM', '7 (직접)']                 : null인 번호에서 아직 안 돌린 것
// 판정은 풀이 랩(kvm.js·grade.ps1)과 같다: "# 기대:" 정규식이 그 장비 출력에 적힌 횟수만큼 나오면 O. 기대 줄이 없는 부분은 사람이 본다.
// 단계로 돌리는 번호: 장비를 오가며 봐야 하거나(A에서 끄고 → B에서 확인), 랩 도구가 하던 일("# 자동:" 줄 — 로그온·끄기·망 옮기기)이 든 번호는
//   12-1, 12-2 …로 나눠 사람이 순서대로 돌린다(bash check.sh 12-1). 로그온하고 끄는 것만 사람이 하고 판정은 파일이 한다. 랩이 쓰는 도우미(self-help.js)도 같이 넣는다
// 리눅스 글자 콘솔(tty1…)은 한글을 못 그리고 한글 이름도 칠 수 없다(2026-12-26 VM에서 봄) → 파일 이름은 영어, 콘솔에서는 화면 글도 영어
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(require('./cmd-help.js'), require('./self-help.js')); else root.WSCSelf = make(root.WSCCmdHelp, root.WSCSelfHelp); })(typeof self !== 'undefined' ? self : this, function (CH, HELP) {
  'use strict';
  // 다른 장비의 상태를 바꾸는 명령(배포·삭제, 메일 보내기, 파일 올리기, 서비스 다시 켜기 …)
  const CHANGE = /\bansible-playbook\b|\bsystemctl\s+(?:stop|start|restart|reload)\b|\bnsupdate\b|\b(?:m?put|mkdir|rmdir|ifup|ifdown|reboot|poweroff)\s|\brm\s+-|\btouch\s+\/|\bdate\s*>\s*\/(?!dev|tmp)|Subject:|\b(?:swaks|sendmail)\b|\b(?:Stop|Restart|Move|Rename|Remove|Send)-(?!CimSession|PSSession|Item\b.*\$env:TEMP)[A-Z]\w+/;
  const LIVE = /\bGet-NetNatSession\b|\bconntrack\s+-L\b|--since -[1-9]min\b/; // 앞 장비가 방금 만든 연결이나 방금 남긴 기록을 보는 명령(곧 사라지거나 보는 시간을 벗어난다)
  const ONCE = /\bSet-ADAccountPassword\b[^|;]*-OldPassword\b/; // 암호를 실제로 바꿔서 두 번째부터는 옛 암호가 안 맞는 명령
  const SETTLE = /\bnmcli\s+(?:con|connection)\s+(?:up|down)\b/; // VPN을 끄고 곧바로 다음 번호를 보면 DNS 설정이 아직 VPN 것이다(약 1초, 2026-12-26 VM에서 봄)
  const NIX = /(?:^|[\s'"=])\/(?:etc|opt|var|root|home|usr|srv|tmp)\//; // 2과제에 낀 리눅스 장비(2025-2 Ansible-SRV)는 check.ps1을 못 돌린다 → 명령에 리눅스 경로가 있는 장비는 check.sh를 따로 만든다
  const judge = p => p.cmds.length > 0 && p.expect.length + (p.deny || []).length > 0;
  // 사람은 장비를 옮겨 다니므로 랩보다 느리다 → tcpdump·채팅 응답·CPU 부하는 15분까지 켜 두고, tcpdump는 볼 때 멈춰서 기록을 마저 쓰게 한다. "방금 1분"의 기록은 10분으로
  function slack(steps) {
    const file = {};
    for (const s of steps) for (const g of s.groups) g.cmds = g.cmds.map(c => {
      if (/\btcpdump\b/.test(c)) { const m = /\btcpdump\b.*?\s>\s*(\/tmp\/[\w.-]+)/.exec(c); if (m) file[s.dev + m[1]] = 1; return c.replace(/\btimeout \d+ tcpdump\b/, 'timeout 900 tcpdump'); }
      const m = /^\s*(?:sleep \d+;\s*)?cat (\/tmp\/[\w.-]+)/.exec(c);
      return (m && file[s.dev + m[1]] ? c.replace(/^\s*(?:sleep \d+;\s*)?/, 'pkill -INT -x tcpdump; sleep 2; ') : c).replace(/--since -[1-9]min\b/g, '--since -10min').replace(/\b(answer|timeout) (?:150|300)(?= > | sh -c )/g, '$1 900');
    });
    return steps;
  }
  const RANGE = /\{난수 (\d+)-(\d+)\}/g, whoKo = w => w.replace(RANGE, '$1') + (/\{난수/.test(w) ? w.replace(/^.*\{난수 (\d+)-(\d+)\}.*$/, '($1~$2 아무나)') : ''), whoEn = w => w.replace(RANGE, '$1') + (/\{난수/.test(w) ? w.replace(/^.*\{난수 (\d+)-(\d+)\}.*$/, ' (any of $1-$2)') : '');
  // "# 자동:" 줄(문법은 grade.ps1 머리글) → { steps, end: 끝나고 할 일, left: 채점할 때 주의 }. 파일이 못 하는 것이 있으면 null
  // PowerShell이 막힌 사용자(2025-2의 hr1)는 이 파일을 못 돌린다 → 관리자가 예약 작업을 걸어 두고, 그 사용자가 로그온하면 저절로 돌고, 관리자가 결과를 읽는다
  //   막는 정책은 탐색기로 여는 것만 막으므로 예약 작업은 돈다(랩 도구 auto.ps1도 같은 방법). 결과 파일이 있으면 다시 돌지 않는다 — 결과를 안 읽고 넘어가도 로그온할 때마다 창이 뜨지 않게
  function viaTask(lines, no) {
    const on = lines.map(l => /^로그온\s+(\S+)\s+(\S+\\\S+)$/.exec(l)).filter(Boolean), get = re => lines.filter(l => re.test(l)).map(l => l.replace(re, '')), cmds = get(/^\$\s+/);
    if (on.length !== 1 || lines.some(l => !/^(로그온|시간|남음|\$|~|!~)\s/.test(l)) || cmds.some(c => c.includes("'"))) return null;
    const [, dev, who] = on[0], D = 'C:\\ProgramData\\wsc-self', T = 'wsc-self-' + no, g = x => ({ cmds: [], expect: [], deny: [], tmo: 120, retry: 0, man: [], ...x });
    const tools = [...new Set(cmds.join(' ').match(/wsc-(?:web|vpn|ui|pxe)\.ps1/g) || [])], own = c => c.replace(/C:\\(?:ProgramData|Windows\\Temp)\\(wsc-(?:web|vpn|ui|pxe)\.ps1)/g, D + '\\$1');
    return { left: get(/^남음\s+/), end: [], steps: [
      { dev, how: 'run', who: '', pre: [], groups: [g({ cmds: [`New-Item -ItemType Directory -Force ${D} | Out-Null; Remove-Item ${D}\\${no}.txt -Force -ErrorAction Ignore`, ...tools.map(h => `Copy-Item "$env:TEMP\\wsc-self\\${h}" ${D} -Force`),
        `Set-Content -Encoding UTF8 ${D}\\${no}.ps1 'if (Test-Path ${D}\\${no}.txt) { exit }; ${cmds.map(c => '(' + own(c) + ') *>&1 | Out-File ' + D + '\\' + no + '.txt -Append -Encoding UTF8 -Width 200').join('; ')}'`,
        `$t = New-ScheduledTaskTrigger -AtLogOn -User '${who}'; $t.Delay = 'PT40S'; Register-ScheduledTask ${T} -Force -Trigger $t -Principal (New-ScheduledTaskPrincipal -UserId '${who}' -LogonType Interactive) -Action (New-ScheduledTaskAction powershell.exe '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ${D}\\${no}.ps1') -Settings (New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries) | Out-Null; 'READY'`] })] },
      { dev, how: 'run', who: '', pre: [[`${dev}에 ${who}로 로그온해 3분 두기(창이 저절로 열렸다 닫힘) → 관리자로 다시 로그온`, `sign in to ${dev} as ${who}, leave it for 3 minutes (windows open and close by themselves), then sign in as administrator again`]],
        groups: [g({ cmds: [`Get-Content ${D}\\${no}.txt -Encoding UTF8`], expect: get(/^~\s+/), deny: get(/^!~\s+/), after: [`Unregister-ScheduledTask ${T} -Confirm:$false`, `Remove-Item ${D} -Recurse -Force`] })] }] };
  }
  // 한 장비에서 두 번에 나눠 보는 번호는 제목 뒤에 (1/2)를 붙인다 — 같은 줄이 두 번 찍힌 것처럼 보이지 않게
  const part = (it, k) => { const l = it.parts.filter(p => p.dev === it.parts[k].dev && judge(p)); return it.title + (l.length > 1 && l.includes(it.parts[k]) ? ` (${l.indexOf(it.parts[k]) + 1}/${l.length})` : ''); };
  // 이 과제에 PowerShell을 막는 정책이 있는지(그 정책을 보는 번호가 있으면) — 있으면 로그온해서 돌리는 방법을 덧붙인다
  const noPs = items => items.some(it => (it.steps || []).some(s => s.groups.some(x => x.cmds.some(c => /wsc-ui\.ps1 .*-Run \S*powershell\.exe/.test(c)))));
  function autoSteps(lines, no) {
    if (lines.some(l => /wsc-ui\.ps1 .*-Run \S*powershell\.exe/.test(l))) return viaTask(lines, no);
    const steps = [], left = [], off = [], net = []; let pre = [], cur = null, post = false, end = [];
    const undo = () => { const u = [...off.map(d => [d + ' 다시 켜기', 'power on ' + d]), ...net.map(d => [d + '의 네트워크 되돌리기', 'move ' + d + ' back to its own network'])]; off.length = net.length = 0; return u; };
    for (const l of lines) {
      let m;
      if ((m = /^(장비|로그온|사용자|끄기|켜기|망)\s+(\S+)(?:\s+(\S.*))?$/.exec(l))) {
        const [, op, dev, arg] = m; cur = null;
        if (/^(로그온|사용자|망)$/.test(op) && !arg) return null;
        if (op === '끄기') { pre.push([dev + ' 끄기', 'power off ' + dev]); off.push(dev); }
        else if (op === '켜기') { pre.push([dev + ' 켜기', 'power on ' + dev]); off.splice(off.indexOf(dev), 1); }
        else if (op === '망') { pre.push([dev + '의 네트워크를 ' + arg + ' 쪽으로 옮기기', 'move ' + dev + ' to the ' + arg + ' network']); if (!net.includes(dev)) net.push(dev); }
        else { steps.push({ dev, how: { 장비: 'run', 로그온: 'logon', 사용자: 'as' }[op], who: op === '장비' ? '' : arg, pre, post, groups: [cur = { cmds: [], expect: [], deny: [], tmo: 0, retry: 0, man: [] }] }); pre = []; }
      } else if (l === '뒤') { post = true; cur = null; pre.push(...undo()); }
      else if ((m = /^남음\s+(.+)$/.exec(l))) left.push(m[1]);
      else if (!cur) return null;
      else if ((m = /^\$\s+(.+)$/.exec(l))) {
        if (/\bshutdown\s+\/l\b/.test(m[1])) pre.push([steps[steps.length - 1].dev + '에서 로그오프', 'sign out on ' + steps[steps.length - 1].dev]); // 로그오프는 사람이 한다
        else cur.cmds.push(m[1].replace(/\{암호\}/g, 'Skill39**'));
      } else if ((m = /^!~\s+(.+)$/.exec(l))) cur.deny.push(m[1]);
      else if ((m = /^~\s+(.+)$/.exec(l))) cur.expect.push(m[1]);
      else if ((m = /^시간\s+(\d+)/.exec(l))) cur.tmo = +m[1];
      else if ((m = /^다시\s+(\d+)/.exec(l))) cur.retry = +m[1];
      else return null;
    }
    end = pre.concat(undo());
    // BitLocker를 멈추고 다시 켜는 것은 랩이 VM을 다시 켜려고 하는 일 → 사람이 로그온할 때는 필요 없다
    const S = []; let keep = [];
    for (const s of steps) if (s.groups.every(g => g.cmds.every(c => /^(Suspend|Resume)-BitLocker\b/.test(c)))) keep.push(...s.pre); else { s.pre = keep.concat(s.pre); keep = []; S.push(s); }
    end = keep.concat(end); const b = S[S.length - 1], a = S[S.length - 2];
    if (!S.some(s => !s.post && s.groups.some(judge))) return null;
    for (const s of S) for (const g of s.groups) { g.tmo = (g.tmo || 60) * Math.max(1, g.cmds.length); }
    if (b.post && a && !a.post && a.how === 'run' && b.how === 'run' && a.dev === b.dev && !b.pre.length && !b.groups[0].expect.length) { a.groups[a.groups.length - 1].after = b.groups[0].cmds; S.pop(); } // 치우기만 하는 것은 앞 단계 끝에 같이
    return { steps: S, end, left };
  }
  function read(txt) {
    const items = []; let it = null, pt = null;
    for (const l of String(txt || '').replace(/\r/g, '').split('\n')) {
      let m;
      if ((m = /^#\s*(\d+)번\s*(.*)$/.exec(l))) { items.push(it = { no: +m[1], title: m[2].trim(), pts: 0, parts: [] }); pt = null; continue; }
      if (!it) continue;
      if ((m = /^#\s*배점\s*:\s*([\d.]+)/.exec(l))) { it.pts = +m[1]; continue; }
      if ((m = /^#\s*장비\s*:\s*(.+)$/.exec(l) || /^##\s+([A-Za-z][\w.-]*)\s*$/.exec(l))) { it.parts.push(pt = { dev: m[1].split(/[,/ ]+/)[0].trim(), cmds: [], expect: [], man: [], tmo: 0 }); continue; }
      if ((m = /^#\s*자동\s*:\s*(.+)$/.exec(l))) { (it.auto = it.auto || []).push(m[1].trim()); continue; } // 장비 줄보다 먼저 적힐 때도 있다
      if (!pt) continue;
      if ((m = /^#\s*기대\s*:\s*(.+)$/.exec(l))) pt.expect.push(m[1].trim());
      else if ((m = /^#\s*시간\s*:\s*(\d+)/.exec(l))) pt.tmo = +m[1];
      else if ((m = /^#\s*(직접 입력|확인 방법)\s*:\s*(.+)$/.exec(l))) { pt.man.push(m[2].trim()); if (m[1] === '직접 입력') pt.hand = true; }
      else if (!/^\s*#/.test(l) && l.trim()) pt.cmds.push(l);
    }
    for (const x of items) {
      x.steps = [];
      const line = () => x.parts.map(p => p.dev).filter((d, i, a) => d !== a[i - 1]);
      let seq = line(); const byHand = how => { x.parts = [...new Set(seq)].map(dev => ({ dev, cmds: [], expect: [], man: [how || x.parts.filter(p => p.dev === dev).flatMap(p => p.man).join(' / ') || '채점기준표를 보고 직접 확인'], tmo: 0 })); };
      const auto = x.auto && autoSteps(x.auto, x.no);
      if (x.auto && !auto) { byHand(); continue; } // 파일이 못 하는 자동 줄("직접" 줄, 리눅스 로그온 …)
      if (auto) x.parts = x.parts.filter(p => p.cmds.length && (p.expect.length || !p.cmds.every(c => /\|\s*Get-Random\s*$/.test(c)))); // 사람이 화면에서 하던 부분은 자동 줄이 대신한다(grade.ps1과 같음). 사람이 쓸 사용자를 뽑아 주기만 하던 줄도 필요 없다
      else for (const p of x.parts) if (p.hand) { p.cmds = []; p.expect = []; } // "# 직접 입력:"의 기대 값은 사람이 친 결과에서 나온다
      // 장비를 오가며 순서대로 봐야 하는 번호(A에서 켜고 → B에서 접속 → A에서 기록 확인)와, 앞 장비에서 실행한 직후에 다른 장비를 봐야 하는 번호
      // (웹 서버 지우기 → 지워졌는지 보기 → 다음 번호가 다시 설치)는 장비마다 한 번에 돌리면 틀린다(2026-12-26 VM에서 봄) → 단계로 나눈다
      if (auto) seq = line();
      const order = new Set(seq).size < seq.length || x.parts.some((p, k) => p.cmds.some(c => CHANGE.test(c)) && x.parts.slice(k + 1).some(q => q.dev !== p.dev)) || x.parts.some((p, k) => k && p.dev !== x.parts[0].dev && p.cmds.some(c => LIVE.test(c)));
      if (order && !auto && x.parts.some(p => !p.cmds.length)) { byHand('순서가 중요한 번호 — 채점기준표 순서대로(' + seq.join(' → ') + ')'); continue; } // 사람이 할 일이 사이에 낀 번호
      const once = p => p.expect.length && p.cmds.some(c => ONCE.test(c)), step = p => ({ dev: p.dev, how: 'run', who: '', pre: [], groups: [{ cmds: p.cmds, expect: p.expect, deny: [], tmo: p.tmo, retry: 0, man: p.man }] });
      if (order) { x.steps = slack(x.parts.map(step)); x.parts = []; }
      else { x.steps = x.parts.filter(once).map(step); x.parts = x.parts.filter(p => !once(p)); }
      if (auto) {
        const s = auto.steps[0]; auto.steps.forEach(q => q.groups.forEach(r => { r.man = r.man.concat(auto.left); }));
        if (!order && auto.steps.every(q => q.dev === s.dev && q.how === 'run' && !q.pre.length && !q.post) && !auto.end.length) x.parts.push(...auto.steps.flatMap(q => q.groups).map(q => ({ dev: s.dev, ...q }))); // 한 장비에서 관리자로 명령만 치면 되는 것은 한 번에 돌릴 때 같이 본다
        else { x.steps.push(...auto.steps); x.end = auto.end; }
      }
      // 이어지는 단계가 같은 장비·같은 사용자이고 그 사이에 할 일이 없으면 하나로
      x.steps = x.steps.reduce((a, s) => { const p = a[a.length - 1]; if (p && p.dev === s.dev && p.how === s.how && p.who === s.who && !s.pre.length && !p.post === !s.post) p.groups.push(...s.groups); else a.push(s); return a; }, []);
      x.steps.forEach((s, i) => { s.id = x.no + '-' + (i + 1); s.judged = !s.post && s.groups.some(judge); });
    }
    return items;
  }
  const before = (it, k) => [...new Set(it.parts.slice(0, k).map(p => p.dev))].filter(d => d !== it.parts[k].dev).join(', ');
  const judged = it => it.parts.filter(judge);
  const devsOf = it => [...new Set(judged(it).map(p => p.dev))];

  // 단계 하나를 어디서 어떻게 돌리는지: "STG1 끄기 → STG2에서 check.ps1 15-1"
  const where = (s, run) => s.pre.map(p => p[0]).concat(s.dev + (s.how === 'logon' ? '에 ' + whoKo(s.who) + '로 로그온해서 ' : s.who ? '에서 ' + whoKo(s.who) + '로(runas) ' : '에서 ') + (s.run || run) + ' ' + s.id + (s.post ? ' (정리)' : '')).join(' → ');
  const whereEn = (s, run) => s.pre.map(p => p[1]).concat('on ' + s.dev + (s.who ? (s.how === 'logon' ? ', signed in as ' : ', runas ') + whoEn(s.who) : '') + ': ' + (s.run || run) + ' ' + s.id + (s.post ? ' (clean up)' : '')).join(' > ');
  const planOf = (it, run, en) => it.steps.map(s => (en ? whereEn : where)(s, run)).concat((it.end || []).map(p => p[en ? 1 : 0])).join(en ? ' > ' : ' → ');
  const nextOf = (it, i, run, en) => { const n = it.steps[i + 1]; return n ? (en ? 'next: ' + whereEn(n, run) : '다음: ' + where(n, run)) : (it.end || []).length ? (en ? 'done. then ' : '이 번호는 끝 — 마지막으로 ') + it.end.map(p => p[en ? 1 : 0]).join(', ') : ''; };
  const helpers = (groups, re) => [...new Set(groups.flatMap(g => g.cmds.concat(g.after || [])).flatMap(c => c.match(re) || []))];

  // 쓰는 도우미만 함수로 넣는다: H_wsc_ff_py → /root/wsc-ff.py
  const tools = items => helpers(items.flatMap(it => it.parts.concat(it.steps.flatMap(s => s.groups))), /wsc-(?:ff|chat)\.py/g).map(h => `H_${h.replace(/\W/g, '_')}() { cat > /root/${h} <<'_WSC_TOOL'\n${HELP[h].replace(/\n$/, '')}\n_WSC_TOOL\n}`);

  function bash(items, title, own = () => true) { // own = 이 파일을 돌리는 장비
    const devs = [...new Set(items.flatMap(it => it.parts.concat(it.steps).map(p => p.dev)))].filter(own);
    const L = ['#!/bin/bash', `# 자가 채점 — ${title}`, '# 쓰는 법: 이 파일을 장비마다 복사해 root로 돌린다 →  bash check.sh        (화면이 넘치면  bash check.sh | less)', '#   장비 이름(hostname)으로 자기 채점만 고른다. 이름이 다르면  bash check.sh <장비 이름>',
      '#   마지막에 나오는 "번호 장비 O/X" 줄을 생성기 화면의 "채점 기록"에 붙여 넣으면 점수가 모인다. △(콘솔에서는 ?) = 아직 못 정한 번호',
      '#   △ 가운데 "단계로"라고 나오는 번호는 적힌 순서대로 장비를 옮겨 가며 하나씩 돌린다 →  bash check.sh 12-1        한 번호만 다시 볼 때 →  bash check.sh 12',
      '#   서비스가 안 떠 있으면 기다리느라 한 번호에 1분쯤 걸리기도 한다([번호] ... = 보는 중)',
      '#   채점 명령은 대회 채점과 같아서 시험용 파일이나 사용자를 만드는 번호도 있다 → VM이면 스냅샷을 먼저 찍어 둔다',
      '#   한글을 못 그리는 글자 콘솔에서는 영어로 나온다. 다른 화면에서도 한글이 깨지면  bash check.sh -e',
      'C=""; S=""; A=""; [ "$TERM" = linux ] && C=1; for a in "$@"; do if [ "$a" = -e ]; then C=1; elif [[ $a =~ ^[0-9]+(-[0-9]+)?$ ]]; then S=$a; else A=$a; fi; done; set -- $A; m() { if [ -n "$C" ]; then echo "$2"; else echo "$1"; fi; }',
      'export LANG=C.UTF-8 HOME=/root PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin; cd /root 2>/dev/null',
      '[ "$(id -u)" = 0 ] || { m "root로 돌리세요: su - 한 뒤 다시" "Run as root: su -"; exit 1; }',
      `DEVS="${devs.join(' ')}"`, // 이름 고르기: 적어 준 이름·hostname → hostname -f → 짧은 이름. fw.a.net과 fw.b.org처럼 둘 다 "fw"면 고르라고 알린다(2026-12-26 VM에서 봄)
       'W="${1:-$(hostname)}"; ME=""; N=(); pick() { local d; for d in $DEVS; do [ "${d,,}" = "${1,,}" ] && { ME=$d; return 0; }; done; return 1; }',
       'pick "$W" || { [ -z "$1" ] && pick "$(timeout 5 hostname -f 2>/dev/null)"; } || pick "${W%%.*}" || { h=${W%%.*}; for d in $DEVS; do s=${d%%.*}; [ "${s,,}" = "${h,,}" ] && N+=("$d"); done; [ ${#N[@]} = 1 ] && ME=${N[0]}; }',
       '[ ${#N[@]} -gt 1 ] && { m "$W: 이름이 비슷한 장비가 여럿입니다(${N[*]}). 골라서 돌리세요:  bash check.sh ${N[0]}" "$W matches several devices (${N[*]}). Pick one:  bash check.sh ${N[0]}"; exit 1; }',
      '[ -n "$ME" ] || { m "$W에서 볼 채점은 없습니다. 채점하는 장비: $DEVS" "Nothing to check on $W. Devices: $DEVS"; exit 0; }', `m ${"'" + ('자가 채점: ' + title).replace(/'/g, '') + "'"}" / $ME" "Check: $ME"; echo`, 'RES=""; T=$(mktemp -d); trap \'rm -rf "$T"\' EXIT',
      '# g 번호 제한시간 "제목" [앞 장비] [채점할 때 주의] : $T/c(명령)를 돌려 $T/e(줄마다 "정규식<탭>읽기 쉬운 글")와 맞춰 본다',
      'g() { [ -t 1 ] && printf "[%s] ...\\r" "$1"; timeout -k 5 "$2" bash "$T/c" < /dev/null > "$T/o" 2>&1; MISS=$(perl -e \'use strict; my ($o,$e)=@ARGV; sub rd { open(my $f,"<",$_[0]) or die; local $/; my $x=<$f>; $x="" unless defined $x; utf8::decode($x); $x } my $t=rd($o); $t =~ s/\\r//g; $t =~ s/\\e\\[[0-9;?]*[A-Za-z]//g; my %n; my @m; for my $l (split /\\n/, rd($e)) { my ($r,$p,$d)=split /\\t/, $l, 3; next unless length $r; if ($d) { push @m, $p if $t =~ /$r/im; next }  $n{$r}++; my $c=0; $c++ while $t =~ /$r/gim; push @m, $n{$r}>1 ? "$p (x$n{$r})" : $p if $c < $n{$r}; } for my $p (@m) { utf8::encode($p); print "$p\\n"; }\' "$T/o" "$T/e" 2>/dev/null); RC=$?',
      '  if [ -n "$MISS" ] && [ "${RETRY:-0}" -gt 0 ] && [ $((SECONDS - T0)) -lt "$RETRY" ]; then sleep 10; g "$@"; return; fi',
      '  if [ $RC != 0 ]; then h "$1" "$3" "자동 판정이 안 됨(perl 확인) — 채점기준표를 보고 확인"; return; fi # 판정 도구가 실패했는데 O로 세지 않게',
      '  if [ -z "$MISS" ]; then V=O; m "[$1번] $3 : O" "[$1] O"; else V=X; m "[$1번] $3 : X" "[$1] X"; echo "$MISS" | sed "s/^/      $(m "안 나온 값" "missing"): /; s/$(m "안 나온 값" "missing"): NOT /$(m "나오면 안 되는 값" "must not appear"): /" | e; m "      ---- 실제 출력(앞 12줄)" "      ---- output (first 12 lines)"; sed "s#^$T/c: line [0-9]*: ##" "$T/o" | head -12 | cut -c1-160 | sed "s/^/      /"; [ -z "$4" ] || m "      앞 장비($4)에서 먼저 돌린 뒤 이 장비를 다시 돌려 보세요" "      run it on $4 first, then here again"; [ -z "$5" ] || m "      채점할 때 주의: $5" "      note: see [$1] in the grading sheet"; fi; RES="$RES$1 $ME $V\\n"; }',
      'h() { m "[$1번] $2 : △ 직접 확인: $3" "[$1] ? check by hand${4:+ $4} (see the grading sheet)"; RES="$RES$1 $ME $(m △ "?")\\n"; }', 'e() { if [ -n "$C" ]; then sed "s/…/.../g; s/×/x/g"; else cat; fi; }',
      '# p 단계 제한시간 : $T/c를 돌리기만 한다(판정 없음)',
      'p() { timeout -k 5 "$2" bash "$T/c" < /dev/null 2>&1 | head -20 | sed "s/^/      /"; }',
      '# at 장비 단계 : 그 단계를 돌릴 장비가 맞는지   st 번호 "제목" "순서" "영어 순서" "이 장비의 단계들" : 단계로 돌리는 번호 안내',
      'at() { [ "$ME" = "$1" ] && return 0; m "$2 단계는 $1에서 돌립니다. 지금 장비: $ME" "step $2 runs on $1 (this is $ME)"; exit 1; }',
      'st() { m "[$1번] $2 : △ 단계로 — 아래 순서대로 하나씩" "[$1] ? run these steps in order"; m "$3" "$4" | sed "s/^/      /"; for x in $5; do RES="$RES$x $ME $(m △ "?")\\n"; done; }', ...tools(items), ''];
    const say = t => "'" + String(t).replace(/'/g, "'\\''") + "'", RUN = 'bash check.sh';
    // 명령 한 묶음: 기대 줄이 있으면 판정(g), 없으면 돌리기만(p)
    const emit = (id, title, p, end, bef) => {
      const need = helpers([p], /wsc-(?:ff|chat)\.py/g).map(h => 'H_' + h.replace(/\W/g, '_')), tmo = Math.max(30, p.tmo || 0), O = [...need, `cat > "$T/c" <<'${end}'`, ...p.cmds, end];
      if (judge(p)) O.push(`cat > "$T/e" <<'${end}'`, ...p.expect.map(r => r + '\t' + CH.human(r)), ...(p.deny || []).map(r => r + '\tNOT ' + CH.human(r) + '\t1'), end, `${p.retry ? `T0=$SECONDS; RETRY=${p.retry} ` : ''}g ${id} ${tmo} ${say(title)}${bef || p.man.length ? ' ' + say(bef) : ''}${p.man.length ? ' ' + say(p.man.join(' / ')) : ''}`);
      else O.push(`p ${id} ${tmo}`, ...(p.man.length ? [`m ${say(`[${id}번] 준비 — ${p.man.join(' / ')}`)} '[${id}] prepare by hand (see the grading sheet)'`] : []));
      if ((p.after || []).length) O.push(`cat > "$T/c" <<'${end}'`, ...p.after, end, `p ${id} ${tmo} > /dev/null`);
      if (p.cmds.some(c => SETTLE.test(c))) O.push('sleep 3');
      return O;
    };
    for (const it of items) {
      const mine = `{ [ -z "$S" ] || [ "$S" = ${it.no} ]; }`;
      it.parts.forEach((p, k) => {
        if (!own(p.dev) || (!p.expect.length && !p.man.length && !p.cmds.length)) return;
        L.push(`if [ "$ME" = ${say(p.dev)} ] && ${mine}; then`, ...(p.cmds.length ? emit(it.no, part(it, k), p, `_WSC_${it.no}_${k}`, before(it, k)) : [`h ${it.no} ${say(it.title)} ${say(p.man.join(' / '))}${p.en ? ' ' + say(p.en) : ''}`]), 'fi');
      });
      if (!it.steps.some(s => own(s.dev))) continue;
      const lines = en => it.steps.map(s => (en ? whereEn : where)(s, RUN)).concat((it.end || []).length ? [(en ? 'then ' : '끝나면 ') + it.end.map(p => p[en ? 1 : 0]).join(', ')] : []).join('\n');
      L.push(`if ${mine}; then case "$ME" in`, ...[...new Set(it.steps.map(s => s.dev))].filter(own).map(d => `${say(d)}) st ${it.no} ${say(it.title)} ${say(lines(false))} ${say(lines(true))} "${it.steps.filter(s => s.judged && s.dev === d).map(s => s.id).join(' ')}";;`), 'esac; fi');
      it.steps.forEach((s, i) => {
        if (!own(s.dev)) return;
        const n = [nextOf(it, i, RUN, false), nextOf(it, i, RUN, true)];
        L.push(`if [ "$S" = ${s.id} ]; then at ${say(s.dev)} ${s.id}`, ...s.groups.flatMap((g, k) => emit(s.id, it.title, g, `_WSC_${it.no}_s${i}_${k}`, '')), ...(s.judged ? [] : [`m ${say('[' + s.id + '] ' + (s.post ? '정리' : '준비') + ' 끝')} '[${s.id}] done'`]), ...(n[0] ? [`m ${say(n[0])} ${say(n[1])}`] : []), 'fi');
      });
    }
    L.push('', '[ -n "$S" ] && [ -z "$RES" ] && exit 0 # 준비·정리 단계', 'echo; m "=== 결과 (여기부터 복사해서 화면의 채점 기록에 붙여 넣기) ===" "=== RESULT ==="; printf "$RES" | awk \'{k=$1" "$2; if(!(k in v)){o[++n]=k; v[k]=$3} else if($3=="X"||(v[k]=="O"&&$3!="O")) v[k]=$3} END{for(i=1;i<=n;i++) {print o[i], v[o[i]]; c[v[o[i]]]++} print "--- O " c["O"]+0 " / X " c["X"]+0 " / ? " n-c["O"]-c["X"]}\'', '');
    return L.join('\n');
  }

  // 한 명령을 여러 줄로 적은 것(, | ` 로 끝나거나 | 로 시작)은 한 줄로 잇는다 — grade.ps1과 같음
  const joinPs = cs => cs.reduce((a, l) => { const p = a[a.length - 1]; if (p !== undefined && (/[,|`]\s*$/.test(p) || /^\s*\|/.test(l))) a[a.length - 1] = p.trimEnd().replace(/`$/, '') + ' ' + l.trim(); else a.push(l); return a; }, []);
  // 쓰는 도우미만 넣는다. 글 안의 '@ 줄은 여기 문자열을 끝내 버리므로 바꿔 넣고 쓸 때 되돌린다
  const toolsPs = items => helpers(items.flatMap(it => it.parts.concat(it.steps.flatMap(s => s.groups))), /wsc-(?:web|vpn|ui|pxe)\.ps1/g).flatMap(h => [`function Put-${h.replace(/\W/g, '_')} { $d = "$env:TEMP\\wsc-self"; New-Item -ItemType Directory -Force $d | Out-Null; [IO.File]::WriteAllText("$d\\${h}", $tool_${h.replace(/\W/g, '_')}.Replace('#WSC-END#', "'@"), (New-Object Text.UTF8Encoding $true)) }`, `$tool_${h.replace(/\W/g, '_')} = @'`, ...HELP[h].replace(/^\uFEFF/, '').replace(/\n$/, '').replace(/^'@/gm, '#WSC-END#').split('\n'), "'@"]);
  function posh(items, title, own = () => true) {
    const devs = [...new Set(items.flatMap(it => it.parts.concat(it.steps).map(p => p.dev)))].filter(own), q = t => "'" + String(t).replace(/['‘’‚‛]/g, '$&$&') + "'"; // PowerShell은 둥근 따옴표도 따옴표로 읽는다
    const L = [`# 자가 채점 — ${title}`, '# 쓰는 법: 이 파일을 장비마다 복사해 관리자 PowerShell에서 →  powershell -ExecutionPolicy Bypass -File .\\check.ps1', '#   장비 이름($env:COMPUTERNAME)으로 자기 채점만 고른다. 이름이 다르면  -Me <장비 이름>',
      '#   마지막에 나오는 "번호 장비 O/X" 줄을 생성기 화면의 "채점 기록"에 붙여 넣으면 점수가 모인다. △ = 아직 못 정한 번호',
      '#   △ 가운데 "단계로"라고 나오는 번호는 적힌 순서대로 하나씩 돌린다(그 사용자로 로그온하기, 서버 끄기는 직접) →  … -File C:\\check.ps1 12-1        한 번호만 다시 볼 때 →  … 12',
      ...(noPs(items) ? ['#   로그온한 사용자에게 PowerShell이 막혀 있으면(정책이 탐색기로 여는 것만 막음) 시작 메뉴에서 "터미널"을 열어 돌린다(2026-12-27 VM에서 확인)'] : []),
      '#   (runas)라고 적힌 단계는 로그온하지 않고 이렇게 돌려도 된다 →  runas /user:도메인\\사용자 "powershell -NoExit -ExecutionPolicy Bypass -File C:\\check.ps1 12-1"',
      '#   여러 사용자로 로그온해 돌리게 되므로 C:\\check.ps1처럼 누구나 읽는 자리에 둔다',
      '#   채점 명령은 대회 채점과 같아서 설정이나 사용자를 바꾸는 번호도 있다 → VM이면 스냅샷을 먼저 찍어 둔다',
      '#   한글이 깨지면  -En  을 붙인다(영어 윈도우 화면은 저절로 영어)',
      'param([Parameter(Position = 0)][string]$Step, [string]$Me, [switch]$En)', "$ErrorActionPreference = 'Continue'",
      "if ($Step -and $Step -notmatch '^\\d+(-\\d+)?$') { $Me = $Step; $Step = '' }; if (-not $Me) { $Me = $env:COMPUTERNAME }",
      'try { New-Item -ItemType Directory -Force "$env:LOCALAPPDATA\\Microsoft\\Windows\\PowerShell\\ScheduledJobs" | Out-Null; Get-Job -ErrorAction SilentlyContinue | Out-Null } catch { } # 처음 로그온한 사용자는 이 폴더가 없어 첫 작업의 결과를 못 받는다', '$eng = [bool]$En; try { if ([Console]::OutputEncoding.CodePage -notin 949, 65001) { $eng = $true } } catch { }', 'function Say([string]$ko, [string]$e, [string]$c = \'Gray\') { Write-Host $(if ($eng) { $e } else { $ko -replace "[—–]", "-" }) -ForegroundColor $c }', `$devs = ${devs.map(q).join(', ')}`,
      '$dev = $devs | Where-Object { $_ -eq $Me } | Select-Object -First 1', 'if (-not $dev) { Say "$($Me)에서 볼 채점은 없습니다. 채점하는 장비: $($devs -join \', \')" "Nothing to check on $Me. Devices: $($devs -join \', \')"; exit 0 }', `Say (${q('자가 채점: ' + title + ' / ')} + $dev) "Check: $dev"; Write-Host ''`, '$res = New-Object System.Collections.ArrayList',
      'function Test-WscItem([string]$no, [int]$sec, [string]$t, [string[]]$cmds, [string[]]$want, [string[]]$show, [string]$pre, [string]$how, [string[]]$Deny, [string[]]$DenyShow, [int]$Retry, [string[]]$After, [switch]$Post) {',
      '  $cmds = Set-WscRnd $cmds; $want = Set-WscRnd $want; $show = Set-WscRnd $show; $t0 = Get-Date',
      '  while ($true) {',
      "  if (-not [Console]::IsOutputRedirected) { Write-Host -NoNewline \"[$no] ...`r\" }",
      "  $j = Start-Job -ArgumentList (,$cmds) -ScriptBlock { param($cs) foreach ($c in $cs) { try { Invoke-Expression $c 2>&1 | Out-String -Width 200 } catch { \"$_\"; $_.Exception.GetType().Name } } }",   // 오류 이름을 보는 번호(2025-2 4번 ADPasswordComplexityException)가 있어 이름도 적는다
      "  if (-not (Wait-Job $j -Timeout $sec)) { Stop-Job $j }; $o = (Receive-Job $j 2>&1 | Out-String -Width 200) -replace \"`r\", ''; Remove-Job $j -Force",
      "  $seen = @{}; $miss = @(for ($i = 0; $i -lt $want.Count; $i++) { $w = $want[$i]; $seen[$w] = 1 + [int]$seen[$w]; if ([regex]::Matches($o, $w, 'IgnoreCase, Multiline').Count -lt $seen[$w]) { $show[$i] + $(if ($seen[$w] -gt 1) { \" (x$($seen[$w]))\" }) } })",
      '  $miss += @(for ($i = 0; $i -lt $Deny.Count; $i++) { if ([regex]::IsMatch($o, $Deny[$i], "IgnoreCase, Multiline")) { "NOT " + $DenyShow[$i] } })',
      '  if (-not $miss.Count -or ((Get-Date) - $t0).TotalSeconds -ge $Retry) { break }; Start-Sleep 10 }',
      '  if ($After.Count) { foreach ($c in (Set-WscRnd $After)) { try { Invoke-Expression $c 2>&1 | Out-Null } catch { } } }',
      '  if ($Post) { if ($miss.Count) { Say "[$($no)] 아직 준비가 안 됨 — 잠시 뒤 다시 돌리세요" "[$no] not ready yet - run it again later" "Yellow" } else { Say "[$($no)] 준비됨" "[$no] ready" }; return }',
      "  if ($miss.Count) { Say \"[$($no)번] $t : X\" \"[$no] X\" 'Red'; $miss | ForEach-Object { if ($_ -like 'NOT *') { Say \"      나오면 안 되는 값: $($_.Substring(4))\" \"      must not appear: $($_.Substring(4))\" } else { Say \"      안 나온 값: $_\" \"      missing: $_\" } }; Say '      ---- 실제 출력(앞 12줄)' '      ---- output (first 12 lines)'; ($o -split \"`n\" | Where-Object { $_.Trim() } | Select-Object -First 12) | ForEach-Object { Write-Host \"      $_\" }; if ($pre) { Say \"      앞 장비($pre)에서 먼저 돌린 뒤 이 장비를 다시 돌려 보세요\" \"      run it on $pre first, then here again\" }; if ($how) { Say \"      채점할 때 주의: $how\" \"      note: see [$no] in the grading sheet\" }; [void]$script:res.Add(\"$no $dev X\") }",
      "  else { Say \"[$($no)번] $t : O\" \"[$no] O\" 'Green'; [void]$script:res.Add(\"$no $dev O\") }", '}',
      "function Show-WscItem([string]$no, [string]$t, [string]$how, [string]$e) { Say \"[$($no)번] $t : △ 직접 확인: $how\" \"[$no] ? check by hand$(if ($e) { \" $e\" }) (see the grading sheet)\" 'Yellow'; [void]$script:res.Add(\"$no $dev △\") }",
      '# 단계로 돌리는 번호: 순서 안내 · 장비가 맞는지 · 로그온한 사용자가 맞는지({N001-100} = 그 사이 아무 번호 — 로그온한 사용자의 번호를 쓴다)',
      '$rnd = @{}; function Set-WscRnd([string[]]$l) { @(foreach ($x in $l) { [regex]::Replace($x, "\\{N(\\d+)-(\\d+)\\}", { param($m) if (-not $rnd[$m.Value]) { $rnd[$m.Value] = (Get-Random -Minimum ([int]$m.Groups[1].Value) -Maximum ([int]$m.Groups[2].Value + 1)).ToString("D$($m.Groups[1].Value.Length)") }; $rnd[$m.Value] }) }) }',
      'function Show-WscStep([string]$no, [string]$t, [string[]]$ko, [string[]]$e, [string[]]$ids) { Say "[$($no)번] $t : △ 단계로 — 아래 순서대로 하나씩" "[$no] ? run these steps in order" "Yellow"; if (-not $script:told) { $script:told = 1; Say "      (한 단계 돌리기: powershell -ExecutionPolicy Bypass -File $PSCommandPath $($no)-1)" "      (one step: powershell -ExecutionPolicy Bypass -File $PSCommandPath $($no)-1)"' + (noPs(items) ? '; Say "      (로그온한 사용자에게 PowerShell이 막혀 있으면 시작 메뉴에서 터미널을 엽니다)" "      (if PowerShell is blocked for that user, open Terminal from the Start menu)"' : '') + ' }; for ($i = 0; $i -lt $ko.Count; $i++) { Say "      $($ko[$i])" "      $($e[$i])" }; foreach ($x in $ids) { [void]$script:res.Add("$x $dev △") } }',
      'function Confirm-WscStep([string]$id, [string]$on, [string]$who, [string]$key, [string]$ko, [string]$e) {',
      '  if ($dev -ne $on) { Say "$id 단계는 $($on)에서 돌립니다. 지금 장비: $dev" "step $id runs on $on (this is $dev)" "Yellow"; exit 1 }',
      '  $w = [Security.Principal.WindowsIdentity]::GetCurrent()',
      '  if (-not $who) { if (-not (New-Object Security.Principal.WindowsPrincipal $w).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { Say "관리자 PowerShell에서 돌리세요" "Run it in an administrator PowerShell" "Yellow"; exit 1 }; return }',
      '  $m = [regex]::Match($w.Name, $who, "IgnoreCase"); $ok = $m.Success; if ($ok -and $key) { $a, $b = [regex]::Matches($key, "\\d+") | ForEach-Object { [int]$_.Value }; $n = $m.Groups["n"].Value; $ok = [int]$n -ge $a -and [int]$n -le $b; $rnd[$key] = $n }',
      '  if (-not $ok) { Say "$id 단계는 $($ko) 사용자로 돌립니다. 지금 사용자: $($w.Name)" "step $id runs as $e (you are $($w.Name))" "Yellow"; exit 1 }', '}',
      ...toolsPs(items), ''];
    const RUN = 'check.ps1', RNG = s => s.replace(RANGE, '{N$1-$2}'), arr = a => '@(' + a.map(x => q(RNG(x))).join(', ') + ')';
    const edge = c => c.replace(/'(--remote-debugging-port[^']*?)C:\\ProgramData\\wsc-auto\\edge([^']*)'/g, '"$1$env:TEMP\\wsc-edge$2"');
    const fix = c => edge(c).replace(/(?:&\s+)?C:\\(?:ProgramData|Windows\\Temp)\\(wsc-(?:web|vpn|ui|pxe)\.ps1)/g, '& "$env:TEMP\\wsc-self\\$1"');
    const need = p => helpers([p], /wsc-(?:web|vpn|ui|pxe)\.ps1/g).map(h => 'Put-' + h.replace(/\W/g, '_') + '; ').join('');
    const call = (id, title, p, bef, post) => need(p) + `Test-WscItem ${q(id)} ${Math.max(60, p.tmo || 0)} ${q(title)} ${arr(joinPs(p.cmds).map(fix))} ${arr(p.expect)} @(${p.expect.map(r => q(CH.human(RNG(r)))).join(', ')})${bef || p.man.length ? ' ' + q(bef) : ''}${p.man.length ? ' ' + q(p.man.join(' / ')) : ''}`
      + ((p.deny || []).length ? ` -Deny ${arr(p.deny)} -DenyShow @(${p.deny.map(r => q(CH.human(RNG(r)))).join(', ')})` : '') + (p.retry ? ' -Retry ' + p.retry : '') + ((p.after || []).length ? ' -After ' + arr(p.after.map(fix)) : '') + (post ? ' -Post' : '');
    // 그 단계를 돌려야 하는 사용자: 도메인\사용자 정규식, 번호를 고르는 사용자면 그 번호 자리
    const who = s => { if (!s.who) return ["''", "''", "''", "''"]; const m = RANGE.exec(s.who); RANGE.lastIndex = 0; const e = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), i = m ? m.index : 0, re = m ? e(s.who.slice(0, i)) + '(?<n>\\d{' + m[1].length + '})' + e(s.who.slice(i + m[0].length)) : e(s.who); return [q((/\\/.test(s.who) ? '^' : '(^|\\\\)') + re + '$'), q(m ? RNG(m[0]) : ''), q(whoKo(s.who)), q(whoEn(s.who))]; };
    for (const it of items) { const w = `(-not $Step -or $Step -eq '${it.no}')`; for (const [k, p] of it.parts.entries()) {
      if (!own(p.dev)) continue;
      if (judge(p)) L.push(`if ($dev -eq ${q(p.dev)} -and ${w}) { ${call(it.no, part(it, k), p, before(it, k))} }`);
      else if (p.man.length) L.push(`if ($dev -eq ${q(p.dev)} -and ${w}) { Show-WscItem ${it.no} ${q(it.title)} ${q(p.man.join(' / ') || '채점기준표를 보고 확인')}${p.en ? ' ' + q(p.en) : ''} }`);
    }
      const S = it.steps, tail = en => (it.end || []).length ? [(en ? 'then ' : '끝나면 ') + it.end.map(p => p[en ? 1 : 0]).join(', ')] : [];
      for (const d of new Set(S.map(s => s.dev).filter(own))) L.push(`if ($dev -eq ${q(d)} -and ${w}) { Show-WscStep ${it.no} ${q(it.title)} @(${S.map(s => where(s, RUN)).concat(tail(false)).map(q).join(', ')}) @(${S.map(s => whereEn(s, RUN)).concat(tail(true)).map(q).join(', ')}) @(${S.filter(s => s.judged && s.dev === d).map(s => q(s.id)).join(', ')}) }`);
      S.forEach((s, i) => own(s.dev) && L.push(`if ($Step -eq '${s.id}') { Confirm-WscStep '${s.id}' ${q(s.dev)} ${who(s).join(' ')}`, ...s.groups.map(g => '  ' + (judge(g) ? call(s.id, it.title, g, '', s.post) : need(g) + `foreach ($c in (Set-WscRnd ${arr(joinPs(g.cmds).map(fix))})) { try { Invoke-Expression $c 2>&1 | Out-String -Width 200 | Write-Host } catch { Write-Host "$_" } }`)),
        ...(nextOf(it, i, RUN, false) ? [`  Say ${q(nextOf(it, i, RUN, false))} ${q(nextOf(it, i, RUN, true))}`] : []), '}'));
    }
    L.push('', 'if ($Step -and -not $res.Count) { exit 0 } # 준비·정리 단계', "Write-Host ''; Say '=== 결과 (여기부터 복사해서 화면의 채점 기록에 붙여 넣기) ===' '=== RESULT ==='", "$sum = @{ O = 0; X = 0; '△' = 0 }",
      "$res | Group-Object { ($_ -split ' ')[0..1] -join ' ' } | ForEach-Object { $v = @($_.Group | ForEach-Object { ($_ -split ' ')[2] }); $r = $(if ($v -contains 'X') { 'X' } elseif ($v -contains '△') { '△' } else { 'O' }); $sum[$r]++; \"$($_.Name) $(if ($eng -and $r -eq '△') { '?' } else { $r })\" }", "\"--- O $($sum.O) / X $($sum.X) / ? $($sum['△'])\"", '');
    return '\uFEFF' + L.join('\r\n'); // Windows PowerShell 5.1은 BOM이 있어야 한글을 바로 읽는다
  }

  // 장비가 치는 명령이 아니라 사람이 화면을 보는 번호도 목록에는 남긴다(화면에서 직접 O/X)
  function build(scriptTxt, section, title, titles) { // titles = 스크립트에 제목이 없을 때(실습·블록) 번호 순서대로
    const items = read(scriptTxt); if (titles) items.forEach((it, i) => { it.title = it.title || titles[i] || ''; });
    const list = items.map(it => ({ no: it.no, title: it.title, pts: it.pts, devs: devsOf(it), steps: it.steps.filter(s => s.judged).map(s => ({ k: +s.id.split('-')[1], dev: s.dev })), hand: it.parts.some(p => !p.cmds.length && p.man.length > 0), all: [...new Set(it.parts.concat(it.steps).map(p => p.dev))] }));
    if (!items.length || +section > 2 || !items.some(it => it.parts.length + it.steps.length)) return { name: '', text: '', items: list };
    if (+section === 1) return { name: 'check.sh', text: bash(items, title), items: list };
    const nix = new Set(items.flatMap(it => it.parts.concat(it.steps.flatMap(s => s.groups.map(g => ({ dev: s.dev, cmds: g.cmds }))))).filter(p => p.cmds.some(c => NIX.test(c))).map(p => p.dev));
    if (!nix.size) return { name: 'check.ps1', text: posh(items, title), items: list };
    for (const it of items) for (const s of it.steps) s.run = nix.has(s.dev) ? 'bash check.sh' : 'check.ps1';
    return { name: 'check.ps1', text: posh(items, title, d => !nix.has(d)), items: list, more: { name: 'check.sh', devs: [...nix], text: bash(items, title, d => nix.has(d)) } };
  }
  function parse(text) {
    const out = [];
    for (const l of String(text || '').split('\n')) {
      const m = /^\s*\[?(\d{1,3})(?:-(\d{1,2}))?\s*번?\]?\s+(?:([A-Za-z][\w.-]*)\s+)?(?::\s*)?([OXox○×△?])\s*$/.exec(l.replace(/\r/g, ''));
      if (m) out.push({ no: +m[1], step: +(m[2] || 0), dev: m[3] && !/^[ox]$/i.test(m[3]) ? m[3] : '', ok: /[Oo○]/.test(m[4]) ? true : /[△?]/.test(m[4]) ? null : false });
    }
    return out;
  }
  // 같은 장비를 다시 돌려 이어 붙이면 마지막 줄을 쓴다("앞 장비에서 먼저 돌린 뒤 다시" 안내대로 한 결과가 앞의 X에 묻히지 않게)
  //   단계의 △는 "아직"이라는 뜻일 뿐이다 → 이미 나온 O/X를 덮지 않는다
  const lastOf = (it, rows) => [...new Map(rows.filter(r => r.no === it.no && !(r.step && r.ok === null && rows.some(q => q.no === r.no && q.step === r.step && q.ok !== null))).map(r => [(r.step || 0) + ' ' + r.dev.toLowerCase(), r])).values()];
  const waitOf = (it, mine) => { const ok = new Set(mine.filter(r => r.ok === true).map(r => (r.step || 0) + ' ' + r.dev.toLowerCase())); return it.devs.filter(d => !ok.has('0 ' + d.toLowerCase())).map(d => it.no + ' ' + d).concat((it.steps || []).filter(s => !ok.has(s.k + ' ' + s.dev.toLowerCase())).map(s => it.no + '-' + s.k + ' ' + s.dev)); };
  function merge(items, rows) {
    const R = {};
    for (const it of items) {
      const mine = lastOf(it, rows); if (!mine.length) continue;
      if (mine.some(r => r.ok === false)) { R[it.no] = false; continue; }
      if (mine.some(r => !r.dev && !r.step && r.ok === true)) { R[it.no] = true; continue; }
      R[it.no] = mine.some(r => r.ok === null && !r.step) || waitOf(it, mine).length ? null : true;
    }
    return R;
  }
  function left(items, rows) {
    const R = merge(items, rows);
    return items.filter(it => R[it.no] === null).flatMap(it => { const mine = lastOf(it, rows); return mine.some(r => r.ok === null && !r.step) ? [it.no + ' (직접)'] : waitOf(it, mine); });
  }
  return { build, parse, merge, left, read };
});
