# vmlab 채점 수집: 채점스크립트.txt의 번호별 명령을 "# 장비:" VM 안에서 실행하고 출력을 모은다
#   powershell -ExecutionPolicy Bypass -File tools\vmlab\grade.ps1 -Plan <계획.json> [-Out <폴더>] [-Items 1,3,5]
#   결과: <Out>\채점출력.txt  (번호 · 장비 · 명령 · 출력) → /wsc-grade 로 채점
#   - "# 장비:" 줄이 없는 번호는 <계획 폴더>\채점장비.json {"3":"A-M", ...} 으로 정한다. 그래도 모르면 "수동 확인"으로 남긴다
#   - -Attempt : 결과를 2027_WSC\solutions\<과제ID>\시도-NN 에 저장
#   - 대화형 명령(kinit, passwd 등)은 입력 없이 실행되므로 실패할 수 있다 → 채점자가 출력 보고 판단
#   - 명령마다 시간 제한(-TimeoutSec, 기본 20초; 채점스크립트의 "# 시간: N" 줄 = 그 장비 부분만 N초)
#   - 번호 블록에 "# 기대: <정규식>" 줄이 있으면 출력과 대조해 O/X 판정 ("# 배점: 1.0" 선택) → <Out>\채점요약.txt
#     기대 줄이 없는 번호는 '-'(출력만 수집 — 채점기준표 보고 사람 또는 /wsc-grade가 판정)
#   - "# 자동:" 줄 = 사람 대신 도구가 하는 확인(연결표의 & 줄에서 온다). 그 번호는 맨 뒤에 돌리고, 바꾼 것은 끝나면 되돌린다. 빼려면 -NoAuto
#       장비 X · 로그온 X 도메인\사용자(자동 로그온으로 실제 로그온) · 사용자 X 도메인\사용자(그 사용자로 실행만) · 끄기 X · 켜기 X · 망 X 대역
#       $ 명령 · ~ 나와야 하는 정규식 · !~ 나오면 안 되는 정규식 · 시간 N(명령 제한 초) · 다시 N(맞을 때까지 N초 되풀이) · 뒤(되돌린 뒤에 할 일, 판정 안 함) · 남음 글(사람이 볼 것)
#       장비가 CML 장비면 telnet으로 치고, 한 줄에 " ; "로 여러 명령을 이어 적는다(설정 모드가 이어지게)
#   - "# 자동: 입력 N" 줄 = 그 장비 부분의 "# 직접 입력:" 줄을 도구가 CML 장비에 그대로 치고 N초 기다린다(링크를 내리고 다시 올리는 장애 시험) — 자리 그대로 차례에 한다
#       명령 안의 {암호} = config의 Windows 계정 암호 · {난수 001-050} = 그 사이 번호 하나(그 채점 번호 안에서는 같은 값)
param(
  [Parameter(Mandatory = $true)][string]$Plan,
  [string]$Out,
  [switch]$Attempt,
  [string[]]$Items,
  [int]$TimeoutSec = 20,
  [string]$TaskDir,
  [switch]$NoAuto
)
$ErrorActionPreference = 'Continue'
$here = $PSScriptRoot
. (Join-Path $here 'cfg.ps1'); $cfg = Get-WscConfig $here   # config.json + 이 PC의 config.local.json
$planPath = (Resolve-Path $Plan).Path
$P = Get-Content -Raw -Encoding UTF8 $planPath | ConvertFrom-Json
$taskDir = if ($TaskDir) { $TaskDir } else { Split-Path (Split-Path $planPath) }
$vmrun = $cfg.vmrun
$root = Join-Path $cfg.vmRoot $P.task
$utf8 = New-Object Text.UTF8Encoding $false
if ($Attempt) {
  # solutions\<과제ID>\시도-NN (다음 번호) — /wsc-grade 풀이 공간
  $sol = Join-Path (Split-Path (Split-Path $here)) ("solutions\" + (Split-Path $taskDir -Leaf)); $n = 1
  while (Test-Path (Join-Path $sol ("시도-{0:D2}" -f $n))) { $n++ }
  $Out = Join-Path $sol ("시도-{0:D2}" -f $n)
}
if (-not $Out) { $Out = Join-Path (Split-Path $planPath) ("채점-" + (Get-Date -Format 'yyyyMMdd-HHmm')) }
New-Item -ItemType Directory -Force $Out | Out-Null
if ($Items) { $Items = @($Items | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ }) }

