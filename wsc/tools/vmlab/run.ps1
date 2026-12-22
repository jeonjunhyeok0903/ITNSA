# 2027 WSC 풀이 랩 실행기 — 폴더에 과제지·모범답안·채점스크립트(·채점기준표)를 넣고 과제풀이.bat 실행
#   powershell -File tools\vmlab\run.ps1 -Dir <폴더> [-Do "4;G;Q"] [-NoGui] [-Yes]
#   메뉴: 숫자 N = 요구사항 1~N 자동 구성 / 1,3 또는 2-4 = 고른 것만 / 0 = 주소만(처음부터 풀기)
#         V VM 복제·VMnet(LAN 세그먼트) 연결·부팅만(호스트명·IP도 직접)
#         G 채점  R 풀이 시작으로 되돌리기  S 끄기  T 켜기·NIC 다시 연결  D 랩 삭제  Q 끝
#   -Do : 메뉴 입력을 ; 로 이어서 미리 줌(시험·자동화용)   -Yes : 확인 질문에 모두 Y
param(
  [string]$Dir = (Get-Location).Path,
  [string]$Do,
  [switch]$NoGui,
  [switch]$Yes
)
$ErrorActionPreference = 'Continue'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8; $OutputEncoding = [Text.Encoding]::UTF8 } catch {}
$here = $PSScriptRoot
# pdftotext(과제지 PDF 읽기)는 보통 Git for Windows 안에만 있어 cmd(과제풀이.bat)의 PATH에는 없다 → 있는 곳을 찾아 PATH 앞에 붙임
if (-not (Get-Command pdftotext -ErrorAction SilentlyContinue)) {
  $pd = @("$env:ProgramFiles\Git\ucrt64\bin", "$env:ProgramFiles\Git\mingw64\bin", "${env:ProgramFiles(x86)}\Git\mingw64\bin", "$env:LOCALAPPDATA\Programs\Git\ucrt64\bin", "$env:LOCALAPPDATA\Programs\Git\mingw64\bin", 'C:\poppler\Library\bin', 'C:\xpdf\bin64') |
    Where-Object { $_ -and (Test-Path -LiteralPath (Join-Path $_ 'pdftotext.exe')) } | Select-Object -First 1
  if ($pd) { $env:Path = "$pd;$env:Path" } else { Write-Host '⚠ pdftotext를 찾지 못했습니다 — 과제지가 PDF면 읽을 수 없습니다(과제지.md를 넣거나 Git for Windows 설치).' -ForegroundColor Yellow }
}
$Dir = (Resolve-Path -LiteralPath $Dir.TrimEnd('\', '.', ' ')).Path
. (Join-Path $here 'cfg.ps1'); $cfg = Get-WscConfig $here   # config.json + 이 PC의 config.local.json
$lab = Join-Path $Dir '랩'; New-Item -ItemType Directory -Force $lab | Out-Null
$planF = Join-Path $lab '계획.json'; $stateF = Join-Path $lab '상태.json'
$utf8 = New-Object Text.UTF8Encoding $false
$queue = New-Object Collections.Generic.Queue[string]; if ($Do) { $Do -split ';' | ForEach-Object { $queue.Enqueue($_.Trim()) } }

function Ask($prompt) { if ($queue.Count) { $a = $queue.Dequeue(); Write-Host "$prompt$a"; return $a }; if ($Do) { return 'Q' }; return (Read-Host $prompt) }
function Confirm($q) { if ($Yes) { Write-Host "$q [Y/n] Y"; return $true }; $a = Ask "$q [Y/n] "; return (-not $a -or $a -match '^[yY]') }
# 랩을 지우는 질문은 엔터(빈 입력)를 '아니오'로 — 엔터 두 번에 랩이 지워지지 않게
function ConfirmNo($q) { if ($Yes) { Write-Host "$q [y/N] y"; return $true }; $a = Ask "$q [y/N] "; return ($a -match '^[yY]') }
function Ps1($name, [object[]]$a) { $a = @($a | Where-Object { $null -ne $_ -and "$_" -ne '' }); & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $here $name) @a | Out-Host; return $LASTEXITCODE }
function NodeOut([string[]]$a) { $o = & node.exe @a; return ($o -join "`n") }
function Head($t) { Write-Host ''; Write-Host ("── {0} " -f $t).PadRight(60, '─') -ForegroundColor Cyan }

# ── 1. 폴더 읽기 ──
$leaf = Split-Path $Dir -Leaf
$md5 = [Security.Cryptography.MD5]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($Dir.ToLower()))
$asc = (($leaf -replace '[^A-Za-z0-9-]', '') -replace '^-+|-+$', ''); if ($asc.Length -gt 10) { $asc = $asc.Substring(0, 10) }
$id = $(if ($asc.Length -ge 3) { $asc } else { 'lab' + $asc }) + '-' + (($md5[0..2] | ForEach-Object { $_.ToString('x2') }) -join '')
$info = NodeOut @((Join-Path $here 'info.js'), $Dir) | ConvertFrom-Json
if (-not $info.files.paper) { Write-Host "과제지(과제지*.md / *.pdf)를 찾지 못했습니다: $Dir" -ForegroundColor Red; Ask '엔터를 누르면 닫힙니다' | Out-Null; exit 1 }
$sec = [int]$info.section
if (-not $sec) { $a = Ask '과제 번호를 알 수 없습니다. 몇 과제입니까? (1~4) '; $sec = [int]$a }

