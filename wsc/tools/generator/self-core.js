// 자가 채점 파일 만들기 — 채점스크립트.txt를 장비에서 바로 돌리는 파일로 바꾼다(1과제 bash, 2과제 PowerShell).
//   build(scriptTxt, section, title) → { name, text, items }  : 파일 하나를 장비마다 복사해 돌리면 자기 장비 것만 채점한다(장비 이름으로 고름)
//   parse(text) → [{ no, dev, ok }]                           : 돌린 결과(또는 "3 O" 같은 줄)를 붙여 넣은 글에서 번호별 O/X를 읽는다
//   merge(items, rows) → { 번호: true | false | null }         : 장비가 여러 대인 번호는 모두 O일 때 O, 아직 안 돌린 장비가 있으면 null
// 판정은 풀이 랩(kvm.js·grade.ps1)과 같다: "# 기대:" 정규식이 그 장비 출력에 적힌 횟수만큼 나오면 O. 기대 줄이 없는 부분은 사람이 본다.
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.WSCSelf = make(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function read(txt) {
    const items = []; let it = null, pt = null;
    for (const l of String(txt || '').replace(/\r/g, '').split('\n')) {
      let m;
      if ((m = /^#\s*(\d+)번\s*(.*)$/.exec(l))) { items.push(it = { no: +m[1], title: m[2].trim(), pts: 0, parts: [] }); pt = null; continue; }
      if (!it) continue;
      if ((m = /^#\s*배점\s*:\s*([\d.]+)/.exec(l))) { it.pts = +m[1]; continue; }
      if ((m = /^#\s*장비\s*:\s*(.+)$/.exec(l) || /^##\s+([A-Za-z][\w.-]*)\s*$/.exec(l))) { it.parts.push(pt = { dev: m[1].split(/[,/ ]+/)[0].trim(), cmds: [], expect: [], man: [], tmo: 0 }); continue; }
      if (/^#\s*자동\s*:/.test(l)) { it.auto = true; continue; } // 장비 줄보다 먼저 적힐 때도 있다
      if (!pt) continue;
      if ((m = /^#\s*기대\s*:\s*(.+)$/.exec(l))) pt.expect.push(m[1].trim());
      else if ((m = /^#\s*시간\s*:\s*(\d+)/.exec(l))) pt.tmo = +m[1];
      else if ((m = /^#\s*(직접 입력|확인 방법)\s*:\s*(.+)$/.exec(l))) { pt.man.push(m[2].trim()); if (m[1] === '직접 입력') pt.hand = true; }
      else if (!/^\s*#/.test(l) && l.trim()) pt.cmds.push(l);
    }
    // 장비를 오가며 순서대로 봐야 하는 번호(A에서 켜고 → B에서 접속 → A에서 기록 확인)는 한 장비씩 돌리면 틀리게 나온다 → 사람이 본다
    for (const x of items) {
      const seq = x.parts.map(p => p.dev).filter((d, i, a) => d !== a[i - 1]);
      // 랩 도구만 할 수 있는 일("# 자동:" 로그온·끄기·망 옮기기)이 든 번호도 사람이 본다
      if (x.auto) { x.parts = [...new Set(seq)].map(dev => ({ dev, cmds: [], expect: [], man: [x.parts.filter(p => p.dev === dev).flatMap(p => p.man).join(' / ') || '채점기준표를 보고 직접 확인'], tmo: 0 })); continue; }
      for (const p of x.parts) if (p.hand) { p.cmds = []; p.expect = []; } // "# 직접 입력:"의 기대 값은 사람이 친 결과에서 나온다
      if (new Set(seq).size < seq.length) { const why = `장비를 오가며 보는 번호 — 채점기준표 순서대로(${seq.join(' → ')})`; x.parts = [...new Set(seq)].map(dev => ({ dev, cmds: [], expect: [], man: [why], tmo: 0 })); }
    }
    return items;
  }
  const judged = it => it.parts.filter(p => p.expect.length && p.cmds.length);
  const devsOf = it => [...new Set(judged(it).map(p => p.dev))];

  function bash(items, title) {
    const devs = [...new Set(items.flatMap(it => it.parts.map(p => p.dev)))];
    const L = ['#!/bin/bash', `# 자가 채점 — ${title}`, '# 쓰는 법: 이 파일을 장비마다 복사해 root로 돌린다 →  bash 자가채점.sh', '#   장비 이름(hostname)으로 자기 채점만 고른다. 이름이 다르면  bash 자가채점.sh <장비 이름>',
      '#   마지막에 나오는 "번호 장비 O/X" 줄을 생성기 화면의 "채점 기록"에 붙여 넣으면 점수가 모인다. △ = 사람이 봐야 하는 번호',
      'export LANG=C.UTF-8 HOME=/root PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin; cd /root 2>/dev/null',
      '[ "$(id -u)" = 0 ] || { echo "root로 돌리세요: su - 한 뒤 다시"; exit 1; }',
      `DEVS="${devs.join(' ')}"`, 'ME=""; for d in $DEVS; do for h in "${1:-$(hostname)}" "${1:-$(hostname -s)}"; do [ "${d,,}" = "${h,,}" ] && ME=$d; done; done',
      '[ -n "$ME" ] || { echo "이 장비 이름($(hostname))의 채점이 없습니다. 장비: $DEVS"; exit 1; }', 'RES=""; T=$(mktemp -d); trap \'rm -rf "$T"\' EXIT',
      '# g 번호 제한시간 "제목" : $T/c(명령)를 돌려 $T/e(기대하는 값, 줄마다 정규식)와 맞춰 본다',
      'g() { timeout -k 5 "$2" bash "$T/c" < /dev/null > "$T/o" 2>&1; MISS=$(perl -e \'use strict; my ($o,$e)=@ARGV; sub rd { open(my $f,"<",$_[0]) or die; local $/; my $x=<$f>; $x="" unless defined $x; utf8::decode($x); $x } my $t=rd($o); $t =~ s/\\r//g; $t =~ s/\\e\\[[0-9;?]*[A-Za-z]//g; my %n; for my $r (split /\\n/, rd($e)) { next unless length $r; $n{$r}++; my $c=0; $c++ while $t =~ /$r/gim; if ($c < $n{$r}) { my $p=$r; utf8::encode($p); print "$p\\n"; } }\' "$T/o" "$T/e" 2>/dev/null); RC=$?',
      '  if [ $RC != 0 ]; then h "$1" "$3" "자동 판정이 안 됨(perl 확인) — 채점기준표를 보고 확인"; return; fi # 판정 도구가 실패했는데 O로 세지 않게',
      '  if [ -z "$MISS" ]; then V=O; echo "[$1번] $3 : O"; else V=X; echo "[$1번] $3 : X"; echo "$MISS" | sed "s/^/      안 나온 값: /"; echo "      ---- 실제 출력(앞 12줄)"; head -12 "$T/o" | cut -c1-160 | sed "s/^/      /"; fi; RES="$RES$1 $ME $V\\n"; }',
      'h() { echo "[$1번] $2 : △ 직접 확인 — $3"; RES="$RES$1 $ME △\\n"; }', ''];
    for (const it of items) it.parts.forEach((p, k) => {
      const say = t => "'" + String(t).replace(/'/g, "'\\''") + "'", end = `_WSC_${it.no}_${k}`;
      if (!p.expect.length && !p.man.length && !p.cmds.length) return;
      L.push(`if [ "$ME" = ${say(p.dev)} ]; then`);
      if (p.expect.length && p.cmds.length) L.push(`cat > "$T/c" <<'${end}'`, ...p.cmds, end, `cat > "$T/e" <<'${end}'`, ...p.expect, end, `g ${it.no} ${Math.max(30, p.tmo || 0)} ${say(it.title)}`);
      else if (p.cmds.length) L.push(`cat > "$T/c" <<'${end}'`, ...p.cmds, end, `timeout -k 5 ${Math.max(30, p.tmo || 0)} bash "$T/c" < /dev/null 2>&1 | head -20 | sed "s/^/      /"`, ...(p.man.length ? [`echo ${say(`[${it.no}번] 준비 — ${p.man.join(' / ')}`)}`] : []));
      else L.push(`h ${it.no} ${say(it.title)} ${say(p.man.join(' / '))}`);
      L.push('fi');
    });
    L.push('', 'echo; echo "=== 결과 (여기부터 복사해서 화면의 채점 기록에 붙여 넣기) ==="; printf "$RES" | awk \'{k=$1" "$2; if(!(k in v)){o[++n]=k; v[k]=$3} else if($3=="X"||(v[k]=="O"&&$3!="O")) v[k]=$3} END{for(i=1;i<=n;i++) print o[i], v[o[i]]}\'', '');
    return L.join('\n');
  }

  // 한 명령을 여러 줄로 적은 것(, | ` 로 끝나거나 | 로 시작)은 한 줄로 잇는다 — grade.ps1과 같음
  const joinPs = cs => cs.reduce((a, l) => { const p = a[a.length - 1]; if (p !== undefined && (/[,|`]\s*$/.test(p) || /^\s*\|/.test(l))) a[a.length - 1] = p.trimEnd().replace(/`$/, '') + ' ' + l.trim(); else a.push(l); return a; }, []);
  function posh(items, title) {
    const devs = [...new Set(items.flatMap(it => it.parts.map(p => p.dev)))], q = t => "'" + String(t).replace(/'/g, "''") + "'";
    const L = [`# 자가 채점 — ${title}`, '# 쓰는 법: 이 파일을 장비마다 복사해 관리자 PowerShell에서 →  powershell -ExecutionPolicy Bypass -File .\\자가채점.ps1', '#   장비 이름($env:COMPUTERNAME)으로 자기 채점만 고른다. 이름이 다르면  -Me <장비 이름>',
      '#   마지막에 나오는 "번호 장비 O/X" 줄을 생성기 화면의 "채점 기록"에 붙여 넣으면 점수가 모인다. △ = 사람이 봐야 하는 번호',
      'param([string]$Me = $env:COMPUTERNAME)', "$ErrorActionPreference = 'Continue'", `$devs = ${devs.map(q).join(', ')}`,
      '$dev = $devs | Where-Object { $_ -eq $Me } | Select-Object -First 1', 'if (-not $dev) { Write-Host "이 장비 이름($Me)의 채점이 없습니다. 장비: $($devs -join \', \')"; exit 1 }', '$res = New-Object System.Collections.ArrayList',
      'function Test-WscItem([int]$no, [int]$sec, [string]$t, [string[]]$cmds, [string[]]$want) {',
      "  $j = Start-Job -ArgumentList (,$cmds) -ScriptBlock { param($cs) foreach ($c in $cs) { try { Invoke-Expression $c 2>&1 | Out-String -Width 200 } catch { \"$_\" } } }",
      "  if (-not (Wait-Job $j -Timeout $sec)) { Stop-Job $j }; $o = (Receive-Job $j 2>&1 | Out-String -Width 200) -replace \"`r\", ''; Remove-Job $j -Force",
      "  $seen = @{}; $miss = @(foreach ($w in $want) { $seen[$w] = 1 + [int]$seen[$w]; if ([regex]::Matches($o, $w, 'IgnoreCase, Multiline').Count -lt $seen[$w]) { $w } })",
      "  if ($miss.Count) { Write-Host \"[$($no)번] $t : X\" -ForegroundColor Red; $miss | ForEach-Object { Write-Host \"      안 나온 값: $_\" }; Write-Host '      ---- 실제 출력(앞 12줄)'; ($o -split \"`n\" | Where-Object { $_.Trim() } | Select-Object -First 12) | ForEach-Object { Write-Host \"      $_\" }; [void]$script:res.Add(\"$no $dev X\") }",
      "  else { Write-Host \"[$($no)번] $t : O\" -ForegroundColor Green; [void]$script:res.Add(\"$no $dev O\") }", '}',
      "function Show-WscItem([int]$no, [string]$t, [string]$how) { Write-Host \"[$($no)번] $t : △ 직접 확인 — $how\" -ForegroundColor Yellow; [void]$script:res.Add(\"$no $dev △\") }", ''];
    for (const it of items) for (const p of it.parts) {
      if (p.expect.length && p.cmds.length) L.push(`if ($dev -eq ${q(p.dev)}) { Test-WscItem ${it.no} ${Math.max(60, p.tmo || 0)} ${q(it.title)} @(${joinPs(p.cmds).map(q).join(', ')}) @(${p.expect.map(q).join(', ')}) }`);
      else if (p.man.length) L.push(`if ($dev -eq ${q(p.dev)}) { Show-WscItem ${it.no} ${q(it.title)} ${q(p.man.join(' / ') || '채점기준표를 보고 확인')} }`);
    }
    L.push('', "Write-Host ''; Write-Host '=== 결과 (여기부터 복사해서 화면의 채점 기록에 붙여 넣기) ==='", "$res | Group-Object { ($_ -split ' ')[0..1] -join ' ' } | ForEach-Object { $v = @($_.Group | ForEach-Object { ($_ -split ' ')[2] }); \"$($_.Name) $(if ($v -contains 'X') { 'X' } elseif ($v -contains '△') { '△' } else { 'O' })\" }", '');
    return '\uFEFF' + L.join('\r\n'); // Windows PowerShell 5.1은 BOM이 있어야 한글을 바로 읽는다
  }

  // 장비가 치는 명령이 아니라 사람이 화면을 보는 번호도 목록에는 남긴다(화면에서 직접 O/X)
  function build(scriptTxt, section, title, titles) { // titles = 스크립트에 제목이 없을 때(실습·블록) 번호 순서대로
    const items = read(scriptTxt); if (titles) items.forEach((it, i) => { it.title = it.title || titles[i] || ''; });
    const list = items.map(it => ({ no: it.no, title: it.title, pts: it.pts, devs: devsOf(it), all: [...new Set(it.parts.map(p => p.dev))] }));
    if (!items.length || +section > 2 || !items.some(it => it.parts.length)) return { name: '', text: '', items: list };
    return +section === 1 ? { name: '자가채점.sh', text: bash(items, title), items: list } : { name: '자가채점.ps1', text: posh(items, title), items: list };
  }
  function parse(text) {
    const out = [];
    for (const l of String(text || '').split('\n')) {
      const m = /^\s*\[?(\d{1,3})\s*번?\]?\s+(?:([A-Za-z][\w.-]*)\s+)?(?::\s*)?([OXox○×△])\s*$/.exec(l.replace(/\r/g, ''));
      if (m) out.push({ no: +m[1], dev: m[2] && !/^[ox]$/i.test(m[2]) ? m[2] : '', ok: /[Oo○]/.test(m[3]) ? true : m[3] === '△' ? null : false });
    }
    return out;
  }
  function merge(items, rows) {
    const R = {};
    for (const it of items) {
      const mine = rows.filter(r => r.no === it.no); if (!mine.length) continue;
      if (mine.some(r => r.ok === false)) { R[it.no] = false; continue; }
      if (mine.some(r => !r.dev && r.ok === true)) { R[it.no] = true; continue; }
      const okDevs = new Set(mine.filter(r => r.ok === true).map(r => r.dev.toLowerCase()));
      R[it.no] = mine.some(r => r.ok === null) || !it.devs.every(d => okDevs.has(d.toLowerCase())) ? null : true;
    }
    return R;
  }
  return { build, parse, merge, read };
});