function GuestOp($h, [string[]]$a) {
  $t = $cfg.templates.($h.template); $k = if ($t.account) { $t.account } else { $t.os }; $ac = $cfg.accounts.$k
  $pw = if ($ac.password) { $ac.password } else { '""' }
  # AD 도메인 과제: 도메인 Administrator 먼저(도메인 가입 후 DFS·인증서 등 도메인 권한 작업, 그룹 정책으로 로컬 Administrator가 꺼진 클라이언트) → 인증 실패면 로컬 계정
  $us = @(); $ad = Get-WscAdAdmin $P $h; if ($ad -and $cfg.templates.($h.template).os -eq 'windows') { $us += ,@($ad, $cfg.accounts.windows.password) }
  $us += ,@($ac.user, $pw)
  # vmrun이 켜져 있는 VM에 가끔 'not powered on'을 돌려준다(다른 랩이 vmrun을 동시에 쓸 때) → 몇 번 다시
  foreach ($u in $us) { for ($t = 0; $t -lt 4; $t++) { $r = & $vmrun -T ws -gu $u[0] -gp $u[1] @a 2>&1; if (($r -join "`n") -notmatch 'is not powered on') { break }; Start-Sleep 8 }; if (($r -join "`n") -notmatch '(?m)^Error: .*(user name|password|authenticat|logon|credential|parameters was invalid)') { break } }
  return (($r | ForEach-Object { "$_" }) -join "`n")
}

. (Join-Path $here 'nested.ps1')
. (Join-Path $here 'auto.ps1')     # "# 자동:" 줄(로그온·끄기·망 옮기기)

# 채점스크립트.txt → [{no, score, parts[{dev, cmds[], expect[]}]}]
#   번호 하나에 장비가 여러 대면 "# 장비: X" (또는 "## X") 줄마다 새 부분이 시작된다. "# 기대:"는 바로 앞 장비 부분에 붙는다
#   번호의 판정 = 모든 부분이 O일 때 O (기대 줄 없는 부분은 판정에서 뺌)
$scF = Get-ChildItem -LiteralPath $taskDir -Filter '채점스크립트*.txt' | Select-Object -First 1
if (-not $scF) { Write-Host "채점스크립트*.txt 없음: $taskDir" -ForegroundColor Red; exit 1 }
$lines = Get-Content -Encoding UTF8 $scF.FullName
function NewPart($d) { [pscustomobject]@{ dev = $d; cmds = @(); expect = @(); tmo = 0; man = @(); type = $null } }
$blocks = @(); $cur = $null
foreach ($l in $lines) {
  if ($l -match '^#\s*(\d+)번') { if ($cur) { $blocks += $cur }; $cur = [pscustomobject]@{ no = $Matches[1]; score = 1.0; parts = @(); auto = @() }; continue }
  if (-not $cur) { continue }
  $dv = $null
  if ($l -match '^#\s*장비\s*:\s*(.+)$') { $dv = ($Matches[1] -split '[,/ ]+')[0].Trim() }
  elseif ($l -match '^##\s+([A-Za-z][\w.-]*)\s*$') { $dv = $Matches[1] }
  if ($dv) {
    $lp = if ($cur.parts.Count) { $cur.parts[-1] } else { $null }
    if ($lp -and -not $lp.dev -and -not $lp.cmds.Count) { $lp.dev = $dv } else { $cur.parts += NewPart $dv }
    continue
  }
  if (-not $cur.parts.Count) { $cur.parts += NewPart $null }
  $pt = $cur.parts[-1]
  if ($l -match '^#\s*기대\s*:\s*(.+)$') { $pt.expect += $Matches[1].Trim(); continue }
  if ($l -match '^#\s*직접 입력\s*:\s*(.+)$') { $pt.man += $Matches[1].Trim(); continue }
  if ($l -match '^#\s*자동\s*:\s*입력\s+(\d+)\s*$') { $pt.type = [int]$Matches[1]; continue }
  if ($l -match '^#\s*자동\s*:\s*(.+)$') { $cur.auto += $Matches[1].Trim(); continue }
  if ($l -match '^#\s*배점\s*:\s*([\d.]+)') { $cur.score = [double]$Matches[1]; continue }
  if ($l -match '^#\s*시간\s*:\s*(\d+)') { $pt.tmo = [int]$Matches[1]; continue }   # 이 부분 명령의 시간 제한(초)
  if ($l -match '^\s*#' -or -not $l.Trim()) { continue }
  # 줄이 , | ` 로 끝나거나 다음 줄이 | 로 시작하면 한 명령으로 합친다 (채점지에서 줄바꿈된 명령)
  $n = $pt.cmds.Count
  if ($n -and ($pt.cmds[$n - 1] -match '[,|`]\s*$' -or $l -match '^\s*\|')) { $pt.cmds[$n - 1] = ($pt.cmds[$n - 1].TrimEnd().TrimEnd('`')) + ' ' + $l.Trim() }
  else { $pt.cmds += $l }
}
if ($cur) { $blocks += $cur }
# "# 장비:" 줄이 없는 번호는 vmlab\채점장비.json {"번호":"장비"} 로 보충 (없으면 수동 확인)
$mapF = Join-Path (Split-Path $planPath) '채점장비.json'
$map = if (Test-Path $mapF) { Get-Content -Raw -Encoding UTF8 $mapF | ConvertFrom-Json } else { $null }
foreach ($b in $blocks) {
  foreach ($pt in $b.parts) {
    if (-not $pt.dev -and $map -and $map.($b.no)) { $pt.dev = $map.($b.no) }
    # 이름이 그대로 같은 장비가 있으면 그대로(fw.skill39.net ↔ fw.worldskills.org, SERVER ↔ SERVER.KVM 구분), 없으면 첫 마디로
    if ($pt.dev -and -not ($P.hosts | Where-Object { $_.name -eq $pt.dev })) { $pt.dev = ($pt.dev -split '\.')[0] }
  }
}