# 계획(1·2·3과제 VM): 처음 한 번 만들고, 이후엔 고쳐 쓴 계획.json을 그대로 쓴다
$P = $null
if ($sec -le 3) {
  if (-not (Test-Path $planF)) { & node (Join-Path $here 'plan.js') $Dir --id $id --section $sec --out $planF | Out-Host }
  if (Test-Path $planF) { $P = Get-Content -Raw -Encoding UTF8 $planF | ConvertFrom-Json; $id = $P.task }
}
$hostNames = if ($P) { @($P.hosts | ForEach-Object { $_.name }) } else { @() }
if ($hostNames.Count) { $info = NodeOut @((Join-Path $here 'info.js'), $Dir, '--hosts', ($hostNames -join ',')) | ConvertFrom-Json }
$items = @($info.items)
$vmHosts = if ($P) { @($P.hosts | Where-Object { $cfg.templates.($_.template) }) } else { @() }
$netHosts = if ($P) { @($P.hosts | Where-Object { -not $cfg.templates.($_.template) -and $_.template -ne 'hyperv' }) } else { @() }
$hvHosts = if ($P) { @($P.hosts | Where-Object { $_.template -eq 'hyperv' }) } else { @() }   # 다른 VM의 Hyper-V 안에 만드는 VM

function LoadState { if (Test-Path $stateF) { $s = Get-Content -Raw -Encoding UTF8 $stateF | ConvertFrom-Json; return @{ applied = @($s.applied | ForEach-Object { [int]$_ }); built = [bool]$s.built } }; return @{ applied = @(); built = $false } }
function SaveState($st) { [IO.File]::WriteAllText($stateF, (@{ applied = @($st.applied); built = $st.built; time = (Get-Date -Format s) } | ConvertTo-Json), $utf8) }
function VmExists { foreach ($h in $vmHosts) { if (Test-Path -LiteralPath (Join-Path $cfg.vmRoot "$id\$($h.name)\$($h.name).vmx")) { return $true } }; return $false }

