# "# 자동:" 줄 실행기 — grade.ps1이 점으로 불러 쓴다($P·$cfg·$root·$Out·$report·GuestOp·WinRun·WinScript를 같이 씀)
#   사람이 하던 확인(사용자로 로그온, 서버 끄고 버티는지 보기, 클라이언트를 바깥 망으로 옮기기)을 대신한다. 줄 문법은 grade.ps1 머리글
#   도구 쪽 문제(로그온이 안 됨, VM이 안 켜짐)는 X가 아니라 '수동'으로 남겨 사람이 보게 한다
#   바꾼 것(전원·망·자동 로그온 값)은 번호가 끝날 때 도구가 되돌린다

$autoBlockOps = @{ '장비' = 'run'; '로그온' = 'logon'; '사용자' = 'as'; '끄기' = 'off'; '켜기' = 'on'; '망' = 'net' }
function ParseAuto([string[]]$lines) {
  $bl = @(); $cur = $null; $post = $false; $left = @(); $bad = @(); $tmo = 60
  $rnd = @{}   # {난수 001-050} → 그 번호 안에서는 같은 값, 자릿수는 적힌 대로
  foreach ($l in $lines) {
    foreach ($m in [regex]::Matches($l, '\{난수 (\d+)-(\d+)\}')) { if (-not $rnd.Contains($m.Value)) { $rnd[$m.Value] = (Get-Random -Minimum ([int]$m.Groups[1].Value) -Maximum ([int]$m.Groups[2].Value + 1)).ToString("D$($m.Groups[1].Value.Length)") }; $l = $l.Replace($m.Value, $rnd[$m.Value]) }
    if ($l -match '^(장비|로그온|사용자|끄기|켜기|망)\s+(\S+)(?:\s+(\S+))?\s*$') {
      $op = $autoBlockOps[$Matches[1]]; $dev = $Matches[2]; $arg = $Matches[3]
      if (($op -in 'logon', 'as', 'net') -and -not $arg) { $bad += $l; continue }
      $cur = [pscustomobject]@{ op = $op; dev = $dev; arg = $arg; cmds = @(); expect = @(); deny = @(); tmo = $tmo; retry = 0; post = $post }; $bl += $cur; continue
    }
    if ($l -match '^뒤\s*$') { $post = $true; $cur = $null; continue }
    if ($l -match '^남음\s+(.+)$') { $left += $Matches[1]; continue }
    if (-not $cur) { $bad += $l; continue }
    if ($l -match '^\$\s+(.+)$') { $cur.cmds += $Matches[1].Replace('{암호}', $cfg.accounts.windows.password) }
    elseif ($l -match '^!~\s+(.+)$') { $cur.deny += $Matches[1].Trim() }
    elseif ($l -match '^~\s+(.+)$') { $cur.expect += $Matches[1].Trim() }
    elseif ($l -match '^시간\s+(\d+)') { $cur.tmo = [int]$Matches[1] }
    elseif ($l -match '^다시\s+(\d+)') { $cur.retry = [int]$Matches[1] }
    else { $bad += $l }
  }
  return @{ blocks = $bl; left = ($left -join ' / '); bad = $bad }
}
# 장비 이름 → @{ h = VMware VM; vmn = 그 안의 Hyper-V VM 이름 또는 ''; cml = CML 장비의 관리 주소 }, 없으면 $null
function AutoHost([string]$dev) {
  $ip = CmlIp $dev; if ($ip) { return @{ h = $null; vmn = ''; lin = $false; cml = $ip } }
  $h = $P.hosts | Where-Object { $_.name -eq $dev } | Select-Object -First 1; $vmn = ''
  if ($h -and $h.template -eq 'hyperv') { $vmn = $h.name; $h = $P.hosts | Where-Object { $_.name -eq $h.parent } | Select-Object -First 1 }
  if (-not $h -or -not $cfg.templates.($h.template) ) { return $null }
  if (-not (Test-Path -LiteralPath (AutoVmx $h))) { return $null }
  return @{ h = $h; vmn = $vmn; lin = ($cfg.templates.($h.template).os -eq 'linux') }
}
# CML 장비의 로그인 방법: {콘솔 로그인} = line con 0의 login authentication·authorization exec, {원래 로그인} = 바꾸기 전 vty 0 4의 것, {AAA 서버} = ASA의 첫 aaa-server 이름. 이름은 푸는 사람마다 달라 장비에서 읽는다
$aaaKeep = @{}
function AutoAaa([string]$dev, [string]$ip, [string]$c) {
  if ($c -notmatch '\{(콘솔 로그인|원래 로그인|AAA 서버)\}') { return $c }
  if (-not $aaaKeep.ContainsKey($dev)) {
    if ($cmlMgmt."@$dev") { $t = (CmlRun $dev $ip @('show running-config aaa-server')) -join "`n"; $aaaKeep[$dev] = @{ srv = $(if ($t -match '(?m)^aaa-server (\S+) \(') { $Matches[1] } else { 'NPS' }) } }
    else {
      $t = (CmlRun $dev $ip @('show running-config | section ^line (con 0|vty 0 4)')) -join "`n"; $k = @{}
      foreach ($p in @(@('con', '(?ms)^line con 0\s*$(.*?)(?=^line |^\S+[#>]|\z)'), @('vty', '(?ms)^line vty 0 4\s*$(.*?)(?=^line |^\S+[#>]|\z)'))) {
        $s = if ($t -match $p[1]) { $Matches[1] } else { '' }
        $k[$p[0]] = $(if ($s -match '(?m)^\s+(login authentication \S+)') { $Matches[1] } else { 'no login authentication' }) + ' ; ' + $(if ($s -match '(?m)^\s+(authorization exec \S+)') { $Matches[1] } else { 'no authorization exec' })
      }
      $aaaKeep[$dev] = $k
    }
  }
  $k = $aaaKeep[$dev]; return $c.Replace('{콘솔 로그인}', "$($k.con)").Replace('{원래 로그인}', "$($k.vty)").Replace('{AAA 서버}', "$($k.srv)")
}
function AutoVmx($h) { Join-Path (Join-Path $root $h.name) "$($h.name).vmx" }
function AutoSay([string]$m) { $report.Add("[자동] $m"); Write-Host "    $m" }
# 부팅 암호(BitLocker) 화면에 멈춘 VM은 1분 뒤 저절로 꺼진다 → 암호와 Enter를 넣어 부팅시킨다. 부팅 암호가 걸린 것을 본 VM($autoBl)이 명령을 안 받을 때만
$autoBl = @{}
function AutoBootKey($h) {
  $v = AutoVmx $h; $cli = Join-Path (Split-Path $vmrun) 'vmcli.exe'; if (-not $autoBl[$h.name] -or -not (Test-Path $cli)) { return }
  for ($n = 0; $n -lt 3; $n++) {
    if ((AutoRunning $h) -and (GuestOp $h @('fileExistsInGuest', $v, 'C:\Windows\System32\cmd.exe')) -match 'file exists') { return }
    # 묻는 사이에 1분이 지나 꺼질 수 있다 → 켜져 있는지는 여기서 다시 본다
    AutoSay "$($h.name) 부팅 암호 화면 — 암호를 넣음"; if (-not (AutoRunning $h)) { & $vmrun -T ws start $v nogui 2>&1 | Out-Null; Start-Sleep 14 }
    & $cli $v MKS sendKeySequence $cfg.accounts.windows.password 2>&1 | Out-Null; Start-Sleep 1; & $cli $v MKS sendKeyEvent 2621447 0 2>&1 | Out-Null   # 2621447 = Enter(0x28 * 65536 + 7)
    Start-Sleep 45; AutoNics $h
  }
}
function AutoRunning($h) { $l = (& $vmrun -T ws list 2>&1 | Out-String); return $l -match [regex]::Escape((AutoVmx $h).Replace('/', '\')) }
# 게스트가 명령을 받을 때까지 (Server Core에는 explorer.exe가 없으므로 어디에나 있는 cmd.exe로 본다)
function AutoWait($h, [int]$sec = 600) {
  $t0 = Get-Date; $any = if ($cfg.templates.($h.template).os -eq 'linux') { '/bin/sh' } else { 'C:\Windows\System32\cmd.exe' }; while (((Get-Date) - $t0).TotalSeconds -lt $sec) { if ((GuestOp $h @('fileExistsInGuest', (AutoVmx $h), $any)) -match 'file exists') { return $true }; Start-Sleep 5 }
  return $false
}
# 관리자 스크립트 글을 그대로 실행(시간 제한·메아리 없음) → 출력
function AutoRaw($h, [string]$text) {
  $v = AutoVmx $h; $f = Join-Path $Out '_auto.ps1'; $o = Join-Path $Out '_auto.out'; Remove-Item $o -ErrorAction Ignore
  [IO.File]::WriteAllText($f, "& {`r`n$text`r`n} *>&1 | Out-File -Encoding utf8 C:\Windows\Temp\wsc-auto.out", (New-Object Text.UTF8Encoding $true))
  GuestOp $h @('deleteFileInGuest', $v, 'C:\Windows\Temp\wsc-auto.out') | Out-Null
  GuestOp $h @('copyFileFromHostToGuest', $v, $f, 'C:\Windows\Temp\wsc-auto.ps1') | Out-Null
  GuestOp $h @('runProgramInGuest', $v, 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'C:\Windows\Temp\wsc-auto.ps1') | Out-Null
  GuestOp $h @('copyFileFromGuestToHost', $v, 'C:\Windows\Temp\wsc-auto.out', $o) | Out-Null
  $t = if (Test-Path $o) { Get-Content -Raw -Encoding UTF8 $o } else { '' }; Remove-Item $f, $o -ErrorAction Ignore; return "$t"
}
# "지연된 시작"인 역할 서비스(AD FS·라우팅 및 원격 액세스·웹 응용 프로그램 프록시)는 켜진 뒤 2분쯤 지나야 돈다.
# (서버만) 끄기 전에 돌던 것을 적어 두고 켠 뒤 다시 돌 때까지 기다린다 — 안 기다리면 바로 다음 번호가 엉뚱하게 X가 된다
$autoSvc = @{}
$autoSvcAsk = @'
'SVC=' + (@($(if ((Get-CimInstance Win32_OperatingSystem).ProductType -ne 1) { Get-CimInstance Win32_Service -Filter "StartMode='Auto' AND State='Running' AND DelayedAutoStart=TRUE" }) | Where-Object { $_.Name -notmatch '^(BITS|CDPSvc|DoSvc|DPS|edgeupdate|InventorySvc|MapsBroker|MSDTC|sppsvc|StorSvc|UALSVC|UsoSvc|WSearch|wuauserv)' } | ForEach-Object Name) -join ',')
'@
function AutoSvcKeep($h, [string]$t) { if ($t -match '(?m)^\uFEFF?SVC=([^\s,]\S*)') { $autoSvc[$h.name] = @(@($autoSvc[$h.name]) + $Matches[1].Split(',') | Where-Object { $_ } | Select-Object -Unique) } }
function AutoSvcWait($h) {
  $n = @($autoSvc[$h.name] | Where-Object { $_ }); if (-not $n.Count) { return }
  AutoSay "$($h.name) 서비스가 다시 뜰 때까지 기다리기 ($($n -join ', '))"
  $r = AutoRaw $h "`$n = '$($n -join ',')' -split ','; for (`$i = 0; `$i -lt 60 -and (Get-Service `$n -ErrorAction Ignore | Where-Object Status -ne 'Running'); `$i++) { Start-Sleep 5 }; Start-Sleep 10; 'LEFT=' + (@(Get-Service `$n -ErrorAction Ignore | Where-Object Status -ne 'Running' | ForEach-Object Name) -join ',')"
  if ($r -match 'LEFT=(\S+)') { AutoSay "$($h.name)의 $($Matches[1]) 이(가) 5분 안에 뜨지 않음" }
}
function AutoPower($h, [string]$vmn, [bool]$on) {
  $v = AutoVmx $h
  if ($vmn) {
    $t = if ($on) { "Start-VM '$vmn' -ErrorAction Ignore; for (`$i = 0; `$i -lt 60 -and (Get-VM '$vmn').Heartbeat -notlike 'Ok*'; `$i++) { Start-Sleep 5 }" } else { "Stop-VM '$vmn' -Force -ErrorAction Ignore; for (`$i = 0; `$i -lt 60 -and (Get-VM '$vmn').State -ne 'Off'; `$i++) { Start-Sleep 5 }" }
    $r = AutoRaw $h ($t + "; 'STATE=' + (Get-VM '$vmn').State"); return $r -match $(if ($on) { 'STATE=Running' } else { 'STATE=Off' })
  }
  if ($on) {
    if (-not (AutoRunning $h)) { & $vmrun -T ws start $v nogui 2>&1 | Out-Null; Start-Sleep 15 }
    AutoNics $h; if (-not (AutoWait $h)) { return $false }; if ($cfg.templates.($h.template).os -eq 'linux') { LinRun $h @('timeout 150 systemctl is-system-running --wait') 160 'boot' | Out-Null; Remove-Item (Join-Path $Out '_gboot.*') -ErrorAction Ignore } else { AutoSvcWait $h }; return $true
  }
  if ((AutoRunning $h) -and $cfg.templates.($h.template).os -ne 'linux') { AutoSvcKeep $h (AutoRaw $h $autoSvcAsk) }
  if (AutoRunning $h) { Stop-WscVm $vmrun $v | Out-Null; for ($i = 0; $i -lt 60 -and (AutoRunning $h); $i++) { Start-Sleep 5 }; if (AutoRunning $h) { & $vmrun -T ws stop $v hard 2>&1 | Out-Null; Start-Sleep 5 } }
  return -not (AutoRunning $h)
}
# 켤 때 LAN 세그먼트 연결이 빠지는 일이 있다(lab.ps1 ConnectNics와 같은 까닭)
function AutoNics($h) { for ($i = 0; $i -lt @($h.nics).Count; $i++) { if ($h.nics[$i].segment -or $h.nics[$i].vnet) { & $vmrun -T ws connectNamedDevice (AutoVmx $h) "ethernet$i" 2>&1 | Out-Null } } }
# 첫 NIC를 다른 대역의 LAN 세그먼트로 (끄고 → vmx → 켜기). $seg = 세그먼트 이름
function AutoNet($h, [string]$seg) {
  if (-not (AutoPower $h '' $false)) { return $false }
  $v = AutoVmx $h; $L = [IO.File]::ReadAllLines($v, $utf8) | ForEach-Object { if ($seg -match '^VMnet\d+$') { if ($_ -match '^ethernet0\.vnet\s*=') { "ethernet0.vnet = `"$seg`"" } else { $_ } } elseif ($_ -match '^ethernet0\.pvnID') { "ethernet0.pvnID = `"$(PvnId $seg)`"" } else { $_ } }
  [IO.File]::WriteAllLines($v, $L, $utf8)
  return (AutoPower $h '' $true)
}
# 자동 로그온 값을 넣고 다시 켜 그 사용자로 실제 로그온시킨 뒤, 그 사용자의 세션에서 명령을 돌린다. 로그온 배너(legalnotice)는 자동 로그온을 막으므로 잠시 비운다
$autoKeep = @'
$dir = 'C:\ProgramData\wsc-auto'; $wl = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon'; $sy = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System'; $oo = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\OOBE'; $run = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run'; $nw = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\CurrentVersion\Winlogon'
$vals = @(@($wl, 'AutoAdminLogon'), @($wl, 'DefaultUserName'), @($wl, 'DefaultDomainName'), @($wl, 'DefaultPassword'), @($wl, 'AutoLogonCount'), @($sy, 'legalnoticecaption'), @($sy, 'legalnoticetext'), @($oo, 'DisablePrivacyExperience'), @($run, 'wsc-auto'), @($nw, 'SyncForegroundPolicy'))
'@
function AutoLogon($b, $h, $undo) {
  $d, $u = $b.arg -split '\\', 2; if (-not $u) { $u = $d; $d = '.' }
  $v = AutoVmx $h; $pw = $cfg.accounts.windows.password
  # Run(시작 프로그램)과 예약 작업 가운데 먼저 뜬 쪽만 실행. 표시(user.lock)는 이번 부팅에서 만든 것만 믿는다 — 망을 옮기고 켜질 때 앞 번호의 자동 로그온이 살아 있어, 재부팅 직전에 시작한 쪽이 표시만 남기고 끊기면 재부팅 뒤의 진짜 실행이 그냥 끝나 결과가 오지 않았다(2026-12-28, 2024-2 10번)
  $usr = "`$k = 'C:\ProgramData\wsc-auto\user.lock'; if ((Test-Path `$k) -and (Get-Item `$k).LastWriteTime -gt (Get-CimInstance Win32_OperatingSystem).LastBootUpTime) { exit }; 'x' | Set-Content `$k`r`nStart-Sleep 25`r`n" + (WinScript $b.cmds $b.tmo 'C:\ProgramData\wsc-auto\user.out') + "`r`n'done' | Set-Content C:\ProgramData\wsc-auto\user.done"
  $f = Join-Path $Out '_autouser.ps1'; [IO.File]::WriteAllText($f, $usr, (New-Object Text.UTF8Encoding $true))
  $prep = $autoKeep + @"

New-Item -ItemType Directory -Force `$dir | Out-Null; icacls `$dir /grant '*S-1-5-32-545:(OI)(CI)M' | Out-Null
Remove-Item "`$dir\user.*" -Force -ErrorAction Ignore
# 부팅 암호를 거는 과제(BitLocker): 다시 켜면 암호 화면에서 멈췄다가 꺼진다 → 되돌리는 재부팅까지 묻지 않게 멈춰 두고(횟수 1은 두 번째 재부팅에서 걸렸다), 다 끝나면 다시 보호한다. 이미 멈춰 있으면 채점 줄이 한 것이라 건드리지 않는다
if (Get-Command Suspend-BitLocker -ErrorAction Ignore) { `$bv = Get-BitLockerVolume C: -ErrorAction Ignore; if (@(`$bv.KeyProtector).Count) { 'BL=1'; if ("`$(`$bv.ProtectionStatus)" -eq 'On') { Suspend-BitLocker C: -RebootCount 0 | Out-Null; 'BLKEEP=1' } } }
if ((Get-CimInstance Win32_ComputerSystem).PartOfDomain) { cmd /c 'echo n | gpupdate /target:computer /force /wait:60' | Out-Null }   # 새 정책(로그온 배너)이 다시 켤 때 처음 들어와 자동 로그온을 막지 않게 먼저 받아 둔다
if (-not (Test-Path "`$dir\keep.xml")) { @(`$vals | ForEach-Object { `$k = `$_[0]; `$n = `$_[1]; `$p = Get-ItemProperty `$k -Name `$n -ErrorAction Ignore; [pscustomobject]@{ k = `$k; n = `$n; has = [bool]`$p; v = `$(if (`$p) { `$p.`$n }); t = `$(if (`$p) { "`$((Get-Item `$k).GetValueKind(`$n))" }) } }) | Export-Clixml "`$dir\keep.xml" }
if (-not (Test-Path `$oo)) { New-Item `$oo -Force | Out-Null }; if (-not (Test-Path `$nw)) { New-Item `$nw -Force | Out-Null }
Set-ItemProperty `$nw SyncForegroundPolicy 1 -Type DWord   # 네트워크(DHCP)가 준비된 뒤 로그온 — 처음 로그온하는 도메인 사용자는 DC가 있어야 한다
Set-ItemProperty `$wl AutoAdminLogon '1'; Set-ItemProperty `$wl DefaultUserName '$u'; Set-ItemProperty `$wl DefaultDomainName '$d'; Set-ItemProperty `$wl DefaultPassword '$pw'; Remove-ItemProperty `$wl AutoLogonCount -ErrorAction Ignore
Set-ItemProperty `$sy legalnoticecaption ''; Set-ItemProperty `$sy legalnoticetext ''
Set-ItemProperty `$oo DisablePrivacyExperience 1 -Type DWord
Set-ItemProperty `$run wsc-auto 'powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File C:\ProgramData\wsc-auto\user.ps1'
# Run은 탐색기가 띄우므로 'powershell 실행 안 함' 정책이 있는 사용자는 막힌다 → 로그온 1분 뒤 예약 작업으로도 띄운다
`$tr = New-ScheduledTaskTrigger -AtLogOn; `$tr.Delay = 'PT60S'
Register-ScheduledTask wsc-auto -Force -Trigger `$tr -Principal (New-ScheduledTaskPrincipal -GroupId 'S-1-5-32-545') -Settings (New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries) -Action (New-ScheduledTaskAction -Execute powershell.exe -Argument '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File C:\ProgramData\wsc-auto\user.ps1') | Out-Null
'PREP=OK'
"@ + "`r`n" + $autoSvcAsk
  if (-not (AutoWait $h)) { return $null }
  if (-not $undo.logon.Contains($h.name)) { $undo.logon[$h.name] = $h }
  $go = { $q = AutoRaw $h $prep; if ($q -notmatch 'PREP=OK') { return $false }; if ($q -match 'BL=1') { $autoBl[$h.name] = $true }; if ($q -match 'BLKEEP=1') { $undo.bl[$h.name] = $h }; AutoSvcKeep $h $q; GuestOp $h @('copyFileFromHostToGuest', $v, $f, 'C:\ProgramData\wsc-auto\user.ps1') | Out-Null; GuestOp $h @('runProgramInGuest', $v, '-noWait', 'C:\Windows\System32\shutdown.exe', '/r', '/f', '/t', '3') | Out-Null; $true }
  if (-not (& $go)) { Remove-Item $f -ErrorAction Ignore; return $null }
  Start-Sleep 40; AutoBootKey $h; $t0 = Get-Date; $max = 600 + $b.tmo * $b.cmds.Count; $ok = $false; $nic = $false; $again = $false
  while (((Get-Date) - $t0).TotalSeconds -lt $max) { if ((GuestOp $h @('fileExistsInGuest', $v, 'C:\ProgramData\wsc-auto\user.done')) -match 'file exists') { $ok = $true; break }; if (-not $nic) { AutoNics $h; $nic = $true }
    # 3분이 지나도 바탕 화면이 없으면 자동 로그온이 실패한 것(잠금 화면에 머묾, 다시 시도하지 않음) → 한 번 더 재부팅
    if (-not $again -and ((Get-Date) - $t0).TotalSeconds -gt 180) { $again = $true; $q = AutoRaw $h "'EXPLORER=' + @(Get-Process explorer, userinit -ErrorAction Ignore).Count"
      if ($q -match 'EXPLORER=0') { AutoSay "$($h.name) 로그온이 안 돼 다시 재부팅"; & $go | Out-Null; Start-Sleep 40; $nic = $false }
      elseif ($q -notmatch 'EXPLORER=') { AutoSay "$($h.name) 이(가) 꺼지다 멈춰 강제로 다시 켬"; & $vmrun -T ws reset $v hard 2>&1 | Out-Null; Start-Sleep 40; $nic = $false } }
    Start-Sleep 8 }
  Remove-Item $f -ErrorAction Ignore; if (-not $ok) { return $null }
  $o = Join-Path $Out '_autouser.out'; Remove-Item $o -ErrorAction Ignore; GuestOp $h @('copyFileFromGuestToHost', $v, 'C:\ProgramData\wsc-auto\user.out', $o) | Out-Null
  $t = if (Test-Path $o) { Get-Content -Raw -Encoding UTF8 $o } else { $null }; Remove-Item $o -ErrorAction Ignore; return $t
}
$autoUnlogon = $autoKeep + @'

if (Test-Path "$dir\keep.xml") { foreach ($x in @(Import-Clixml "$dir\keep.xml")) { if ($x.has) { Set-ItemProperty $x.k $x.n $x.v -Type $x.t } else { Remove-ItemProperty $x.k $x.n -ErrorAction Ignore } } }
Unregister-ScheduledTask wsc-auto -Confirm:$false -ErrorAction Ignore
Remove-Item $dir -Recurse -Force -ErrorAction Ignore
'UNDO=OK'
'@
# 그 사용자의 자격 증명으로 실행(화면 로그온 없음 — 공유 권한처럼 프로필이 필요 없는 확인)
function AutoAs($b, $h) {
  $v = AutoVmx $h; $pw = $cfg.accounts.windows.password; $dir = 'C:\ProgramData\wsc-as'
  if ((AutoRaw $h "New-Item -ItemType Directory -Force $dir | Out-Null; icacls $dir /grant '*S-1-5-11:(OI)(CI)M' | Out-Null; Remove-Item $dir\* -Force -ErrorAction Ignore; 'PREP=OK'") -notmatch 'PREP=OK') { return $null }
  $f = Join-Path $Out '_autoas.ps1'; [IO.File]::WriteAllText($f, (WinScript $b.cmds $b.tmo "$dir\as.out"), (New-Object Text.UTF8Encoding $true)); GuestOp $h @('copyFileFromHostToGuest', $v, $f, "$dir\as.ps1") | Out-Null; Remove-Item $f -ErrorAction Ignore
  $r = & $vmrun -T ws -gu $b.arg -gp $pw runProgramInGuest $v 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe' -NoProfile -ExecutionPolicy Bypass -File "$dir\as.ps1" 2>&1 | Out-String
  if ($r -match '(?m)^Error: .*(user name|password|authenticat|logon|credential)') { AutoSay "$($b.arg) 로그인 거부: $($r.Trim())"; return $null }
  $o = Join-Path $Out '_autoas.out'; Remove-Item $o -ErrorAction Ignore; GuestOp $h @('copyFileFromGuestToHost', $v, "$dir\as.out", $o) | Out-Null
  $t = if (Test-Path $o) { Get-Content -Raw -Encoding UTF8 $o } else { $null }; Remove-Item $o -ErrorAction Ignore
  AutoRaw $h "Remove-Item $dir -Recurse -Force -ErrorAction Ignore" | Out-Null; return $t
}

# 한 번호의 자동 줄 → @{ rs = @(@{r;miss}…); left = '사람이 볼 것' }
function RunAuto($no, [string[]]$lines) {
  $a = ParseAuto $lines; $rs = @(); $undo = @{ off = [ordered]@{}; net = [ordered]@{}; logon = [ordered]@{}; bl = [ordered]@{} }; $n = 0
  $report.Add(''); $report.Add("===== $($no)번 · 자동 확인 ====="); Write-Host "$($no)번 자동 확인"
  if ($a.bad.Count) { AutoSay ("읽을 수 없는 줄: " + ($a.bad -join ' | ')); return @{ rs = @(@{ r = '수동'; miss = @('자동 줄을 읽지 못함') }); left = $a.left } }
  $fail = {
    param($why) AutoSay "$why — 직접 확인"; $script:autoStop = $true; return @{ r = '수동'; miss = @($why) }
  }
  $script:autoStop = $false
  $step = {
    param($b, $judge)
    $x = AutoHost $b.dev; if (-not $x) { return (& $fail "$($b.dev) VM 없음") }
    $h = $x.h; $what = "$($b.dev)" + $(if ($b.arg) { " $($b.arg)" })
    if (($x.cml -and $b.op -ne 'run') -or ($x.lin -and $b.op -notin 'run', 'off', 'on')) { return (& $fail "$what 은(는) '장비'$(if ($x.lin) { '·끄기·켜기' }) 줄만 자동으로 함") }
    # 도우미 복사 — VM이 바쁘면 실패하므로(2026-12-24: 복사가 안 된 채 채점해 X) 오류가 없어질 때까지 다시 한다
    $put = { param($h, $src, $dst) for ($k = 0; $k -lt 6; $k++) { $r = GuestOp $h @('copyFileFromHostToGuest', (AutoVmx $h), (Join-Path $here $src), $dst); if ($r -notmatch '(?m)^Error: ') { return }; Start-Sleep 10 }; AutoSay "도우미 $src 복사 실패: $((($r -split '\n')[0]).Trim())" }
    if ($b.cmds -match 'wsc-ff\.py') { & $put $h 'firefox-open.py' '/root/wsc-ff.py' }   # Firefox로 열어 인증서 경고를 보는 도구
    if ($b.cmds -match 'wsc-chat\.py') { & $put $h 'xmpp-chat.py' '/root/wsc-chat.py' }   # 채팅(XMPP)으로 로그인해 주고받는 도구
    if ($b.cmds -match 'wsc-vpn\.ps1') { & $put $h 'vpn-eap.ps1' 'C:\Windows\Temp\wsc-vpn.ps1' }   # VPN에 화면 없이 붙는 도구
    if ($b.cmds -match 'wsc-1x\.ps1') { & $put $h 'dot1x-login.ps1' 'C:\Windows\Temp\wsc-1x.ps1' }   # 유선 802.1X 사용자를 바꾸는 도구
    if ($b.cmds -match 'wsc-web\.ps1') { & $put $h 'web-login.ps1' 'C:\ProgramData\wsc-web.ps1' }   # 브라우저 대신 접속·로그인하는 도구(일반 사용자도 읽게 ProgramData에)
    if ($b.cmds -match 'wsc-ui\.ps1') { & $put $h 'ui-run.ps1' 'C:\ProgramData\wsc-ui.ps1' }   # 로그온한 화면에서 프로그램이 정책에 막히는지 보는 도구
    if ($b.op -eq 'run' -and -not $x.vmn -and $b.cmds -match 'wsc-ui\.ps1 -FileHistory') { AutoRaw $h (Get-WscProfileScript $cfg.accounts.windows.password) | Out-Null }   # 이 계정이 한 번도 로그온하지 않은 PC면 파일 히스토리가 상태를 못 준다("알 수 없음")
    if ($b.cmds -match 'wsc-pxe\.ps1') { & $put $h 'pxe-boot.ps1' 'C:\ProgramData\wsc-pxe.ps1' }   # 네트워크 부팅으로 설치 화면까지 가는 도구
    switch ($b.op) {
      'off' { AutoSay "$what 끄기"; $undo.off[$b.dev] = $x; if (-not (AutoPower $h $x.vmn $false)) { return (& $fail "$what 끄지 못함") }; return }
      'on' { AutoSay "$what 켜기"; $undo.off.Remove($b.dev); if (-not (AutoPower $h $x.vmn $true)) { return (& $fail "$what 켜지 못함") }; return }
      'net' {
        $s = $P.segments | Where-Object { $_.net -eq $b.arg } | Select-Object -First 1; $nb = $P.hosts | Where-Object { $_.name -eq $b.arg } | Select-Object -First 1   # 대역 대신 장비 이름이면 그 장비와 같은 망(3과제는 VMnet)
        if ($nb -and $nb.nics[0].vnet) { $s = [pscustomobject]@{ name = $nb.nics[0].vnet } }; if (-not $s -or $x.vmn) { return (& $fail "$what 망을 찾지 못함") }
        AutoSay "$($b.dev)을(를) $($b.arg) 망으로"; $undo.net[$b.dev] = $h; if (-not (AutoNet $h $s.name)) { return (& $fail "$what 옮기지 못함") }; return
      }
    }
    AutoSay ("$what " + @{ run = '명령'; logon = '로그온해서 명령'; as = '사용자로 명령' }[$b.op])
    if ($x.vmn -and $b.op -ne 'run') { return (& $fail "$what 안쪽 VM에는 로그온하지 못함") }
    $t0 = Get-Date
    while ($true) {
      $txt = switch ($b.op) {
        'logon' { AutoLogon $b $h $undo }
        'as' { AutoAs $b $h }
        default { if ($x.cml) { (CmlRun $b.dev $x.cml @($b.cmds | ForEach-Object { (AutoAaa $b.dev $x.cml $_) -split '\s+;\s+' })) -join "`n"; break }; $f = Join-Path $Out $(if ($x.lin) { "_gA$no.sh" } else { "_gA$no.ps1" }); $o = if ($x.lin) { LinRun $h $b.cmds $b.tmo "A$no" } else { WinRun $h $x.vmn $b.cmds $b.tmo "A$no" }; if (Test-Path $o) { Get-Content -Raw -Encoding UTF8 $o } else { $null }; Remove-Item $o, $f -ErrorAction Ignore }
      }
      $body = (("$txt" -split "`n") | Where-Object { $_ -notmatch '^\uFEFF?(PS> |\$ )' -and -not ($x.cml -and $_ -match '^\S+[#>]') }) -join "`n"
      $miss = @(Get-WscMiss $b.expect $body) + @($b.deny | Where-Object { $body -match "(?im)$_" } | ForEach-Object { "나오면 안 됨: $_" })
      if (($txt -and -not $miss.Count) -or ((Get-Date) - $t0).TotalSeconds -ge $b.retry) { break }
      Start-Sleep 15
    }
    if (-not $txt) { if ($judge) { return (& $fail "$what 결과를 받지 못함") } else { AutoSay "$what 결과 없음"; return } }
    ("$txt" -split "`r?`n") | ForEach-Object { $report.Add($_) }
    if (-not $judge -or -not ($b.expect.Count + $b.deny.Count)) { return }
    $r = if ($miss.Count) { 'X' } else { 'O' }; $report.Add("[판정] $r" + $(if ($miss.Count) { '  (안 맞음: ' + ($miss -join ' / ') + ')' }))
    return @{ r = $r; miss = @($miss | ForEach-Object { "$($b.dev): $_" }) }
  }
  foreach ($b in @($a.blocks | Where-Object { -not $_.post })) { $q = & $step $b $true; if ($q) { $rs += $q }; if ($script:autoStop) { break } }
  # ── 되돌리기: 전원 → 자동 로그온 값 → 망(끄고 켜므로 로그오프도 됨) ──
  foreach ($d in @($undo.off.Keys)) { $x = $undo.off[$d]; AutoSay "$d 다시 켜기"; if (-not (AutoPower $x.h $x.vmn $true)) { AutoSay "$d 이(가) 켜지지 않음 — 직접 켤 것" } }
  foreach ($d in @($undo.logon.Keys)) {
    $h = $undo.logon[$d]; AutoWait $h | Out-Null; if ((AutoRaw $h $autoUnlogon) -notmatch 'UNDO=OK') { AutoSay "$d 자동 로그온 값을 되돌리지 못함 — Winlogon의 AutoAdminLogon·DefaultPassword를 직접 지울 것" }
    if (-not $undo.net.Contains($d)) { GuestOp $h @('runProgramInGuest', (AutoVmx $h), '-noWait', 'C:\Windows\System32\shutdown.exe', '/r', '/f', '/t', '3') | Out-Null; Start-Sleep 40; AutoBootKey $h; AutoNics $h; AutoWait $h | Out-Null; AutoSvcWait $h }
  }
  foreach ($d in @($undo.net.Keys)) { $h = $undo.net[$d]; AutoSay "$d 망 되돌리기"; if (-not (AutoNet $h $(if ($h.nics[0].vnet) { $h.nics[0].vnet } else { $h.nics[0].segment }))) { AutoSay "$d 망을 되돌리지 못함" } }
  foreach ($d in @($undo.bl.Keys)) { if ((AutoRaw $undo.bl[$d] "Resume-BitLocker C: | Out-Null; 'BLP=' + (Get-BitLockerVolume C:).ProtectionStatus") -notmatch 'BLP=On') { AutoSay "$d BitLocker 보호를 다시 켜지 못함 — Resume-BitLocker C:를 직접 칠 것" } }
  $script:autoStop = $false
  foreach ($b in @($a.blocks | Where-Object { $_.post })) { & $step $b $false | Out-Null }
  if (-not $rs.Count) { $rs = @(@{ r = '수동'; miss = @('자동 줄에 판정식이 없음') }) }
  return @{ rs = $rs; left = $a.left }
}