$cmlF = Join-Path (Split-Path $planPath) 'cml-mgmt.json'
$cmlMgmt = if (Test-Path $cmlF) { Get-Content -Raw -Encoding UTF8 $cmlF | ConvertFrom-Json } else { $null }
# CML 장비에 telnet으로 명령 → 출력 줄들(ASA는 관리 포트가 23번뿐)
function CmlRun([string]$dev, [string]$ip, [string[]]$cmds) {
  $old = $env:PORT; if ($cmlMgmt."@$dev") { $env:PORT = '23' }
  $cmds = @($cmds | ForEach-Object { $_ -replace '(\\*)"', '$1$1\"' })   # PowerShell 5.1은 외부 프로그램에 줄 때 큰따옴표를 지운다 (show … | i "ospf 100")
  try { return @(& node (Join-Path $here 'tel.js') $ip @cmds 2>&1 | ForEach-Object { "$_" }) } finally { $env:PORT = $old }
}
function CmlIp([string]$dev) { if (-not $cmlMgmt -or -not $dev) { return $null }; $q = $cmlMgmt.PSObject.Properties | Where-Object { $_.Name -ieq $dev } | Select-Object -First 1; if ($q) { return $q.Value }; return $null }
$report = New-Object Collections.Generic.List[string]
$summary = New-Object Collections.Generic.List[object]
$report.Add("# $($P.task) 채점 출력 ($(Get-Date -Format 'yyyy-MM-dd HH:mm'))")
$report.Add("# 채점스크립트.txt 명령을 VM 안에서 실행한 결과. 판정은 채점기준표 기준으로 /wsc-grade 에서")