function ShowMenu {
  $st = LoadState
  if (-not $Do) { Clear-Host -ErrorAction SilentlyContinue }
  Write-Host '══════════ 2027 WSC 풀이 랩 ══════════' -ForegroundColor Cyan
  Write-Host ("폴더 : {0}" -f $Dir)
  $nm = @{ 1 = 'Linux'; 2 = 'Windows'; 3 = 'Network'; 4 = 'Secret Challenges' }
  Write-Host ("과제 : 제{0}과제 ({1})   랩 ID: {2}" -f $sec, $nm[$sec], $id)
  $f = $info.files
  Write-Host ("파일 : 과제지 {0} · 모범답안 {1} · 채점스크립트 {2} · 채점기준표 {3}{4}" -f $(if ($f.paper) { "✓($($f.paper))" } else { '✗' }), $(if ($f.answer) { '✓' } else { '✗(자동 구성 불가 — 주소만)' }), $(if ($f.script) { '✓' } elseif ($f.pkt -like '*.pka') { '-(.pka 안의 채점 항목 사용)' } else { '✗(채점 불가)' }), $(if ($f.criteria) { '✓' } else { '-' }), $(if ($f.yaml) { " · CML $($f.yaml)" } elseif ($f.pkt) { " · PT $($f.pkt)" } else { '' }))
  if ($vmHosts.Count) {
    $mem = ($vmHosts | ForEach-Object { if ($_.hv) { $_.hv.memGB } else { $cfg.templates.($_.template).memGB } } | Measure-Object -Sum).Sum
    Write-Host ("VM   : {0}  (메모리 약 {1}GB){2}" -f (($vmHosts | ForEach-Object { $_.name }) -join ', '), $mem, $(if (VmExists) { '  — 만들어져 있음' } else { '' }))
  }
  if ($hvHosts.Count) { Write-Host ("       {0}  ({1}의 Hyper-V 안에 만듦 — Hyper-V 요구사항을 적용하면 생김)" -f (($hvHosts | ForEach-Object { $_.name }) -join ', '), $hvHosts[0].parent) }
  if ($netHosts.Count) { Write-Host ("장비 : {0}  ({1})" -f (($netHosts | ForEach-Object { $_.name }) -join ', '), $(if ($sec -eq 3) { 'CML' } else { 'Packet Tracer' })) }
  $miss = @($info.extra).Count
  if ($miss) { Write-Host ("⚠ 모범답안 절 {0}개를 못 읽음(과제지 요구사항과 짝이 안 맞아 적용되지 않음): {1}" -f $miss, ((@($info.extra) | ForEach-Object { $_.title }) -join ', ')) -ForegroundColor Yellow }
  Write-Host ''
  Write-Host '준비' -ForegroundColor Cyan
  if ($vmHosts.Count) { Write-Host ("  [V] VM 복제 · VMnet(LAN 세그먼트 {0}개) 연결 · 부팅만" -f @($P.segments).Count) }
  Write-Host ("  [0] 기본 — {0}호스트명·IP{1}" -f $(if ($vmHosts.Count) { 'V + ' } else { '' }), $(if (@($info.base.steps).Count) { " + 기본 구성 단계 $(@($info.base.steps).Count)개" } else { '' }))
  Write-Host ''
  Write-Host '요구사항 (과제지 "2. 과제 요구사항")' -ForegroundColor Cyan
  $grp = $null
  foreach ($it in $items) {
    # 제목 끝 "(장비/분류)"를 묶음 제목으로: "가. DNS 서비스 (dc1)" → ── dc1 ── / [1] 가. DNS 서비스
    $t = [string]$it.title; $g = ''
    if ($t -match '^(.*\S)\s*\(([^()]+)\)\s*$') { $t = $Matches[1]; $g = $Matches[2] }
    if ($g -and $g -ne $grp) { Write-Host ("  ── {0} ──" -f $g) -ForegroundColor DarkCyan }; $grp = $g
    $n = @($it.steps).Count; $man = @($it.steps | Where-Object type -eq 'manual').Count
    # 못 읽은 모범답안 절이 하나라도 있으면 "적용됨"이라고 하지 않는다(일부만 적용됐을 수 있음) — 복합 과제 "## 가-1." 헤딩 버그(2026-12-13)로 넣음
    $mark = if ($st.applied -contains [int]$it.n) { if ($miss) { "  △ 적용 시도 — 모범답안 절 $miss개 빠짐" } else { '  ✓ 적용됨' } } else { '' }
    $c = if ($mark -and $miss) { 'Yellow' } elseif ($mark) { 'Green' } elseif ($n -eq 0) { 'DarkGray' } else { 'Gray' }
    Write-Host ("  [{0}] {1}  (단계 {2}{3}){4}" -f $it.n, $t, $n, $(if ($man) { ", 수동 $man" } else { '' }), $mark) -ForegroundColor $c
  }
  Write-Host ''
  Write-Host ('입력: N = 1~N까지 자동 구성 · 1,3 / 2-4 = 고른 것만 · 0 = 주소만{0}' -f $(if ($vmHosts.Count) { ' · V = VM 복제·VMnet만' } else { '' })) -ForegroundColor White
  if ($sec -eq 4) { Write-Host '      G 채점(저장한 .pkt/.pka) · Q 끝' -ForegroundColor White }
  else { Write-Host ('      G 채점 · R 풀이 시작으로 되돌리기 · S 끄기 · T 켜기/NIC 재연결 · D 랩 삭제{0} · Q 끝' -f $(if ($sec -eq 3) { ' · P 부팅 후 남은 설정 넣기(CML)' } else { '' })) -ForegroundColor White }
}

