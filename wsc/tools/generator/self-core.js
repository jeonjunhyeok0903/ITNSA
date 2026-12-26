// 자가 채점 파일 만들기 — 채점스크립트.txt를 장비에서 바로 돌리는 파일로 바꾼다(1과제 bash, 2과제 PowerShell).
//   build(scriptTxt, section, title) → { name, text, items }  : 파일 하나를 장비마다 복사해 돌리면 자기 장비 것만 채점한다(장비 이름으로 고름)
//   parse(text) → [{ no, dev, ok }]                           : 돌린 결과(또는 "3 O" 같은 줄)를 붙여 넣은 글에서 번호별 O/X를 읽는다
//   merge(items, rows) → { 번호: true | false | null }         : 장비가 여러 대인 번호는 모두 O일 때 O, 아직 안 돌린 장비가 있으면 null
// 판정은 풀이 랩(kvm.js·grade.ps1)과 같다: "# 기대:" 정규식이 그 장비 출력에 적힌 횟수만큼 나오면 O. 기대 줄이 없는 부분은 사람이 본다.
// 리눅스 글자 콘솔(tty1…)은 한글을 못 그리고 한글 이름도 칠 수 없다(2026-12-26 VM에서 봄) → 파일 이름은 영어, 콘솔에서는 화면 글도 영어
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(require('./cmd-help.js')); else root.WSCSelf = make(root.WSCCmdHelp); })(typeof self !== 'undefined' ? self : this, function (CH) {
  'use strict';
  // 다른 장비의 상태를 바꾸는 명령(배포·삭제, 메일 보내기, 파일 올리기, 서비스 다시 켜기 …)
  const CHANGE = /\bansible-playbook\b|\bsystemctl\s+(?:stop|start|restart|reload)\b|\bnsupdate\b|\b(?:m?put|mkdir|rmdir|ifup|ifdown|reboot|poweroff)\s|\brm\s+-|Subject:|\b(?:swaks|sendmail)\b|\b(?:Stop|Restart|Move|Rename|Remove|Send)-(?!CimSession|PSSession|Item\b.*\$env:TEMP)[A-Z]\w+/;
  const LIVE = /\bGet-NetNatSession\b|\bconntrack\s+-L\b/; // 앞 장비가 방금 만든 연결을 보는 명령(곧 사라진다)
  const ONCE = /\bSet-ADAccountPassword\b[^|;]*-OldPassword\b/; // 암호를 실제로 바꿔서 두 번째부터는 옛 암호가 안 맞는 명령
  const SETTLE = /\bnmcli\s+(?:con|connection)\s+(?:up|down)\b/; // VPN을 끄고 곧바로 다음 번호를 보면 DNS 설정이 아직 VPN 것이다(약 1초, 2026-12-26 VM에서 봄)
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
      // 앞 장비에서 실행한 직후에 다른 장비를 봐야 하는 번호(웹 서버 지우기 → 지워졌는지 보기 → 다음 번호가 다시 설치)도 장비마다 한 번에 돌리면 틀린다(2026-12-26 VM에서 봄)
      const order = x.parts.some((p, k) => p.cmds.some(c => CHANGE.test(c)) && x.parts.slice(k + 1).some(q => q.dev !== p.dev)) || x.parts.some((p, k) => k && p.dev !== x.parts[0].dev && p.cmds.some(c => LIVE.test(c)));
      if (new Set(seq).size < seq.length || order) { const why = `순서가 중요한 번호 — 채점기준표 순서대로(${seq.join(' → ')})`; x.parts = [...new Set(seq)].map(dev => ({ dev, cmds: [], expect: [], man: [why], en: 'in this order: ' + seq.join(' > '), tmo: 0 })); }
      else x.parts = x.parts.map(p => p.expect.length && p.cmds.some(c => ONCE.test(c)) ? { ...p, cmds: [], expect: [], man: ['암호를 실제로 바꿔서 한 번만 맞게 나오는 번호 — 채점기준표대로 직접'], en: '(it changes a password, so it works only once)' } : p);
    }
    return items;
  }
  const before = (it, k) => [...new Set(it.parts.slice(0, k).map(p => p.dev))].filter(d => d !== it.parts[k].dev).join(', ');
  const judged = it => it.parts.filter(p => p.expect.length && p.cmds.length);
  const devsOf = it => [...new Set(judged(it).map(p => p.dev))];

  function bash(items, title) {
    const devs = [...new Set(items.flatMap(it => it.parts.map(p => p.dev)))];
    const L = ['#!/bin/bash', `# 자가 채점 — ${title}`, '# 쓰는 법: 이 파일을 장비마다 복사해 root로 돌린다 →  bash check.sh        (화면이 넘치면  bash check.sh | less)', '#   장비 이름(hostname)으로 자기 채점만 고른다. 이름이 다르면  bash check.sh <장비 이름>',
      '#   마지막에 나오는 "번호 장비 O/X" 줄을 생성기 화면의 "채점 기록"에 붙여 넣으면 점수가 모인다. △(콘솔에서는 ?) = 사람이 봐야 하는 번호',
      '#   서비스가 안 떠 있으면 기다리느라 한 번호에 1분쯤 걸리기도 한다([번호] ... = 보는 중)',
      '#   채점 명령은 대회 채점과 같아서 시험용 파일이나 사용자를 만드는 번호도 있다 → VM이면 스냅샷을 먼저 찍어 둔다',
      '#   한글을 못 그리는 글자 콘솔에서는 영어로 나온다. 다른 화면에서도 한글이 깨지면  bash check.sh -e',
      'C=""; [ "$TERM" = linux ] && C=1; [ "$1" = -e ] && { C=1; shift; }; m() { if [ -n "$C" ]; then echo "$2"; else echo "$1"; fi; }',
      'export LANG=C.UTF-8 HOME=/root PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin; cd /root 2>/dev/null',
      '[ "$(id -u)" = 0 ] || { m "root로 돌리세요: su - 한 뒤 다시" "Run as root: su -"; exit 1; }',
      `DEVS="${devs.join(' ')}"`, // 이름 고르기: 적어 준 이름·hostname → hostname -f → 짧은 이름. fw.a.net과 fw.b.org처럼 둘 다 "fw"면 고르라고 알린다(2026-12-26 VM에서 봄)
       'W="${1:-$(hostname)}"; ME=""; N=(); pick() { local d; for d in $DEVS; do [ "${d,,}" = "${1,,}" ] && { ME=$d; return 0; }; done; return 1; }',
       'pick "$W" || { [ -z "$1" ] && pick "$(timeout 5 hostname -f 2>/dev/null)"; } || pick "${W%%.*}" || { h=${W%%.*}; for d in $DEVS; do s=${d%%.*}; [ "${s,,}" = "${h,,}" ] && N+=("$d"); done; [ ${#N[@]} = 1 ] && ME=${N[0]}; }',
       '[ ${#N[@]} -gt 1 ] && { m "$W: 이름이 비슷한 장비가 여럿입니다(${N[*]}). 골라서 돌리세요:  bash check.sh ${N[0]}" "$W matches several devices (${N[*]}). Pick one:  bash check.sh ${N[0]}"; exit 1; }',
      '[ -n "$ME" ] || { m "$W에서 볼 채점은 없습니다. 채점하는 장비: $DEVS" "Nothing to check on $W. Devices: $DEVS"; exit 0; }', `m ${"'" + ('자가 채점: ' + title).replace(/'/g, '') + "'"}" / $ME" "Check: $ME"; echo`, 'RES=""; T=$(mktemp -d); trap \'rm -rf "$T"\' EXIT',
      '# g 번호 제한시간 "제목" [앞 장비] [채점할 때 주의] : $T/c(명령)를 돌려 $T/e(줄마다 "정규식<탭>읽기 쉬운 글")와 맞춰 본다',
      'g() { [ -t 1 ] && printf "[%s] ...\\r" "$1"; timeout -k 5 "$2" bash "$T/c" < /dev/null > "$T/o" 2>&1; MISS=$(perl -e \'use strict; my ($o,$e)=@ARGV; sub rd { open(my $f,"<",$_[0]) or die; local $/; my $x=<$f>; $x="" unless defined $x; utf8::decode($x); $x } my $t=rd($o); $t =~ s/\\r//g; $t =~ s/\\e\\[[0-9;?]*[A-Za-z]//g; my %n; my @m; for my $l (split /\\n/, rd($e)) { my ($r,$p)=split /\\t/, $l, 2; next unless length $r; $n{$r}++; my $c=0; $c++ while $t =~ /$r/gim; push @m, $n{$r}>1 ? "$p (x$n{$r})" : $p if $c < $n{$r}; } for my $p (@m) { utf8::encode($p); print "$p\\n"; }\' "$T/o" "$T/e" 2>/dev/null); RC=$?',
      '  if [ $RC != 0 ]; then h "$1" "$3" "자동 판정이 안 됨(perl 확인) — 채점기준표를 보고 확인"; return; fi # 판정 도구가 실패했는데 O로 세지 않게',
      '  if [ -z "$MISS" ]; then V=O; m "[$1번] $3 : O" "[$1] O"; else V=X; m "[$1번] $3 : X" "[$1] X"; echo "$MISS" | sed "s/^/      $(m "안 나온 값" "missing"): /" | e; m "      ---- 실제 출력(앞 12줄)" "      ---- output (first 12 lines)"; sed "s#^$T/c: line [0-9]*: ##" "$T/o" | head -12 | cut -c1-160 | sed "s/^/      /"; [ -z "$4" ] || m "      앞 장비($4)에서 먼저 돌린 뒤 이 장비를 다시 돌려 보세요" "      run it on $4 first, then here again"; [ -z "$5" ] || m "      채점할 때 주의: $5" "      note: see [$1] in the grading sheet"; fi; RES="$RES$1 $ME $V\\n"; }',
      'h() { m "[$1번] $2 : △ 직접 확인: $3" "[$1] ? check by hand${4:+ $4} (see the grading sheet)"; RES="$RES$1 $ME $(m △ "?")\\n"; }', 'e() { if [ -n "$C" ]; then sed "s/…/.../g; s/×/x/g"; else cat; fi; }', ''];
    for (const it of items) it.parts.forEach((p, k) => {
      const say = t => "'" + String(t).replace(/'/g, "'\\''") + "'", end = `_WSC_${it.no}_${k}`;
      if (!p.expect.length && !p.man.length && !p.cmds.length) return;
      L.push(`if [ "$ME" = ${say(p.dev)} ]; then`);
      if (p.expect.length && p.cmds.length) L.push(`cat > "$T/c" <<'${end}'`, ...p.cmds, end, `cat > "$T/e" <<'${end}'`, ...p.expect.map(r => r + '\t' + CH.human(r)), end, `g ${it.no} ${Math.max(30, p.tmo || 0)} ${say(it.title)}${before(it, k) || p.man.length ? ' ' + say(before(it, k)) : ''}${p.man.length ? ' ' + say(p.man.join(' / ')) : ''}`);
      else if (p.cmds.length) L.push(`cat > "$T/c" <<'${end}'`, ...p.cmds, end, `timeout -k 5 ${Math.max(30, p.tmo || 0)} bash "$T/c" < /dev/null 2>&1 | head -20 | sed "s/^/      /"`, ...(p.man.length ? [`m ${say(`[${it.no}번] 준비 — ${p.man.join(' / ')}`)} '[${it.no}] prepare by hand (see the grading sheet)'`] : []));
      else L.push(`h ${it.no} ${say(it.title)} ${say(p.man.join(' / '))}${p.en ? ' ' + say(p.en) : ''}`);
      if (p.cmds.some(c => SETTLE.test(c))) L.push('sleep 3');
      L.push('fi');
    });
    L.push('', 'echo; m "=== 결과 (여기부터 복사해서 화면의 채점 기록에 붙여 넣기) ===" "=== RESULT ==="; printf "$RES" | awk \'{k=$1" "$2; if(!(k in v)){o[++n]=k; v[k]=$3} else if($3=="X"||(v[k]=="O"&&$3!="O")) v[k]=$3} END{for(i=1;i<=n;i++) {print o[i], v[o[i]]; c[v[o[i]]]++} print "--- O " c["O"]+0 " / X " c["X"]+0 " / ? " n-c["O"]-c["X"]}\'', '');
    return L.join('\n');
  }

  // 한 명령을 여러 줄로 적은 것(, | ` 로 끝나거나 | 로 시작)은 한 줄로 잇는다 — grade.ps1과 같음
  const joinPs = cs => cs.reduce((a, l) => { const p = a[a.length - 1]; if (p !== undefined && (/[,|`]\s*$/.test(p) || /^\s*\|/.test(l))) a[a.length - 1] = p.trimEnd().replace(/`$/, '') + ' ' + l.trim(); else a.push(l); return a; }, []);
  function posh(items, title) {
    const devs = [...new Set(items.flatMap(it => it.parts.map(p => p.dev)))], q = t => "'" + String(t).replace(/['‘’‚‛]/g, '$&$&') + "'"; // PowerShell은 둥근 따옴표도 따옴표로 읽는다
    const L = [`# 자가 채점 — ${title}`, '# 쓰는 법: 이 파일을 장비마다 복사해 관리자 PowerShell에서 →  powershell -ExecutionPolicy Bypass -File .\\check.ps1', '#   장비 이름($env:COMPUTERNAME)으로 자기 채점만 고른다. 이름이 다르면  -Me <장비 이름>',
      '#   마지막에 나오는 "번호 장비 O/X" 줄을 생성기 화면의 "채점 기록"에 붙여 넣으면 점수가 모인다. △ = 사람이 봐야 하는 번호',
      '#   채점 명령은 대회 채점과 같아서 설정이나 사용자를 바꾸는 번호도 있다 → VM이면 스냅샷을 먼저 찍어 둔다',
      '#   한글이 깨지면  -En  을 붙인다(영어 윈도우 화면은 저절로 영어)',
      'param([string]$Me = $env:COMPUTERNAME, [switch]$En)', "$ErrorActionPreference = 'Continue'", '$eng = [bool]$En; try { if ([Console]::OutputEncoding.CodePage -notin 949, 65001) { $eng = $true } } catch { }', 'function Say([string]$ko, [string]$e, [string]$c = \'Gray\') { Write-Host $(if ($eng) { $e } else { $ko }) -ForegroundColor $c }', `$devs = ${devs.map(q).join(', ')}`,
      '$dev = $devs | Where-Object { $_ -eq $Me } | Select-Object -First 1', 'if (-not $dev) { Say "$($Me)에서 볼 채점은 없습니다. 채점하는 장비: $($devs -join \', \')" "Nothing to check on $Me. Devices: $($devs -join \', \')"; exit 0 }', `Say (${q('자가 채점: ' + title + ' / ')} + $dev) "Check: $dev"; Write-Host ''`, '$res = New-Object System.Collections.ArrayList',
      'function Test-WscItem([int]$no, [int]$sec, [string]$t, [string[]]$cmds, [string[]]$want, [string[]]$show, [string]$pre, [string]$how) {',
      "  if (-not [Console]::IsOutputRedirected) { Write-Host -NoNewline \"[$no] ...`r\" }",
      "  $j = Start-Job -ArgumentList (,$cmds) -ScriptBlock { param($cs) foreach ($c in $cs) { try { Invoke-Expression $c 2>&1 | Out-String -Width 200 } catch { \"$_\" } } }",
      "  if (-not (Wait-Job $j -Timeout $sec)) { Stop-Job $j }; $o = (Receive-Job $j 2>&1 | Out-String -Width 200) -replace \"`r\", ''; Remove-Job $j -Force",
      "  $seen = @{}; $miss = @(for ($i = 0; $i -lt $want.Count; $i++) { $w = $want[$i]; $seen[$w] = 1 + [int]$seen[$w]; if ([regex]::Matches($o, $w, 'IgnoreCase, Multiline').Count -lt $seen[$w]) { $show[$i] + $(if ($seen[$w] -gt 1) { \" (x$($seen[$w]))\" }) } })",
      "  if ($miss.Count) { Say \"[$($no)번] $t : X\" \"[$no] X\" 'Red'; $miss | ForEach-Object { Say \"      안 나온 값: $_\" \"      missing: $_\" }; Say '      ---- 실제 출력(앞 12줄)' '      ---- output (first 12 lines)'; ($o -split \"`n\" | Where-Object { $_.Trim() } | Select-Object -First 12) | ForEach-Object { Write-Host \"      $_\" }; if ($pre) { Say \"      앞 장비($pre)에서 먼저 돌린 뒤 이 장비를 다시 돌려 보세요\" \"      run it on $pre first, then here again\" }; if ($how) { Say \"      채점할 때 주의: $how\" \"      note: see [$no] in the grading sheet\" }; [void]$script:res.Add(\"$no $dev X\") }",
      "  else { Say \"[$($no)번] $t : O\" \"[$no] O\" 'Green'; [void]$script:res.Add(\"$no $dev O\") }", '}',
      "function Show-WscItem([int]$no, [string]$t, [string]$how, [string]$e) { Say \"[$($no)번] $t : △ 직접 확인: $how\" \"[$no] ? check by hand$(if ($e) { \" $e\" }) (see the grading sheet)\" 'Yellow'; [void]$script:res.Add(\"$no $dev △\") }", ''];
    for (const it of items) for (const [k, p] of it.parts.entries()) {
      if (p.expect.length && p.cmds.length) L.push(`if ($dev -eq ${q(p.dev)}) { Test-WscItem ${it.no} ${Math.max(60, p.tmo || 0)} ${q(it.title)} @(${joinPs(p.cmds).map(q).join(', ')}) @(${p.expect.map(q).join(', ')}) @(${p.expect.map(r => q(CH.human(r))).join(', ')})${before(it, k) || p.man.length ? ' ' + q(before(it, k)) : ''}${p.man.length ? ' ' + q(p.man.join(' / ')) : ''} }`);
      else if (p.man.length) L.push(`if ($dev -eq ${q(p.dev)}) { Show-WscItem ${it.no} ${q(it.title)} ${q(p.man.join(' / ') || '채점기준표를 보고 확인')}${p.en ? ' ' + q(p.en) : ''} }`);
    }
    L.push('', "Write-Host ''; Say '=== 결과 (여기부터 복사해서 화면의 채점 기록에 붙여 넣기) ===' '=== RESULT ==='", "$sum = @{ O = 0; X = 0; '△' = 0 }",
      "$res | Group-Object { ($_ -split ' ')[0..1] -join ' ' } | ForEach-Object { $v = @($_.Group | ForEach-Object { ($_ -split ' ')[2] }); $r = $(if ($v -contains 'X') { 'X' } elseif ($v -contains '△') { '△' } else { 'O' }); $sum[$r]++; \"$($_.Name) $(if ($eng -and $r -eq '△') { '?' } else { $r })\" }", "\"--- O $($sum.O) / X $($sum.X) / ? $($sum['△'])\"", '');
    return '\uFEFF' + L.join('\r\n'); // Windows PowerShell 5.1은 BOM이 있어야 한글을 바로 읽는다
  }

  // 장비가 치는 명령이 아니라 사람이 화면을 보는 번호도 목록에는 남긴다(화면에서 직접 O/X)
  function build(scriptTxt, section, title, titles) { // titles = 스크립트에 제목이 없을 때(실습·블록) 번호 순서대로
    const items = read(scriptTxt); if (titles) items.forEach((it, i) => { it.title = it.title || titles[i] || ''; });
    const list = items.map(it => ({ no: it.no, title: it.title, pts: it.pts, devs: devsOf(it), all: [...new Set(it.parts.map(p => p.dev))] }));
    if (!items.length || +section > 2 || !items.some(it => it.parts.length)) return { name: '', text: '', items: list };
    return +section === 1 ? { name: 'check.sh', text: bash(items, title), items: list } : { name: 'check.ps1', text: posh(items, title), items: list };
  }
  function parse(text) {
    const out = [];
    for (const l of String(text || '').split('\n')) {
      const m = /^\s*\[?(\d{1,3})\s*번?\]?\s+(?:([A-Za-z][\w.-]*)\s+)?(?::\s*)?([OXox○×△?])\s*$/.exec(l.replace(/\r/g, ''));
      if (m) out.push({ no: +m[1], dev: m[2] && !/^[ox]$/i.test(m[2]) ? m[2] : '', ok: /[Oo○]/.test(m[3]) ? true : /[△?]/.test(m[3]) ? null : false });
    }
    return out;
  }
  function merge(items, rows) {
    const R = {};
    for (const it of items) {
      // 같은 장비를 다시 돌려 이어 붙이면 마지막 줄을 쓴다("앞 장비에서 먼저 돌린 뒤 다시" 안내대로 한 결과가 앞의 X에 묻히지 않게)
      const mine = [...new Map(rows.filter(r => r.no === it.no).map(r => [r.dev.toLowerCase(), r])).values()]; if (!mine.length) continue;
      if (mine.some(r => r.ok === false)) { R[it.no] = false; continue; }
      if (mine.some(r => !r.dev && r.ok === true)) { R[it.no] = true; continue; }
      const okDevs = new Set(mine.filter(r => r.ok === true).map(r => r.dev.toLowerCase()));
      R[it.no] = mine.some(r => r.ok === null) || !it.devs.every(d => okDevs.has(d.toLowerCase())) ? null : true;
    }
    return R;
  }
  return { build, parse, merge, read };
});