# Windows에서 명령마다 시간 제한을 두고 돌려 결과를 $outF에 모으는 스크립트 글
function WinScript([string[]]$cmds, [int]$tmo, [string]$outF) {
  # 새 프로필(도메인 승격 뒤 Administrator 등)에서는 첫 Receive-Job이 ScheduledJob 저장 폴더가 없다며 "The Persistence Path does not exist"로 실패 → 폴더를 먼저 만들고 Get-Job으로 미리 깨움, 그래도 실패하면 한 번 더
  $ps = @('$ProgressPreference = "SilentlyContinue"', 'try { New-Item -ItemType Directory -Force "$env:LOCALAPPDATA\Microsoft\Windows\PowerShell\ScheduledJobs" | Out-Null; Get-Job -ErrorAction SilentlyContinue | Out-Null } catch {}', '& {')
  foreach ($c in $cmds) { $q = $c.Replace("'", "''"); $ps += "'PS> $q'"; $ps += "`$j = Start-Job -ScriptBlock { Invoke-Expression '$q' 2>&1 | Out-String -Width 200 }; if (Wait-Job `$j -Timeout $tmo) { `$r = @(Receive-Job `$j 2>&1); if ((`$r | Out-String) -match 'Persistence Path does not exist') { Start-Sleep 1; `$r = @(Receive-Job `$j 2>&1) }; `$r } else { '(timeout)'; Stop-Job `$j }"; $ps += "''" }
  $ps += "} *>&1 | Out-File -Encoding utf8 '$outF'"
  return ($ps -join "`r`n")
}
# 관리자로 실행 → 결과 파일 경로. $vmn = Hyper-V 안의 VM 이름(없으면 '')
# 게스트 안의 파일 이름을 번호마다 다르게 둔다 — 같은 이름을 쓰면 VM이 바쁠 때 앞 번호의 늦은 결과가 다음 번호 칸에 들어간다(2026-12-24 2020-2 랩에서 확인)
#   .run = 시작한 표시. 결과가 없을 때 시작도 안 했으면 한 번 더 돌리고, 시작했으면 늦게 끝나는 것을 기다린다
$script:runSeq = 0
function Fetch($h, [string]$v, [string]$src, [string]$o, [string]$mark, [int]$max, [scriptblock]$start) {
  for ($n = 0; $n -lt 2; $n++) {
    $r = "$(& $start)"; $t0 = Get-Date; $lost = $r -match '(?m)^Error: ' -and $r -notmatch 'non-zero exit code'   # 연결이 끊겨 끝을 못 본 경우만 기다린다
    while ($true) {
      GuestOp $h @('copyFileFromGuestToHost', $v, $src, $o) | Out-Null; if (Test-Path -LiteralPath $o) { return }; if (-not $lost -and ((Get-Date) - $t0).TotalSeconds -gt 8) { return }
      $on = (GuestOp $h @('fileExistsInGuest', $v, $mark)) -match 'file exists'
      if (((Get-Date) - $t0).TotalSeconds -gt $(if ($on) { $max } else { 20 })) { break }; Start-Sleep 5
    }
    if ($on) { return }
  }
}
function WinRun($h, [string]$vmn, [string[]]$cmds, [int]$tmo, [string]$tag) {
  $v = Join-Path (Join-Path $root $h.name) "$($h.name).vmx"; $id = "$tag-$PID-$((++$script:runSeq))"; $g = "C:\Windows\Temp\wsc-g$id"
  $f = Join-Path $Out "_g$tag.ps1"; [IO.File]::WriteAllText($f, ("'x' | Set-Content $g.run" + [char]13 + [char]10 + (WinScript $cmds $tmo "$g.tmp") + [char]13 + [char]10 + "Move-Item -Force $g.tmp $g.out"), (New-Object Text.UTF8Encoding $true))
  $o = Join-Path $Out "_g$tag.out"; Remove-Item -LiteralPath $o -ErrorAction Ignore; $file = "$g.ps1"; $nf = ''
  if ($vmn) {
    $us = @(); $ad = Get-WscAdAdmin $P ($P.hosts | Where-Object { $_.name -eq $vmn } | Select-Object -First 1); if ($ad) { $us += $ad }; $us += 'Administrator'
    $nf = Join-Path $Out "_n$tag.ps1"; [IO.File]::WriteAllText($nf, ("'x' | Set-Content $g.run" + [char]13 + [char]10 + (NestedWrap $vmn "$g.ps1" "$g.out" $us $cfg.accounts.windows.password)), (New-Object Text.UTF8Encoding $true))
    $file = "$g-n.ps1"
  }
  Fetch $h $v "$g.out" $o "$g.run" ([Math]::Min(300, 30 + $tmo * $cmds.Count)) {
    GuestOp $h @('copyFileFromHostToGuest', $v, $f, "$g.ps1") | Out-Null
    if ($nf) { GuestOp $h @('copyFileFromHostToGuest', $v, $nf, $file) | Out-Null }
    GuestOp $h @('runProgramInGuest', $v, 'C:\Windows\System32\cmd.exe', "/c C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -ExecutionPolicy Bypass -File $file")
  }
  if ($nf) { Remove-Item $nf -ErrorAction Ignore }
  return $o
}