function ParseSel($a) {
  $a = $a.Trim(); $max = $items.Count
  if ($a -match '^\d+$') { $n = [int]$a; if ($n -gt $max) { $n = $max }; if ($n -le 0) { return , @() }; return , @(1..$n) }
  $out = @()
  foreach ($p in ($a -split '[,\s]+' | Where-Object { $_ })) {
    if ($p -match '^(\d+)-(\d+)$') { $out += [int]$Matches[1]..[int]$Matches[2] } elseif ($p -match '^\d+$') { $out += [int]$p } else { return $null }
  }
  return , @($out | Where-Object { $_ -ge 1 -and $_ -le $max } | Sort-Object -Unique)
}

function StepsFor([int[]]$sel, [bool]$withBase) {
  $s = @(); if ($withBase) { $s += @($info.base.steps) }
  foreach ($n in $sel) { $it = $items | Where-Object { [int]$_.n -eq $n }; $s += @($it.steps) }
  $s = @($s | Where-Object { $_ })
  if ($s.Count -and -not @($s | Where-Object { $null -eq $_.ord }).Count) { $s = @($s | Sort-Object { [double]$_.ord }) }   # 2과제: 모범답안의 작업 순서대로(info.js)
  return , $s
}

function Build([int[]]$sel) {
  $st = LoadState
  if (-not $vmHosts.Count) {
    # VM 없는 3과제: 토폴로지 파일만 다시 만든다(고른 요구사항 전체)
    NetBuild $sel; $st.applied = @($sel); $st.built = $true; SaveState $st
    Write-Host ''; Write-Host '가져와 START → (설정이 4KB를 넘으면 P) → 풀고 G(채점).' -ForegroundColor Green; return
  }
  $exists = VmExists
  $fresh = -not $exists -or -not $st.built
  if ($exists -and $st.built) {
    $drop = @($st.applied | Where-Object { $sel -notcontains $_ })
    if ($drop.Count) {
      if (-not (ConfirmNo ("이미 적용된 요구사항 {0} 을(를) 빼려면 랩을 지우고 새로 만들어야 합니다. 진행할까요?" -f ($drop -join ',')))) { return }
      Ps1 'lab.ps1' @('-Plan', $planF, '-Destroy') | Out-Null; $fresh = $true; $st = @{ applied = @(); built = $false }; SaveState $st
    } else {
      if (-not (Confirm "'풀이 시작' 스냅샷으로 되돌린 뒤 추가 적용합니다 (그 뒤에 직접 한 작업은 사라짐). 진행할까요?")) { return }
      Ps1 'lab.ps1' @('-Plan', $planF, '-Revert', $(if ($NoGui) { '-NoGui' })) | Out-Null
    }
  }
  $new = @($sel | Where-Object { $st.applied -notcontains $_ })
  if ($fresh) {
    Head 'VM 복제 · 부팅 · 호스트명/IP · 기본 설정'
    $a = @('-Plan', $planF, '-Level', '2', '-NoSnapshot'); if ($NoGui) { $a += '-NoGui' }
    Ps1 'lab.ps1' $a | Out-Null
  }
  $steps = StepsFor $new $fresh
  $vmSteps = @($steps | Where-Object { $_.type -notin 'ios', 'pt' })
  $iosSteps = @($steps | Where-Object { $_.type -in 'ios', 'pt' })
  if ($vmSteps.Count) {
    Head ("모범답안 적용: 요구사항 {0}" -f $(if ($new.Count) { $new -join ',' } else { '기본' }))
    $sf = Join-Path $lab '단계.json'; [IO.File]::WriteAllText($sf, (ConvertTo-Json -InputObject @($vmSteps) -Depth 5), $utf8)
    Ps1 'apply.ps1' @('-Plan', $planF, '-Steps', $sf, $(if ($NoGui) { '-NoGui' })) | Out-Null
  }
  if ($iosSteps.Count -or ($sec -eq 3 -and $netHosts.Count)) { NetBuild $sel }
  if ($vmHosts.Count) { Head "'풀이 시작' 스냅샷"; Ps1 'lab.ps1' @('-Plan', $planF, '-SnapshotOnly') | Out-Null }
  $st.applied = @(@($st.applied) + $new | Sort-Object -Unique); $st.built = $true; SaveState $st
  # 적용한 요구사항의 채점 번호로 바로 확인
  $g = @(); foreach ($n in $sel) { $g += @(($items | Where-Object { [int]$_.n -eq $n }).grades) }
  if ($g.Count -and $info.files.script -and $vmHosts.Count) {
    Head ("확인 채점 (채점 번호 {0})" -f (($g | Sort-Object { [int]$_ } -Unique) -join ','))
    Ps1 'grade.ps1' @('-Plan', $planF, '-TaskDir', $Dir, '-Items', (($g | Sort-Object -Unique) -join ','), '-Out', (Join-Path $lab ('확인-' + (Get-Date -Format 'MMdd-HHmm')))) | Out-Null
  }
  if (@($info.extra).Count) { Write-Host ("⚠ 모범답안 절 {0}개는 못 읽어서 적용하지 않았습니다: {1}" -f @($info.extra).Count, ((@($info.extra) | ForEach-Object { $_.title }) -join ', ')) -ForegroundColor Yellow }
  Write-Host ''; Write-Host '구성 끝. VM에서 이어서 풀고, 다 풀면 G(채점).' -ForegroundColor Green
}

