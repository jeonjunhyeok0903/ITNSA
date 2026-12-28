# 모범답안 단계 적용 (vmrun 게스트 작업만 사용)
#   powershell -File tools\vmlab\apply.ps1 -Plan <계획.json> -Steps <단계.json> [-Log <파일>]
#   단계.json = [{sec, title, host, type: sh|ps|file|reboot|manual, text, path}]  (run.ps1이 고른 절만 넘김)
#   지급 재료: -Give <폴더>(없으면 과제 폴더의 '지급 재료' — CLI 패키지가 부록의 지급 파일을 씀, 설치 파일(msi 등)은 사람이 넣음) 안의 파일을,
#   그 이름을 C:\…\<이름>으로 쓰는 Windows 단계 앞에 그 VM의 같은 경로로 복사(처음 나온 경로, VM마다 한 번)
param(
  [Parameter(Mandatory = $true)][string]$Plan,
  [Parameter(Mandatory = $true)][string]$Steps,
  [string]$Log,
  [string]$Give,
  [switch]$NoGui
)
$ErrorActionPreference = 'Continue'
$here = $PSScriptRoot
. (Join-Path $here 'cfg.ps1'); $cfg = Get-WscConfig $here   # config.json + 이 PC의 config.local.json
$P = Get-Content -Raw -Encoding UTF8 $Plan | ConvertFrom-Json
# PS 5.1의 ConvertFrom-Json은 JSON 배열을 한 덩어리로 넘긴다 → 풀어서 한 단계씩
$all = @((Get-Content -Raw -Encoding UTF8 $Steps | ConvertFrom-Json) | ForEach-Object { $_ })
$vmrun = $cfg.vmrun; $root = Join-Path $cfg.vmRoot $P.task
$utf8 = New-Object Text.UTF8Encoding $false
$sameName = @{}
$noDc = @{}   # VPN을 걸어야 DC가 보이는 장비 — 도메인 계정으로는 접속할 수 없다(2020-2 REMCLIENT) → 로컬 계정만 쓴다. 가입 뒤 첫 부팅은 DC를 찾느라 로그온 한 번에 70초씩 걸려 응답까지 15분쯤 걸린다(사람은 로그인 화면까지 2~3분)
$tmp = Join-Path (Split-Path $Plan) 'guest'; New-Item -ItemType Directory -Force $tmp | Out-Null
if (-not $Give) { $Give = Join-Path (Split-Path (Split-Path $Plan)) '지급 재료' }
$gives = @(if (Test-Path -LiteralPath $Give) { Get-ChildItem -LiteralPath $Give -File }); $given = @{}
if (-not $Log) { $Log = Join-Path (Split-Path $Plan) 'apply.log' }