# 장비 하나에서 명령 실행 → @{ r = 'O'|'X'|'-'|'수동'; miss = @() }
# 리눅스 VM에서 명령들을 돌리고 출력 파일 경로를 돌려준다(명령마다 시간 제한)
function LinRun($h, [string[]]$cmds, [int]$tmo, [string]$tag) {
  $v = Join-Path (Join-Path $root $h.name) "$($h.name).vmx"; $g = "/root/wsc-g$tag-$PID-$((++$script:runSeq))"
  # 다 끝난 뒤에 .out으로 이름을 바꾼다 — 도는 중에 반만 읽지 않게
  $sh = @('#!/bin/bash', "touch $g.run", "exec > $g.tmp 2>&1", 'export LANG=C.UTF-8 PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin')
  foreach ($c in $cmds) { $q = $c.Replace("'", "'\''"); $sh += "echo '`$ $q'"; $sh += "timeout $tmo bash -c '$q' < /dev/null 2>&1; [ `$? -eq 124 ] && echo '(timeout)'"; $sh += 'echo' }
  $sh += "mv $g.tmp $g.out"
  $f = Join-Path $Out "_g$tag.sh"; [IO.File]::WriteAllText($f, ($sh -join "`n") + "`n", $utf8)
  $o = Join-Path $Out "_g$tag.out"; Remove-Item -LiteralPath $o -ErrorAction Ignore
  Fetch $h $v "$g.out" $o "$g.run" ([Math]::Min(300, 30 + $tmo * $cmds.Count)) {
    GuestOp $h @('copyFileFromHostToGuest', $v, $f, "$g.sh") | Out-Null
    GuestOp $h @('runProgramInGuest', $v, '/bin/bash', "$g.sh")
  }
  return $o
}
function RunPart($no, $pt, [int]$k) {
  $dev = $pt.dev
  $report.Add(''); $report.Add("===== $($no)번 · 장비: $(if ($dev) { $dev } else { '?' }) =====")
  if (-not $pt.cmds.Count -and ($pt.type -eq $null -or $NoAuto)) { $report.Add('(명령 없음 — 화면 확인)'); return @{ r = '화면'; miss = @() } }
  $h = $P.hosts | Where-Object { $_.name -eq $dev } | Select-Object -First 1
  # 첫 마디만 적힌 장비(fw)는 계획의 FQDN(fw.skill39.net)에서도 찾되, 같은 첫 마디가 두 대면 어느 것인지 모르므로 수동 확인으로 둔다
  if (-not $h -and $dev) { $near = @($P.hosts | Where-Object { ($_.name -split '\.')[0] -eq $dev }); if ($near.Count -eq 1) { $h = $near[0] } }
  # Hyper-V 안의 VM이면 부모 VM에서 PowerShell Direct로 실행
  $vmn = ''; if ($h -and $h.template -eq 'hyperv') { $vmn = $h.name; $h = $P.hosts | Where-Object { $_.name -eq $h.parent } | Select-Object -First 1 }
  # CML 장비(3과제): cml.js가 남긴 관리 주소로 telnet
  $mip = CmlIp $dev
  if ($pt.type -ne $null -and -not $NoAuto) {   # 사람 대신 치기: 설정을 넣고 정해진 시간만큼 기다린다
    if (-not $mip) { $report.Add("($dev 관리 주소 없음 — 직접 입력할 것)"); return @{ r = '수동'; miss = @("${dev}: 직접 입력") } }
    $o = CmlRun $dev $mip (@($pt.man) + @('end')); $o | ForEach-Object { $report.Add($_) }; Write-Host ("{0}번 ({1}) 도구가 입력 → {2}초 기다림" -f $no, $dev, $pt.type)
    if (($o -join "`n") -match '(?m)^ERR ') { return @{ r = '수동'; miss = @("${dev}: 접속 실패") } }
    Start-Sleep $pt.type; if (-not $pt.cmds.Count) { return @{ r = '함'; miss = @() } }
  }
  if ($mip) {
    $o = CmlRun $dev $mip $pt.cmds
    $txt = ($o -join "`n"); $o | ForEach-Object { $report.Add($_) }
    if ($txt -match '^ERR ') { $report.Add("(접속 실패 $mip — CML에서 랩이 START 됐는지, 관리망 bridge0 확인)") }
    # 프롬프트 줄(R1#show ...)은 빼고 대조
    $body = (($txt -split "`n") | Where-Object { $_ -notmatch '^\S+[#>]' }) -join "`n"
    Write-Host ("{0}번 ({1}, telnet {2}) collected" -f $no, $dev, $mip)
  } else {
    $v = if ($h) { Join-Path (Join-Path $root $h.name) "$($h.name).vmx" }
    if (-not $h -or -not $cfg.templates.($h.template) -or -not (Test-Path -LiteralPath $v)) {
      $report.Add("(VM 없음 — 수동 확인: 아래 명령을 $dev 에서 실행)"); $pt.cmds | ForEach-Object { $report.Add("  $ $_") }; return @{ r = '수동'; miss = @() }
    }
    $os = $cfg.templates.($h.template).os
    $tmo = if ($pt.tmo) { $pt.tmo } else { $TimeoutSec }
    if (-not $pt.tmo -and ($pt.cmds -match 'Test-NetConnection')) { $tmo = [Math]::Max($tmo, 60) }   # 첫 실행은 이름 찾기까지 20초를 넘길 때가 있다
    if (-not $pt.tmo -and ($pt.cmds -match 'Get-WindowsFeature')) { $tmo = [Math]::Max($tmo, 120) }   # 역할이 많은 서버에서 처음 부르면 20초를 넘긴다
    if ($os -eq 'linux') {
      $f = Join-Path $Out "_g$($no)-$k.sh"; $o = LinRun $h $pt.cmds $tmo "$($no)-$k"
      # 시간 초과로 끊기면 grep이 아직 못 쓴 글까지 사라진다(snmpwalk 한 번이 16초, PC가 바쁘면 20초를 넘김 — 2026-12-25 랩 603) → 안 맞을 때만 세 배로 한 번 더
      $t1 = if (Test-Path $o) { (Get-Content -Encoding UTF8 $o | Where-Object { $_ -notmatch '^\$ ' }) -join "`n" } else { '' }
      if ($t1 -match '(?m)^\(timeout\)' -and @(Get-WscMiss $pt.expect $t1).Count) { $tmo = [Math]::Max($tmo * 3, 60); $report.Add("(시간 초과 → ${tmo}초로 다시)"); $o = LinRun $h $pt.cmds $tmo "$($no)-$k" }
    } else {
      $f = Join-Path $Out "_g$($no)-$k.ps1"; $o = WinRun $h $vmn $pt.cmds $tmo "$($no)-$k"
      # 시간 초과 때문에 안 맞으면(PC가 바빠 VM이 느릴 때) 넉넉한 시간으로 한 번만 더
      $t1 = if (Test-Path $o) { (Get-Content -Encoding UTF8 $o | Where-Object { $_ -notmatch '^PS> ' }) -join "`n" } else { '' }
      if ($t1 -match '(?m)^\(timeout\)' -and @(Get-WscMiss $pt.expect $t1).Count) { $tmo = [Math]::Max($tmo * 3, 180); $report.Add("(시간 초과 → ${tmo}초로 다시)"); $o = WinRun $h $vmn $pt.cmds $tmo "$($no)-$k" }
    }
    $txt = ''
    if (Test-Path $o) { $txt = Get-Content -Raw -Encoding UTF8 $o; Get-Content -Encoding UTF8 $o | ForEach-Object { $report.Add($_) }; Remove-Item $o, $f -ErrorAction SilentlyContinue }
    else { $report.Add('(출력 회수 실패 — VM이 켜져 있고 로그인 가능한지 확인)') }
    # 명령 메아리 줄($ … / PS> …)은 빼고 대조
    $body = (($txt -split "`n") | Where-Object { $_ -notmatch '^(\$ |PS> )' }) -join "`n"
    Write-Host ("{0}번 ({1}) collected" -f $no, $dev)
  }
  if (-not $pt.expect.Count) { return @{ r = '-'; miss = @() } }
  $miss = @(Get-WscMiss $pt.expect $body); $r = if ($miss.Count) { 'X' } else { 'O' }
  $report.Add("[판정] $r" + $(if ($miss.Count) { '  (안 맞음: ' + ($miss -join ' / ') + ')' } else { '' }))
  return @{ r = $r; miss = @($miss | ForEach-Object { "${dev}: $_" }) }
}