# 3과제 네트워크 장비(CML) / 4과제(Packet Tracer): 고른 요구사항까지의 설정을 넣은 토폴로지 파일을 만든다 — 가져오기·열기는 사용자가
function NetBuild([int[]]$sel) {
  $sf = Join-Path $lab '단계-장비.json'
  $all = StepsFor $sel $true   # 변수에 받아야 배열이 한 겹 풀린다
  [IO.File]::WriteAllText($sf, (ConvertTo-Json -InputObject @($all | Where-Object { $_.type -in 'ios', 'pt' }) -Depth 5), $utf8)
  if ($sec -eq 3) {
    Head 'CML 토폴로지 만들기'
    $out = Join-Path $lab "$id.yaml"
    $na = @((Join-Path $here 'cml.js'), 'build', '--plan', $planF, '--steps', $sf, '--out', $out); if ($info.files.yaml) { $na += '--base'; $na += (Join-Path $Dir $info.files.yaml) }
    & node @na | Out-Host
    if (Test-Path $out) { Write-Host "→ CML 웹(Dashboard → IMPORT)에서 이 파일을 가져와 START 하세요:`n   $out" -ForegroundColor Yellow }
  } else {
    Head 'Packet Tracer 파일 만들기'
    if (-not $info.files.pkt) { Write-Host '기준 .pkt/.pka 파일(토폴로지)이 폴더에 없습니다.' -ForegroundColor Red; return }
    $out = Join-Path $lab ($id + [IO.Path]::GetExtension($info.files.pkt).ToLower())
    & node (Join-Path $here 'pt.js') build --base (Join-Path $Dir $info.files.pkt) --steps $sf --out $out | Out-Host
    if (Test-Path $out) { Write-Host "→ Packet Tracer로 여세요:`n   $out" -ForegroundColor Yellow }
    foreach ($m in @($all | Where-Object { $_.type -eq 'manual' })) { Write-Host ("  - 직접 할 것 [{0}] {1}: {2}" -f $m.title, $m.host, $m.text) -ForegroundColor Yellow }
  }
}

function Grade {
  $sol = Join-Path $Dir '채점'; $n = 1; while (Test-Path (Join-Path $sol ("시도-{0:D2}" -f $n))) { $n++ }
  $out = Join-Path $sol ("시도-{0:D2}" -f $n)
  if ($sec -eq 4) {
    Head 'Packet Tracer 채점'
    $f = Ask '채점할 .pkt/.pka 파일 경로 (엔터 = 랩 폴더의 파일): '
    if (-not $f) { $f = Join-Path $lab ($id + $(if ($info.files.pkt) { [IO.Path]::GetExtension($info.files.pkt).ToLower() } else { '.pkt' })) }
    $ga = @('grade', '--pkt', $f.Trim('"'), '--out', $out); if ($info.files.script) { $ga += '--script'; $ga += (Join-Path $Dir $info.files.script) }
    & node (Join-Path $here 'pt.js') @ga | Out-Host
    return
  }
  Head ("채점 → {0}" -f $out)
  Ps1 'grade.ps1' @('-Plan', $planF, '-TaskDir', $Dir, '-Out', $out) | Out-Null
  Write-Host "결과: $out\채점출력.txt (요약: 채점요약.txt)" -ForegroundColor Green
}