function Say($m, $c = 'Gray') { Write-Host $m -ForegroundColor $c; $x = "[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $m; for ($n = 0; $n -lt 10; $n++) { try { Add-Content -LiteralPath $Log -Value $x -Encoding UTF8 -ErrorAction Stop; break } catch { Start-Sleep -Milliseconds 200 } } }   # 다른 창이 apply.log를 열어 보고 있으면 잠깐 못 쓴다 → 2초까지 다시 써 본다
function VR { param([string[]]$a) $r = & $vmrun -T ws @a 2>&1; return (($r | ForEach-Object { "$_" }) -join "`n") }
# 재부팅: 게스트가 "다시 시작하는 중"에서 멈추면 vmrun도 끝없이 기다린다(2026-12-23 Win11) → 6분 안에 안 끝나면 강제로
function ResetVm([string]$v) {
  $p = Start-Process -FilePath $vmrun -ArgumentList "-T ws reset `"$v`" soft" -PassThru -WindowStyle Hidden
  if (-not $p.WaitForExit(360000)) { Say '  … 6분째 재부팅이 안 끝나 강제로 다시 켬' 'Yellow'; VR @('reset', $v, 'hard') | Out-Null; if (-not $p.WaitForExit(20000)) { try { $p.Kill() } catch { } } }
}
function VmxOf($h) { Join-Path (Join-Path $root $h.name) ("{0}.vmx" -f $h.name) }
function Acct($h) { $t = $cfg.templates.($h.template); $k = if ($t.account) { $t.account } else { $t.os }; $cfg.accounts.$k }
function G($h, [string[]]$a) {
  $ac = Acct $h
  # AD 도메인 과제: 도메인 Administrator 먼저(도메인 가입 후 DFS·인증서 등 도메인 권한 작업, 그룹 정책으로 로컬 Administrator가 꺼진 클라이언트) → 인증 실패면 로컬 계정
  $us = @(); $ad = if (-not $noDc[$h.name]) { Get-WscAdAdmin $P $h }; if ($ad -and $cfg.templates.($h.template).os -eq 'windows') { $us += ,@($ad, $cfg.accounts.windows.password) }
  $us += ,@($ac.user, $ac.password)
  # vmrun이 켜져 있는 VM에 가끔 'not powered on'을 돌려준다(다른 랩이 vmrun을 동시에 쓸 때) → 몇 번 다시
  # 컴퓨터 계정이 DC에 아직 복제되지 않았으면 도메인 계정이 'Unknown error'로 실패한다 → 이 계정으로 파일 확인도 안 되면 로컬 계정으로(명령을 두 번 실행하지 않게 확인부터)
  if ($us.Count -gt 1 -and $a[0] -eq 'runProgramInGuest') { $p = & $vmrun -T ws -gu $us[0][0] -gp $us[0][1] fileExistsInGuest $a[1] 'C:\Windows\System32\cmd.exe' 2>&1; if (($p -join "`n") -match 'Unknown error') { $us = @(,$us[1]) } }
  foreach ($u in $us) { for ($t = 0; $t -lt 4; $t++) { $r = & $vmrun -T ws -gu $u[0] -gp $u[1] @a 2>&1; if (($r -join "`n") -notmatch 'is not powered on') { break }; Start-Sleep 8 }; if (($r -join "`n") -notmatch '(?m)^Error: .*(user name|password|authenticat|logon|credential|parameters was invalid)' -and -not ($a[0] -ne 'runProgramInGuest' -and ($r -join "`n") -match '(?m)^Error: Unknown error')) { break } }
  return (($r | ForEach-Object { "$_" }) -join "`n") }
# 도메인 승격 뒤 첫 재부팅에서 화면은 떴는데 로그인이 끝없이 멈출 때가 있다(2026-12-25, 20분을 기다려도 그대로 — 한 번 더 켜면 바로 풀림)
function WaitBoot($h, $v) { $w = WaitGuest $h 900; if ($w -lt 0) { Say ("  … {0}: 로그인이 멈춰 한 번 더 켭니다" -f $h.name) 'Yellow'; ResetVm $v; Start-Sleep 45; $w = WaitGuest $h 900 }; return $w }
function WaitGuest($h, [int]$timeout = 900) {
  $v = VmxOf $h; $t0 = Get-Date; $probe = if ($cfg.templates.($h.template).os -eq 'linux') { '/etc/hostname' } else { 'C:\Windows\System32\cmd.exe' }
  while (((Get-Date) - $t0).TotalSeconds -lt $timeout) { if ((G $h @('fileExistsInGuest', $v, $probe)) -match 'exists') { return [int]((Get-Date) - $t0).TotalSeconds }; Start-Sleep 10 }
  return -1
}
function ConnectNics($h) { $v = VmxOf $h; for ($i = 0; $i -lt @($h.nics).Count; $i++) { if ($h.nics[$i].segment -or $h.nics[$i].vnet) { VR @('connectNamedDevice', $v, "ethernet$i") | Out-Null } } }

. (Join-Path $here 'nested.ps1')
# Hyper-V 안의 VM: 부모 VM에서 래퍼를 돌린다
function NestedRun($g, $v, [string]$vmn, [string]$scr, [string]$outF) {
  $us = @(); $ad = Get-WscAdAdmin $P ($P.hosts | Where-Object { $_.name -eq $vmn } | Select-Object -First 1); if ($ad) { $us += $ad }; $us += 'Administrator'
  $f = Join-Path $tmp 'nested.ps1'; [IO.File]::WriteAllText($f, (NestedWrap $vmn $scr $outF $us $cfg.accounts.windows.password), (New-Object Text.UTF8Encoding $true))
  G $g @('copyFileFromHostToGuest', $v, $f, 'C:\Windows\Temp\wsc-nested.ps1') | Out-Null
  G $g @('runProgramInGuest', $v, 'C:\Windows\System32\cmd.exe', '/c C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\Windows\Temp\wsc-nested.ps1') | Out-Null
}
# Hyper-V 설치가 끝난 장비(hv): CPU를 1개 → hv.cpu개 (설치 전에 늘리면 부팅 때 멈춘다 — lab.ps1 주석)
function GrowCpu($h, $v) {
  $q = if ($h.hv) { $h.hv } else { $h.vhv }
  if (-not $q -or [IO.File]::ReadAllText($v) -notmatch '(?m)^numvcpus = "1"') { return }
  if ((G $h @('fileExistsInGuest', $v, 'C:\Windows\System32\vmms.exe')) -notmatch 'exists') { return }
  if (Stop-WscVm $vmrun $v) { Say ("  ! {0}: 끄기에 답이 없어 강제로 끔" -f $h.name) 'Yellow' }; Start-Sleep 5
  $t = [IO.File]::ReadAllText($v, $utf8) -replace '(?m)^(numvcpus|cpuid\.coresPerSocket) = "\d+"', ('$1 = "' + [int]$q.cpu + '"'); [IO.File]::WriteAllText($v, $t, $utf8)
  VR @('start', $v, $(if ($NoGui) { 'nogui' } else { 'gui' })) | Out-Null; Start-Sleep 30; WaitGuest $h 900 | Out-Null; ConnectNics $h
  Say ("  ⚙ {0}: Hyper-V 설치됨 → CPU {1}개" -f $h.name, $q.cpu)
}

# 과제지 "다. 지급 재료"가 말하는 파일 가운데 '지급 재료' 폴더에 없는 것을 먼저 알린다(없으면 그 파일을 쓰는 단계가 통째로 틀린다 — 2026-12-25, 사용자 CSV)
$sheet = Join-Path (Split-Path (Split-Path $Plan)) '과제지.md'
if ((Test-Path -LiteralPath $sheet) -and (Get-Content -Raw -Encoding UTF8 -LiteralPath $sheet) -match '(?ms)^###\s*다\.\s*지급 재료(.*?)^###') {
  $need = @([regex]::Matches(($Matches[1] -replace '\\_', '_'), '(?:User Table|[\w.-]+)\.(?:csv|msi|ps1|html|xlsx|zip|exe|txt|xml)\b') | ForEach-Object { $_.Value } | Select-Object -Unique)
  $miss = @($need | Where-Object { $_ -notin $gives.Name })
  if ($miss.Count) { Say ("⚠ 지급 재료 폴더에 없는 파일: {0} — {1} 에 넣고 다시 돌리세요(안 넣으면 그 파일을 쓰는 단계가 틀립니다)" -f ($miss -join ', '), $Give) 'Yellow' }
}
$manual = @(); $fail = 0; $promo = @{}; $n = 0; $lastSec = ''; $moved = @{}
foreach ($s in $all) {
  $n++
  if ($s.title -ne $lastSec) { Say ""; Say ("■ {0}" -f $s.title) 'Cyan'; $lastSec = $s.title; $moved = @{} }
  if ($s.type -eq 'manual') { $manual += "$($s.title) / $($s.host): $($s.text)"; Say ("  - 수동: {0}" -f $s.text) 'Yellow'; continue }
  $h = $P.hosts | Where-Object { $_.name -eq $s.host } | Select-Object -First 1
  # Hyper-V 안의 VM이면 명령은 부모 VM($g)에서 PowerShell Direct로 보낸다
  $vmn = ''; $g = $h; if ($h -and $h.template -eq 'hyperv') { $vmn = $h.name; $g = $P.hosts | Where-Object { $_.name -eq $h.parent } | Select-Object -First 1 }
  if (-not $g -or -not $cfg.templates.($g.template) -or ($vmn -and $s.type -notin 'ps', 'reboot')) { Say ("  - {0}: 이 도구가 만든 VM이 아님 → 건너뜀" -f $s.host) 'Yellow'; $manual += "$($s.title) / $($s.host): $($s.type) 단계 직접 적용"; continue }
  $v = VmxOf $g; $os = $cfg.templates.($g.template).os
  if (-not (Test-Path -LiteralPath $v)) { Say ("  - {0}: VM 없음" -f $h.name) 'Red'; $fail++; continue }
  # 꺼져 있으면(절전으로 꺼짐 등) 켜고 기다린다
  if ((VR @('list')) -notmatch [regex]::Escape($v)) {
    Say ("  ⏻ {0}: 꺼져 있어 켭니다" -f $h.name) 'Yellow'
    VR @('start', $v, $(if ($NoGui) { 'nogui' } else { 'gui' })) | Out-Null; Start-Sleep 20
    $w = WaitGuest $g 900; ConnectNics $g
    if ($w -lt 0) { Say ("  ✗ {0}: 켜졌지만 응답 없음" -f $h.name) 'Red'; $fail++; continue }
  }
  # 이 단계가 C:\<지급 재료 이름>을 쓰면 먼저 넣는다(한 VM에 한 번)
  if ($os -eq 'windows' -and $s.type -eq 'ps') { foreach ($gf in $gives) { $k = "$($g.name)|$($gf.Name)"; if (-not $given[$k] -and $s.text -match ('(?i)(C:\\(?:[^\s"''<>|*?\\]+\\)*)' + [regex]::Escape($gf.Name))) { $gd = $Matches[1].TrimEnd('\'); if ($gd -ne 'C:') { G $g @('createDirectoryInGuest', $v, $gd) | Out-Null }; $gp = $gd + '\' + $gf.Name; $r = G $g @('copyFileFromHostToGuest', $v, $gf.FullName, $gp); for ($t = 0; $t -lt 3 -and $r -match '(?m)^Error'; $t++) { WaitGuest $g 300 | Out-Null; G $g @('deleteFileInGuest', $v, $gp) | Out-Null; $r = G $g @('copyFileFromHostToGuest', $v, $gf.FullName, $gp) }   # 반쯤 들어간 파일이 남으면 설치가 조용히 빠진다(2025-2 rewrite 모듈)
    if ($r -match '(?m)^Error') { Say ("  ✗ {0}: 지급 재료 {1} 넣기 실패 — {2}" -f $g.name, $gf.Name, $r) 'Red' } else { $given[$k] = 1; Say ("  ⇢ {0}: 지급 재료 {1}\{2}" -f $g.name, $gd, $gf.Name) } } } }
  $tag = "{0:D3}" -f $n
  # 답안의 자리표시 MAC(00:0c:29:xx:xx:0N = N번째 NIC)은 이 VM의 MAC으로 (kvm_host.py와 같은 규칙)
  if ($os -eq 'linux' -and $s.text -match '(?i)00:0c:29:[0-9a-f]{2}:[0-9a-f]{2}:0[1-9]') {
    $vt = [IO.File]::ReadAllText($v)
    $s.text = [regex]::Replace($s.text, '(?i)00:0c:29:[0-9a-f]{2}:[0-9a-f]{2}:0([1-9])', { param($m) $k = [int]$m.Groups[1].Value - 1; if ($vt -match ('(?m)^ethernet' + $k + '\.address = "([^"]+)"')) { $Matches[1].ToLower() } else { $m.Value } })
  }
  switch ($s.type) {
    'file' {
      $f = Join-Path $tmp "$tag.file"
      if ($os -eq 'linux') {
        [IO.File]::WriteAllText($f, ($s.text -replace "`r", ''), $utf8)
      } else {
        [IO.File]::WriteAllText($f, (($s.text -replace "`r", '') -replace "`n", "`r`n"), $utf8)
        G $h @('createDirectoryInGuest', $v, (Split-Path $s.path)) | Out-Null
      }
      if ($os -eq 'linux') {
        # vmrun이 복사한 파일은 권한이 rwxrw-rw-라 keepalived·sudo 등이 설정 파일로 받지 않는다 → 임시 파일로 넣고 사람이 편집기로 저장한 것처럼(새 파일 644, 있던 파일은 권한·주인 그대로) 쓴다
        $wf = Join-Path $tmp "$tag.write.sh"; $q = "'" + ($s.path -replace "'", "'\''") + "'"
        [IO.File]::WriteAllText($wf, "#!/bin/bash`nset -e; umask 022; mkdir -p `"`$(dirname $q)`"; cat /root/wsc-file.tmp > $q; rm -f /root/wsc-file.tmp`n", $utf8)
        $r = "$(G $h @('copyFileFromHostToGuest', $v, $f, '/root/wsc-file.tmp'))`n$(G $h @('copyFileFromHostToGuest', $v, $wf, '/root/wsc-write.sh'))`n$(G $h @('runProgramInGuest', $v, '/bin/bash', '/root/wsc-write.sh'))"
      } else { $r = G $h @('copyFileFromHostToGuest', $v, $f, $s.path) }
      if ($r -match 'Error|non-zero') { Say ("  ✗ {0}: 파일 {1} — {2}" -f $h.name, $s.path, $r) 'Red'; $fail++ } else { Say ("  ✓ {0}: 파일 {1}" -f $h.name, $s.path) 'Green' }
      # 답안의 '<fw.key 내용>' 자리는 사람이 키 파일 내용을 붙여 넣음 — 랩은 그 장비의 파일을 읽어 넣음
      $keys = @([regex]::Matches($s.text, '<([\w.-]+\.(?:key|pub)) 내용>') | ForEach-Object { $_.Groups[1].Value } | Select-Object -Unique)
      if ($os -eq 'linux' -and $keys.Count) {
        $kf = Join-Path $tmp "$tag.keys.sh"; $kt = "#!/bin/bash`nset -e`n"; foreach ($k in $keys) { $kt += "f=`$(find /etc /root -name '$k' | head -1); [ -n `"`$f`" ]; x=`$(cat `"`$f`"); sed -i `"s|<$k [^>]*>|`$x|`" '$($s.path)'`n" }
        [IO.File]::WriteAllText($kf, $kt, $utf8); G $h @('copyFileFromHostToGuest', $v, $kf, '/root/wsc-keys.sh') | Out-Null
        if ((G $h @('runProgramInGuest', $v, '/bin/bash', '/root/wsc-keys.sh')) -match 'non-zero|Error') { Say ("  ✗ {0}: {1}에 키 내용을 넣지 못함 ({2})" -f $h.name, $s.path, ($keys -join ', ')) 'Red'; $fail++ }
      }
    }
    'sh' {
      # 사람의 터미널처럼 같은 절 안에서는 'cd'한 폴더가 다음 블록에도 남음(절이 바뀌면 /root부터)
      $keep = $(if ($moved[$h.name]) { '' } else { "rm -f /root/.wsc-cwd`n" }) + "cd `"`$(cat /root/.wsc-cwd 2>/dev/null)`" 2>/dev/null || cd /root`ntrap 'pwd > /root/.wsc-cwd' EXIT`n"; $moved[$h.name] = 1
      $f = Join-Path $tmp "$tag.sh"
      [IO.File]::WriteAllText($f, "#!/bin/bash`nexec > /root/wsc-step.log 2>&1`nexport DEBIAN_FRONTEND=noninteractive HOME=/root PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin SSH_ASKPASS=/root/.wsc-askpass SSH_ASKPASS_REQUIRE=force`numask 022; cd /root; exec < /dev/null`n[ -x `$SSH_ASKPASS ] || { printf '#!/bin/sh\ncase `"`$1`" in *yes/no*) echo yes;; *) echo `"%s`";; esac\n' '$($cfg.accounts.linux.password)' > `$SSH_ASKPASS; chmod 700 `$SSH_ASKPASS; }`nset -e`ncrontab() { if [ `"`$*`" = -l ]; then command crontab -l || :; else command crontab `"`$@`"; fi; }   # 표가 비어 있을 때의 crontab -l 실패로 단계를 끊지 않는다(사람의 터미널과 같게)`n$keep" + ($s.text -replace "`r", '') + "`n", $utf8)
      G $h @('copyFileFromHostToGuest', $v, $f, '/root/wsc-step.sh') | Out-Null
      $r = G $h @('runProgramInGuest', $v, '/bin/bash', '/root/wsc-step.sh')
      $lf = Join-Path $tmp "$tag.$($h.name).log"; Remove-Item -LiteralPath $lf -Force -ErrorAction SilentlyContinue; G $h @('copyFileFromGuestToHost', $v, '/root/wsc-step.log', $lf) | Out-Null
      $first = (($s.text -split "`n") | Where-Object { $_.Trim() } | Select-Object -First 1)
      if ($r -match 'non-zero|Error') { Say ("  ✗ {0}: {1} …  ({2})" -f $h.name, $first, ($r -split "`n")[0]) 'Red'; if (Test-Path $lf) { Get-Content $lf -Encoding UTF8 | Select-Object -Last 5 | ForEach-Object { Say "      $_" 'DarkGray' } }; $fail++ }
      else { Say ("  ✓ {0}: {1} …" -f $h.name, $first) 'Green' }
    }
    'ps' {
      $f = Join-Path $tmp "$tag.ps1"
      $code = @($s.text -split "`n" | ForEach-Object { ($_ -replace '\s#.*$', '').Trim() } | Where-Object { $_ -and $_ -notmatch '^#' })
      if (-not $vmn -and $code.Count -and -not @($code | Where-Object { $_ -notmatch '^(Rename-Computer(\s+-NewName)?\s+["'']?([\w-]+)["'']?(\s+-Force)?|Set-TimeZone .*|tzutil .*|New-NetFirewallRule .*)$' }).Count -and ($code -join "`n") -match '(?m)^Rename-Computer(\s+-NewName)?\s+["'']?([\w-]+)' -and $Matches[2] -ieq $h.name) { $sameName[$h.name] = 1 } else { $sameName.Remove($h.name) }
      # 사이의 라우터가 방금 재부팅했으면 아직 길이 없어 도메인 가입이 실패한다(도구는 몇 초 만에 다음 장비로 넘어감, 랩 506) → DC의 389 포트가 보일 때까지 최대 2분 기다린 뒤 가입
      $stepText = if ($s.text -match '-Port 389') { $s.text } else { [regex]::Replace($s.text, '(?m)^([ \t]*)(Add-Computer\b[^\r\n]*?-DomainName\s+["'']?)([A-Za-z0-9.-]+)', '$1for ($$wscI = 0; $$wscI -lt 12 -and -not (Test-NetConnection $3 -Port 389 -InformationLevel Quiet -WarningAction SilentlyContinue); $$wscI++) { Start-Sleep 10 }' + "`r`n" + '$1$2$3') }
      # "# 먼저 VPN 연결: <연결 이름> (<도메인\사용자>)" 줄이 있는 단계(2020-2 REMCLIENT 가입): 사람은 설정 화면에서 연결하지만 rasdial은 EAP 암호를 받지 못한다(오류 703)
      # → 같은 서버로 가는 임시 연결(vpn-eap.ps1의 wsc-auto)을 걸고 단계를 넣은 뒤 지운다. 서버 주소는 그 장비의 앞 단계에 있는 Add-VpnConnection에서 읽는다
      $vpnOn = ''; $vpnOff = ''
      if (-not $vmn -and $s.text -match '(?m)^# 먼저 VPN 연결: (\S+) \((\S+\\\S+)\)') {
        $vn = $Matches[1]; $vu = $Matches[2]
        $sv = @($all | Where-Object { $_.host -eq $s.host -and $_.text -match ('Add-VpnConnection\b[^\r\n]*-Name ["'']?' + [regex]::Escape($vn) + '["'']?\s[^\r\n]*-ServerAddress ["'']?([\w.-]+)') } | ForEach-Object { $Matches[1] } | Select-Object -First 1)
        if ($sv.Count) {
          G $g @('copyFileFromHostToGuest', $v, (Join-Path $here 'vpn-eap.ps1'), 'C:\Windows\Temp\wsc-vpn.ps1') | Out-Null
          # 첫 연결이 오류 31("시스템에 부착된 장치가 작동하지 않습니다")로 끝날 때가 있다(다시 켠 뒤에는 바로 붙음, 2026-12-26) → 붙을 때까지 네 번, 사이에 RasMan을 다시 시작
          $vpnOn = "for (`$wscV = 0; `$wscV -lt 4; `$wscV++) { `$wscO = & C:\Windows\Temp\wsc-vpn.ps1 '$($sv[0])' '$vu' '$($cfg.accounts.windows.password)'; `$wscO; if (`$wscO -match '^VPN=\S+ Connected') { break }; Restart-Service RasMan -Force -ErrorAction SilentlyContinue; Start-Sleep 10 }`r`nClear-DnsClientCache`r`n"
          # 막 붙은 직후에는 DC를 못 찾아 가입·인증서가 실패한다(2026-12-26) → DC가 보일 때까지 1분까지 기다린다
          $dn = @($all | Where-Object { $_.host -eq $s.host -and $_.text -match '(?m)^\s*Add-Computer\b[^\r\n]*-DomainName\s+["'']?([\w.-]+)' } | ForEach-Object { $Matches[1] } | Select-Object -First 1)
          if ($dn.Count) { $vpnOn += "for (`$wscV = 0; `$wscV -lt 12; `$wscV++) { nltest /dsgetdc:$($dn[0]) /force 2>&1 | Out-Null; if (`$LASTEXITCODE -eq 0) { break }; Start-Sleep 5 }`r`n" }
          $vpnOn += "`$Error.Clear()`r`n"
          $noDc[$h.name] = 1
          $vpnOff = "`r`nrasdial wsc-auto /disconnect | Out-Null; Remove-VpnConnection wsc-auto -AllUserConnection -Force -ErrorAction Ignore"
        }
      }
      $id = [guid]::NewGuid().ToString('N')   # 이 단계가 게스트에서 정말 실행됐는지 가리는 표시
      # 막 켜져 바쁜 Windows는 네트워크 모듈을 못 불러올 때가 있다("모듈을 로드할 수 없습니다", 랩 618의 student·RDS) → 이 명령이 든 단계는 불러올 수 있을 때까지 최대 1분 기다린 뒤 실행
      $warm = if ($stepText -match 'DnsClient|-NetFirewall|-NetIP|-NetRoute|-NetAdapter') { "foreach (`$m in 'DnsClient','NetTCPIP','NetSecurity','NetAdapter') { for (`$w = 0; `$w -lt 12 -and -not (Import-Module `$m -PassThru -ErrorAction SilentlyContinue); `$w++) { Start-Sleep 5 } }`r`n" } else { '' }
      # certreq는 -q가 없으면 파일이나 -user/-machine을 고르는 창을 띄우고, 보이지 않는 세션이라 끝없이 기다린다(2019-2, 랩 618에서 3시간 멈춤) → 3분 넘게 안 끝나는 certreq는 닫고 오류로 남긴다
      $watch = ''; $hung = ''
      if (-not $vmn -and $stepText -match '(?m)\bcertreq\b') {
        $wd = 'do { Start-Sleep 10; Get-Process certreq -ErrorAction SilentlyContinue | Where-Object { ((Get-Date) - $_.StartTime).TotalMinutes -gt 3 } | ForEach-Object { $c = (Get-CimInstance Win32_Process -Filter "ProcessId=$($_.Id)").CommandLine; Stop-Process -Id $_.Id -Force; Add-Content C:\Windows\Temp\wsc-hung.txt "certreq가 창을 띄운 채 멈춰 닫음: $c" -Encoding UTF8 } } while (Get-CimInstance Win32_Process | Where-Object { $_.Name -eq "powershell.exe" -and $_.CommandLine -match "wsc-step\.ps1" })'
        $watch = "Remove-Item C:\Windows\Temp\wsc-hung.txt -Force -ErrorAction SilentlyContinue`r`nStart-Process powershell.exe -WindowStyle Hidden -ArgumentList '-NoProfile -EncodedCommand $([Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($wd)))'`r`n"
        $hung = "Get-Content C:\Windows\Temp\wsc-hung.txt -Encoding UTF8 -ErrorAction Ignore | ForEach-Object { Write-Error `$_ 2>`$null }`r`n"
      }
      $body = "Set-Content C:\Windows\Temp\wsc-step.id '$id'`r`nRemove-Item C:\Windows\Temp\wsc-step.log -Force -ErrorAction SilentlyContinue`r`nif (Test-Path C:\Windows\Temp\wsc-step.log) { Get-CimInstance Win32_Process | Where-Object { `$_.CommandLine -match 'wsc-step\.ps1' -and `$_.Name -eq 'powershell.exe' -and `$_.ProcessId -ne `$PID } | ForEach-Object { Stop-Process -Id `$_.ProcessId -Force }; Start-Sleep 2; Remove-Item C:\Windows\Temp\wsc-step.log -Force -ErrorAction SilentlyContinue }`r`n$warm$watch`$Error.Clear()`r`n`$ErrorActionPreference = 'Continue'`r`n`$ProgressPreference = 'SilentlyContinue'`r`n& {`r`n$vpnOn" + (($stepText -replace "`r", '') -replace "`n", "`r`n") + "$vpnOff`r`n} *>&1 | Out-File -Encoding utf8 C:\Windows\Temp\wsc-step.log`r`n${hung}if (`$Error.Count) { ('WSC-ERRORS ' + `$Error.Count) | Out-File -Append -Encoding utf8 C:\Windows\Temp\wsc-step.log; `$Error | ForEach-Object { '  ' + `$_ } | Out-File -Append -Encoding utf8 C:\Windows\Temp\wsc-step.log }`r`n"
      [IO.File]::WriteAllText($f, $body, (New-Object Text.UTF8Encoding $true))
      $adds = -not $vmn -and $s.text -match 'Install-ADDS(Forest|Domain|DomainController)'; if ($s.text -match 'Install-ADDS(Forest|Domain|DomainController)') { $promo[$h.name] = $f }
      # 앞서 멈춘 적용이 게스트에서 계속 돌며 기록 파일을 잡고 있으면 이 단계가 실행되지 않고 옛 기록이 이 단계의 결과로 보인다(2026-12-23) → 위에서 먼저 끝냄
      # vmrun이 순간적으로 실패하면 단계가 실행되지 않은 채 넘어간다 → 표시가 없으면 다시 실행(실행된 것은 되풀이하지 않는다)
      # 사용자 저장소(Cert:\CurrentUser)에 인증서를 받는 단계: vmrun은 로그온 없이 실행해 사용자 프로필이 없고 "개인 키를 만들 수 없습니다"로 실패한다(2022-2 BitLocker Network Unlock, 랩 933)
      # → 프로필을 먼저 불러온다(cfg.ps1 Get-WscProfileScript)
      if (-not $vmn -and $stepText -match 'Cert:\\CurrentUser') {
        $pf = Join-Path $tmp 'profile.ps1'
        [IO.File]::WriteAllText($pf, (Get-WscProfileScript $cfg.accounts.windows.password), (New-Object Text.UTF8Encoding $true))
        G $g @('copyFileFromHostToGuest', $v, $pf, 'C:\Windows\Temp\wsc-profile.ps1') | Out-Null
        G $g @('runProgramInGuest', $v, 'C:\Windows\System32\cmd.exe', '/c C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File C:\Windows\Temp\wsc-profile.ps1') | Out-Null
        Remove-Item -LiteralPath $pf -Force -ErrorAction SilentlyContinue
      }
      for ($try = 1; $try -le 3; $try++) {
        G $g @('copyFileFromHostToGuest', $v, $f, 'C:\Windows\Temp\wsc-step.ps1') | Out-Null
        if ($vmn) { NestedRun $g $v $vmn 'C:\Windows\Temp\wsc-step.ps1' 'C:\Windows\Temp\wsc-step.log' }
        else { G $g @('runProgramInGuest', $v, 'C:\Windows\System32\cmd.exe', '/c C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File C:\Windows\Temp\wsc-step.ps1') | Out-Null }   # -NonInteractive: 입력·확인 창을 기다리며 멈추는 대신 오류로 끝남
        $lf = Join-Path $tmp "$tag.$($h.name).log"; Remove-Item -LiteralPath $lf -Force -ErrorAction SilentlyContinue
        if ($adds) { break }   # 승격 직후에는 계정이 바뀌는 중이라 로그온마다 90초씩 걸리다 실패한다 → 결과는 재부팅 뒤에 읽는다
        G $g @('copyFileFromGuestToHost', $v, 'C:\Windows\Temp\wsc-step.log', $lf) | Out-Null
        if ($vmn) { break }
        $idf = Join-Path $tmp 'step.id'; Remove-Item -LiteralPath $idf -Force -ErrorAction SilentlyContinue
        if (-not (Test-Path $lf)) { Start-Sleep 15; WaitGuest $g 300 | Out-Null }
        G $g @('copyFileFromGuestToHost', $v, 'C:\Windows\Temp\wsc-step.id', $idf) | Out-Null
        $ran = if (Test-Path $idf) { (Get-Content -Raw $idf).Trim() -eq $id } else { Test-Path $lf }
        if ($ran) {
          # 짧은 로그온을 되풀이하다 도메인 관리자의 임시 프로필이 꼬이면 네트워크(CIM) 명령이 모두 "삭제 표시가 된 레지스트리 키"로 실패한다(2019-2 RA, 2026-12-26 — 다시 켤 때까지 풀리지 않는다)
          # → 그 단계의 오류가 모두 이것이면 VM을 다시 켜고 한 번 더 넣는다
          $lt = if (Test-Path $lf) { Get-Content -Raw -Encoding UTF8 $lf } else { '' }
          $el = @(if ($lt -match '(?s)WSC-ERRORS \d+\r?\n(.*)$') { $Matches[1] -split '\r?\n' | Where-Object { $_ -match '^\s{2}\S' } })
          if ($try -eq 1 -and $el.Count -and -not @($el | Where-Object { $_ -notmatch '삭제 표시가 된 레지스트리 키|marked for deletion' }).Count) {
            Say ("  … {0}: 사용자 프로필이 꼬여 명령이 안 먹음 → 다시 켜고 이 단계를 한 번 더" -f $h.name) 'Yellow'
            ResetVm $v; Start-Sleep 45; WaitBoot $h $v | Out-Null; ConnectNics $h; continue
          }
          break
        }
        Remove-Item -LiteralPath $lf -Force -ErrorAction SilentlyContinue   # 앞 단계의 기록일 수 있다
        Say ("  … {0}: 단계가 실행되지 않아 다시 시도 ({1})" -f $h.name, $try) 'Yellow'
      }
      $first = (($s.text -split "`n") | Where-Object { $_.Trim() } | Select-Object -First 1)
      $txt = if (Test-Path $lf) { Get-Content -Raw -Encoding UTF8 $lf } else { '' }
      if (-not $adds -and -not (Test-Path $lf)) { Start-Sleep 10; G $g @('copyFileFromGuestToHost', $v, 'C:\Windows\Temp\wsc-step.log', $lf) | Out-Null; if (Test-Path $lf) { $txt = Get-Content -Raw -Encoding UTF8 $lf } }
      if (-not (Test-Path $lf) -and $s.text -match 'Install-ADDS(Forest|Domain|DomainController)') { Say ("  △ {0}: {1} … (승격 — 결과는 재부팅 뒤에 확인)" -f $h.name, $first) 'Yellow' }
      elseif (-not (Test-Path $lf)) { Say ("  ✗ {0}: {1} … (실행 결과 회수 실패)" -f $h.name, $first) 'Red'; $fail++ }
      elseif ($txt -match 'WSC-ERRORS') { Say ("  △ {0}: {1} … (오류 메시지 있음 — {2})" -f $h.name, $first, (Split-Path $lf -Leaf)) 'Yellow'; ($txt -split "`n" | Where-Object { $_ -match '^\s{2}\S' } | Select-Object -First 3) | ForEach-Object { Say "      $_" 'DarkGray' } }
      else { Say ("  ✓ {0}: {1} …" -f $h.name, $first) 'Green' }
    }
    'reboot' {
      # 바로 앞 단계가 이름 바꾸기뿐이고 그 이름이 이미 붙어 있으면(lab.ps1이 붙임) 다시 켤 까닭이 없다 — 윈도우 1대에 1분쯤 아낀다
      if ($sameName[$h.name]) { $sameName.Remove($h.name); Say ("  ✓ {0}: 이름이 이미 맞아 재부팅은 건너뜀" -f $h.name) 'Green'; continue }
      Say ("  ↻ {0}: 재부팅" -f $h.name)
      if ($vmn) {
        NestedRun $g $v $vmn 'REBOOT' 'C:\Windows\Temp\wsc-reboot.txt'
        if ((G $g @('fileExistsInGuest', $v, 'C:\Windows\Temp\wsc-reboot.txt')) -match 'exists') { Say ("  ✓ {0}: 다시 올라옴" -f $h.name) 'Green' } else { Say ("  ✗ {0}: 재부팅 후 응답 없음" -f $h.name) 'Red'; $fail++ }
        continue
      }
      ResetVm $v; Start-Sleep 45
      $w = WaitBoot $h $v; ConnectNics $h
      # DC 승격이 가끔 오류 8200으로 되돌려진다(결과 기록은 못 가져옴) → 정말 DC가 됐는지 보고 아니면 두 번까지 다시 승격
      for ($try = 1; $try -le 2 -and $w -ge 0 -and $promo[$h.name]; $try++) {
        $rf = Join-Path $tmp 'role.ps1'; $rt = Join-Path $tmp 'role.txt'; Remove-Item -LiteralPath $rt -Force -ErrorAction SilentlyContinue
        [IO.File]::WriteAllText($rf, "[string](Get-CimInstance Win32_ComputerSystem).DomainRole | Out-File -Encoding ascii C:\Windows\Temp\wsc-role.txt")
        G $h @('copyFileFromHostToGuest', $v, $rf, 'C:\Windows\Temp\wsc-role.ps1') | Out-Null
        G $h @('runProgramInGuest', $v, 'C:\Windows\System32\cmd.exe', '/c C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File C:\Windows\Temp\wsc-role.ps1') | Out-Null
        G $h @('copyFileFromGuestToHost', $v, 'C:\Windows\Temp\wsc-role.txt', $rt) | Out-Null
        if (-not (Test-Path $rt) -or (Get-Content -Raw $rt).Trim() -in '4', '5') { break }
        Say ("  … {0}: 승격이 되지 않아 다시 승격 ({1})" -f $h.name, $try) 'Yellow'
        G $h @('copyFileFromHostToGuest', $v, $promo[$h.name], 'C:\Windows\Temp\wsc-step.ps1') | Out-Null
        G $h @('runProgramInGuest', $v, 'C:\Windows\System32\cmd.exe', '/c C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File C:\Windows\Temp\wsc-step.ps1') | Out-Null
        Start-Sleep 10; ResetVm $v; Start-Sleep 45
        $w = WaitBoot $h $v; ConnectNics $h
      }
      if ($w -ge 0 -and $promo[$h.name]) {   # 승격 단계가 남긴 기록
        $lf = Join-Path $tmp "$tag.$($h.name).promo.log"; Remove-Item -LiteralPath $lf -Force -ErrorAction SilentlyContinue; G $h @('copyFileFromGuestToHost', $v, 'C:\Windows\Temp\wsc-step.log', $lf) | Out-Null
        $txt = if (Test-Path $lf) { Get-Content -Raw -Encoding UTF8 $lf } else { '' }
        if ($txt -match 'WSC-ERRORS') { Say ("  △ {0}: 승격 기록에 오류 메시지 있음 — {1}" -f $h.name, (Split-Path $lf -Leaf)) 'Yellow'; ($txt -split "`n" | Where-Object { $_ -match '^\s{2}\S' } | Select-Object -First 3) | ForEach-Object { Say "      $($_.Trim())" 'DarkGray' } }
      }
      $promo.Remove($h.name)
      if ($w -lt 0) { Say ("  ✗ {0}: 재부팅 후 응답 없음" -f $h.name) 'Red'; $fail++ } else { Say ("  ✓ {0}: 다시 올라옴" -f $h.name) 'Green'; GrowCpu $h $v }
    }
  }
}
Say ""
$warn = @(Select-String -LiteralPath $Log -Pattern '^\S+\s+△' -Encoding UTF8 | Where-Object { $_.Line -notmatch '승격' }).Count
Say ("적용 끝: 단계 {0}개, 실패 {1}개, 오류 메시지가 있던 단계(△) {2}개 — 채점에서 틀리면 △부터 본다" -f $all.Count, $fail, $warn) $(if ($fail) { 'Yellow' } else { 'Green' })
if ($manual.Count) { Say "직접 해야 할 것:" 'Yellow'; $manual | ForEach-Object { Say "  - $_" 'Yellow' } }
exit $fail