# 로그온·끄기·망 옮기기가 든 번호는 다른 채점에 영향이 없게 맨 뒤로
if ($NoAuto) { $blocks | ForEach-Object { $_.auto = @() } }
$late = @($blocks | Where-Object { $_.auto.Count -and (-not $Items -or $Items -contains $_.no) })
if ($late.Count) { Write-Host ("자동 확인 {0}개({1}번)는 VM에 로그온하거나 끄고 켠다 — 맨 뒤에 하고 끝나면 되돌림. 빼려면 -NoAuto" -f $late.Count, (@($late | ForEach-Object { $_.no }) -join '·')) }
foreach ($b in @($blocks | Where-Object { -not $_.auto.Count }) + $late) {
  if ($Items -and $Items -notcontains $b.no) { continue }
  if (-not $b.parts.Count) { $b.parts = @(NewPart $null) }
  $rs = @(); $k = 0
  # 자동 줄이 있으면 사람이 볼 부분(명령 없는 부분)은 그것으로 대신한다
  $left = ''
  foreach ($pt in $b.parts) { $k++; if ($b.auto.Count -and -not $pt.cmds.Count -and $pt.type -eq $null) { continue }; $q = RunPart $b.no $pt $k; if ($q.r -ne '함') { $rs += $q } }
  if ($b.auto.Count) { $ar = RunAuto $b.no $b.auto; $rs += $ar.rs; $left = $ar.left }
  $judged = @($rs | Where-Object { $_.r -in 'O', 'X' })
  $r = if (@($rs | Where-Object r -eq 'X').Count) { 'X' } elseif ($judged.Count -and $judged.Count -eq $rs.Count) { 'O' } elseif (@($rs | Where-Object r -eq '수동').Count) { '수동' } elseif ($judged.Count) { 'O' } else { '-' }
  # 일부만 수동(VM 없음 등)이고 나머지가 O면 '수동'으로 남겨 사람이 확인
  if ($r -eq 'O' -and @($rs | Where-Object r -eq '수동').Count) { $r = '수동' }
  $devs = (@($b.parts | ForEach-Object { $_.dev } | Where-Object { $_ } | Select-Object -Unique) -join ',')
  if ($devs.Length -gt 24) { $devs = $devs.Substring(0, 21) + '...' }
  # 명령 없는 부분(화면 확인)만 남았으면: 자동 판정 부분이 있으면 그 결과 + 메모, 없으면 수동
  $scr = @($rs | Where-Object r -eq '화면').Count
  if ($scr -and $r -eq '-') { $r = if ($judged.Count) { 'O' } else { '수동' } }
  $note = (@($rs | ForEach-Object { $_.miss }) -join ' / '); if ($scr -and $r -ne '수동') { $note = ($note + ' (화면 확인 남음)').Trim() }
  if ($left) { $note = ($note + " (직접 볼 것: $left)").Trim() }
  $summary.Add([pscustomobject]@{ no = $b.no; dev = $devs; r = $r; score = $b.score; miss = $note })
}
$rp = Join-Path $Out '채점출력.txt'
[IO.File]::WriteAllLines($rp, $report, $utf8)
Write-Host "saved: $rp"
if ($summary.Count) {
  $summary = @($summary | Sort-Object { [int]$_.no }); $sum = New-Object Collections.Generic.List[string]
  $tot = ($summary | Measure-Object score -Sum).Sum; $got = ($summary | Where-Object r -eq 'O' | Measure-Object score -Sum).Sum; if (-not $got) { $got = 0 }
  $sum.Add("# $($P.task) 채점 요약 ($(Get-Date -Format 'yyyy-MM-dd HH:mm'))  O=맞음 X=틀림 -=판정 없음(출력만) 수동=직접 확인")
  foreach ($x in $summary) { $sum.Add(("{0,4}번  {1}  {2,-10} {3,4}점  {4}" -f $x.no, $x.r, $x.dev, $x.score, $x.miss)) }
  $sum.Add(("합계(자동 판정): {0} / {1}점   (판정 없음·수동 {2}개)" -f $got, $tot, @($summary | Where-Object { $_.r -in '-', '수동' }).Count))
  [IO.File]::WriteAllLines((Join-Path $Out '채점요약.txt'), $sum, $utf8)
  Write-Host ''
  foreach ($l in $sum) { $c = if ($l -match '번  O') { 'Green' } elseif ($l -match '번  X') { 'Red' } else { 'Gray' }; Write-Host $l -ForegroundColor $c }
}