# ── 2. 메뉴 ──
while ($true) {
  ShowMenu
  $a = Ask '선택> '
  if ($null -eq $a) { break }
  switch -Regex ($a.Trim()) {
    '^[qQ]$' { exit 0 }
    '^[gG]$' { if (-not $info.files.script -and -not ($sec -eq 4 -and $info.files.pkt -like '*.pka')) { Write-Host '채점스크립트가 없습니다.' -ForegroundColor Red } else { Grade }; Ask '엔터 → 메뉴' | Out-Null; continue }
    '^[rR]$' { if (Confirm "'풀이 시작' 스냅샷으로 되돌립니다 (직접 한 작업은 사라짐)") { Ps1 'lab.ps1' @('-Plan', $planF, '-Revert', $(if ($NoGui) { '-NoGui' })) | Out-Null }; continue }
    '^[sS]$' { Ps1 'lab.ps1' @('-Plan', $planF, '-Stop') | Out-Null; continue }
    '^[pP]$' { if ($sec -eq 3) { & node (Join-Path $here 'cml.js') push --dir $lab | Out-Host; Ask '엔터 → 메뉴' | Out-Null }; continue }
    '^[tT]$' {
      foreach ($h in $vmHosts) { $v = Join-Path $cfg.vmRoot "$id\$($h.name)\$($h.name).vmx"; if (Test-Path -LiteralPath $v) { & $cfg.vmrun -T ws start $v $(if ($NoGui) { 'nogui' } else { 'gui' }) | Out-Null } }
      Start-Sleep 15; Ps1 'lab.ps1' @('-Plan', $planF, '-Reconnect') | Out-Null; continue
    }
    '^[vV]$' {
      if (-not $vmHosts.Count) { Write-Host '이 과제에는 만들 VM이 없습니다.' -ForegroundColor Red; Start-Sleep 1; continue }
      $st = LoadState
      if ((VmExists) -and $st.built -and -not (ConfirmNo '이미 구성된 랩이 있습니다. 지우고 VM 복제·VMnet만 다시 할까요?')) { continue }
      if ((VmExists) -and $st.built) { Ps1 'lab.ps1' @('-Plan', $planF, '-Destroy') | Out-Null }
      Head 'VM 복제 · VMnet(LAN 세그먼트) 연결 · 부팅'
      Ps1 'lab.ps1' @('-Plan', $planF, '-Level', '0', $(if ($NoGui) { '-NoGui' })) | Out-Null
      SaveState @{ applied = @(); built = $false }
      Write-Host ''; Write-Host 'VM이 켜졌습니다. 호스트명·IP부터 직접 풀거나, 메뉴에서 0/N을 고르면 이어서 자동 구성합니다.' -ForegroundColor Green
      Ask '엔터 → 메뉴' | Out-Null; continue
    }
    '^$' { continue }   # 엔터만 누르면 메뉴를 다시 보여 줌(아무것도 하지 않음)
    '^[dD]$' { if (ConfirmNo '이 랩의 VM을 모두 삭제합니다 (템플릿은 그대로)') { Ps1 'lab.ps1' @('-Plan', $planF, '-Destroy') | Out-Null; SaveState @{ applied = @(); built = $false } }; continue }
    default {
      $sel = ParseSel $a
      if ($null -eq $sel) { Write-Host '알 수 없는 입력' -ForegroundColor Red; Start-Sleep 1; continue }
      if (-not $P -and $sec -le 3) { Write-Host '계획.json을 만들지 못해 구성할 수 없습니다(과제지 구성표 확인).' -ForegroundColor Red; Ask '엔터 → 메뉴' | Out-Null; continue }
      if ($sec -eq 4) { NetBuild $sel; $st = LoadState; $st.applied = @($sel); $st.built = $true; SaveState $st }
      else { Build $sel }
      Ask '엔터 → 메뉴' | Out-Null
    }
  }
}
