# vmlab 실행: 계획.json → VMware 연결 복제 · LAN 세그먼트 · 부팅 · 게스트 기본 설정 · 스냅샷
#   powershell -ExecutionPolicy Bypass -File tools\vmlab\lab.ps1 -Plan <계획.json> [-Level 1|2|3] [-Only A,B] [-NoGui]
#   -Level 1 : 호스트명 + IP(게이트웨이)            (직접 풀이용)
#   -Level 2 : 1 + 공통 기본 설정 (시간대, Win IPv6 끄기·ICMP 허용, Linux vimrc 등)
#   -Level 3 : 2 + <계획 폴더>\apply\<장비>.sh|.ps1 실행 (모범답안 일부 적용)
#   -NoSnapshot : 스냅샷 생략   -SnapshotOnly : '풀이 시작' 스냅샷만 새로 찍기(있으면 지우고)
#   -NoMemFile : VM 메모리를 디스크 파일(.vmem)로 만들지 않는다 — PC 메모리가 넉넉하고 디스크가 모자랄 때
#   -LinuxMB 1024 : 화면 없는 리눅스 VM의 메모리(MB) — PC 메모리가 모자랄 때. 안 쓰면 템플릿 값
#   -Stop    : 이 과제 VM 모두 끄기      -Destroy : 이 과제 VM 모두 삭제(복제본만, 템플릿은 그대로)
param(
  [Parameter(Mandatory = $true)][string]$Plan,
  [ValidateSet(0, 1, 2, 3)][int]$Level = 1,
  [string[]]$Only,
  [switch]$NoGui,
  [switch]$Stop,
  [switch]$Destroy,
  [switch]$Revert,
  [switch]$Reconnect,
  [switch]$NoSnapshot,
  [switch]$SnapshotOnly,
  [switch]$NoMemFile,
  [int]$LinuxMB = 0,
  [int]$BootTimeout = 1200
)
$ErrorActionPreference = 'Continue'
$here = $PSScriptRoot
. (Join-Path $here 'cfg.ps1'); $cfg = Get-WscConfig $here   # config.json + 이 PC의 config.local.json
$planPath = (Resolve-Path $Plan).Path
$P = Get-Content -Raw -Encoding UTF8 $planPath | ConvertFrom-Json
$planDir = Split-Path $planPath
$vmrun = $cfg.vmrun
$root = Join-Path $cfg.vmRoot $P.task
$log = Join-Path $planDir 'lab.log'
$utf8 = New-Object Text.UTF8Encoding $false

function Log($m) { $l = "[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $m; Write-Host $l; Add-Content -LiteralPath $log -Value $l -Encoding UTF8 }
function VR { param([string[]]$a) $r = & $vmrun -T ws @a 2>&1; return (($r | ForEach-Object { "$_" }) -join "`n") }
function MacOf([string]$hostName, [int]$i) { $h = Hash ("$($P.task)|$hostName|$i"); '00:50:56:{0:x2}:{1:x2}:{2:x2}' -f ($h[0] -band 0x3f), $h[1], $h[2] }
function VmxOf($h) { Join-Path (Join-Path $root $h.name) ("{0}.vmx" -f $h.name) }
function Acct($h) {
  $t = $cfg.templates.($h.template)
  $k = if ($t.account) { $t.account } else { $t.os }
  return $cfg.accounts.$k
}
function GuestOp($h, [string[]]$a) {
  $ac = Acct $h; $pw = if ($ac.password) { $ac.password } else { '""' }
  # AD 도메인 과제: 도메인 Administrator 먼저(도메인 가입 후 DFS·인증서 등 도메인 권한 작업, 그룹 정책으로 로컬 Administrator가 꺼진 클라이언트) → 인증 실패면 로컬 계정
  $us = @(); $ad = Get-WscAdAdmin $P $h; if ($ad -and $cfg.templates.($h.template).os -eq 'windows') { $us += ,@($ad, $cfg.accounts.windows.password) }
  $us += ,@($ac.user, $pw)
  foreach ($u in $us) { $r = & $vmrun -T ws -gu $u[0] -gp $u[1] @a 2>&1; if (($r -join "`n") -notmatch '(?m)^Error: .*(user name|password|authenticat|logon|credential|parameters was invalid)') { break } }
  return (($r | ForEach-Object { "$_" }) -join "`n")
}
function UnattendXml($h) {
  $pw = $cfg.accounts.windows.password
  $c = 'processorArchitecture="amd64" publicKeyToken="31bf3856ad364e35" language="neutral" versionScope="nonSxS"'
  $name = ($h.name -replace '[^A-Za-z0-9-]', '-'); if ($name.Length -gt 15) { $name = $name.Substring(0, 15) }
  @"
<?xml version="1.0" encoding="utf-8"?>
<unattend xmlns="urn:schemas-microsoft-com:unattend" xmlns:wcm="http://schemas.microsoft.com/WMIConfig/2002/State">
  <settings pass="specialize">
    <component name="Microsoft-Windows-Shell-Setup" $c>
      <ComputerName>$name</ComputerName>
      <TimeZone>Korea Standard Time</TimeZone>
    </component>
    <component name="Microsoft-Windows-Deployment" $c>
      <RunSynchronous>
        <RunSynchronousCommand wcm:action="add"><Order>1</Order><Path>net user Administrator $pw /active:yes</Path></RunSynchronousCommand>
      </RunSynchronous>
    </component>
  </settings>
  <settings pass="oobeSystem">
    <component name="Microsoft-Windows-International-Core" $c>
      <InputLocale>0412:00000412</InputLocale><SystemLocale>ko-KR</SystemLocale><UILanguage>ko-KR</UILanguage><UserLocale>ko-KR</UserLocale>
    </component>
    <component name="Microsoft-Windows-Shell-Setup" $c>
      <OOBE>
        <HideEULAPage>true</HideEULAPage><HideLocalAccountScreen>true</HideLocalAccountScreen><HideOEMRegistrationScreen>true</HideOEMRegistrationScreen>
        <HideOnlineAccountScreens>true</HideOnlineAccountScreens><HideWirelessSetupInOOBE>true</HideWirelessSetupInOOBE><ProtectYourPC>3</ProtectYourPC>
        <SkipMachineOOBE>true</SkipMachineOOBE>
      </OOBE>
      <UserAccounts><AdministratorPassword><Value>$pw</Value><PlainText>true</PlainText></AdministratorPassword></UserAccounts>
      <TimeZone>Korea Standard Time</TimeZone>
    </component>
  </settings>
</unattend>
"@
}
# 전원 켤 때 LAN 세그먼트(pvn) 연결이 "can't open vmnet device (6)"로 실패하는 일이 잦다 → 켠 뒤 NIC를 다시 연결
function ConnectNics($h) {
  $v = VmxOf $h; if (-not (Test-Path -LiteralPath $v)) { return }
  $bad = @()
  for ($i = 0; $i -lt @($h.nics).Count; $i++) {
    if (-not $h.nics[$i].segment -and -not $h.nics[$i].vnet) { continue }
    $r = VR @('connectNamedDevice', $v, "ethernet$i"); if ($r -match 'Error') { $bad += "ethernet$i($r)" }
  }
  if ($bad.Count) { Log ("{0}: NIC reconnect failed {1}" -f $h.name, ($bad -join ', ')) }
}

$hosts = @($P.hosts | Where-Object { $cfg.templates.($_.template) })
if ($Only) { $Only = @($Only | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ }); $hosts = @($hosts | Where-Object { $Only -contains $_.name }) }
if (-not $hosts.Count) { Log 'no VM to process (template cml/skip only?)'; exit 1 }

# 켜진 VM 스냅샷은 메모리까지 저장해 한 대에 몇 분 걸린다 → 동시에 4대씩 (같은 이름이 있으면 지우고 새로)
function Snap {
  $jobs = @()
  foreach ($h in $hosts) {
    $v = VmxOf $h; if (-not (Test-Path -LiteralPath $v)) { continue }
    while (@($jobs | Where-Object State -eq 'Running').Count -ge 4) { Start-Sleep 3 }
    # 같은 이름 스냅샷이 있으면 먼저 지운다(없으면 오류 무시). listSnapshots 출력은 작업 안에서 한글이 깨져 비교 불가
    $jobs += Start-Job -Name $h.name -ArgumentList $vmrun, $v -ScriptBlock { param($vr, $v) & $vr -T ws deleteSnapshot $v '풀이 시작' 2>&1 | Out-Null; $r = & $vr -T ws snapshot $v '풀이 시작' 2>&1; "$r" }
  }
  foreach ($j in $jobs) { $r = Receive-Job $j -Wait; Log ("{0}: snapshot '풀이 시작' {1}" -f $j.Name, $(if ("$r".Trim()) { $r } else { 'OK' })); Remove-Job $j }
}

# ── 중지 / 삭제 ──
if ($Revert) {
  foreach ($h in $hosts) {
    $v = VmxOf $h; if (-not (Test-Path -LiteralPath $v)) { continue }
    VR @('stop', $v, 'hard') | Out-Null
    $r = VR @('revertToSnapshot', $v, '풀이 시작'); Log ("{0}: revert '풀이 시작' {1}" -f $h.name, $(if ($r) { $r } else { 'OK' }))
    VR @('start', $v, $(if ($NoGui) { 'nogui' } else { 'gui' })) | Out-Null
  }
  Start-Sleep 20; foreach ($h in $hosts) { ConnectNics $h }
  exit 0
}
if ($Reconnect) { foreach ($h in $hosts) { ConnectNics $h }; exit 0 }
if ($Stop -or $Destroy) {
  foreach ($h in $hosts) {
    $v = VmxOf $h; if (-not (Test-Path -LiteralPath $v)) { continue }
    Log ("{0}: stop" -f $h.name); if ($Destroy) { VR @('stop', $v, 'hard') | Out-Null } elseif (Stop-WscVm $vmrun $v) { Log ("{0}: no answer, hard stop" -f $h.name) }
    if ($Destroy) {
      $r = VR @('deleteVM', $v); Log ("{0}: deleteVM {1}" -f $h.name, $r)
      if (-not (Test-Path -LiteralPath $v)) { Remove-Item -LiteralPath (Split-Path $v) -Recurse -Force -ErrorAction SilentlyContinue }  # unattend 등 남은 파일
      else { Log ("{0}: still exists - close its tab in VMware Workstation and retry" -f $h.name) }
    }
  }
  if ($Destroy -and -not $Only -and (Test-Path -LiteralPath $root) -and -not (Get-ChildItem -LiteralPath $root -Recurse -File)) { Remove-Item -LiteralPath $root -Recurse -Force }
  exit 0
}

if ($SnapshotOnly) { Snap; exit 0 }
Log ("=== {0} (section {1}) level {2}, VM {3} ===" -f $P.task, $P.section, $Level, $hosts.Count)
$need = ($hosts | ForEach-Object { if ($_.hv) { $_.hv.memGB } else { $cfg.templates.($_.template).memGB } } | Measure-Object -Sum).Sum
$free = [math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1MB, 1)
Log ("memory: need ~{0}GB, free {1}GB" -f $need, $free)
if ($need -gt $free) { Log 'WARNING: not enough free RAM - use -Only to start a subset' }

# LAN 세그먼트 이름을 Workstation 목록(preferences.ini)에 등록 (보기용 — 없어도 동작)
try {
  $pref = Join-Path $env:APPDATA 'VMware\preferences.ini'
  if (Test-Path $pref) {
    $pl = [IO.File]::ReadAllLines($pref, $utf8)
    $cnt = 0; $m = $pl | Select-String '^pref\.namedPVNs\.count\s*=\s*"(\d+)"'; if ($m) { $cnt = [int]$m.Matches[0].Groups[1].Value }
    $have = @($pl | Select-String '^pref\.namedPVNs\d+\.name' | ForEach-Object { ($_ -split '"')[1] })
    $add = @(); foreach ($s in $P.segments) { if ($have -notcontains $s.name) { $add += "pref.namedPVNs$cnt.name = `"$($s.name)`""; $add += "pref.namedPVNs$cnt.pvnID = `"$(PvnId $s.name)`""; $cnt++ } }
    if ($add.Count) { $pl = @($pl | Where-Object { $_ -notmatch '^pref\.namedPVNs\.count' }) + "pref.namedPVNs.count = `"$cnt`"" + $add; [IO.File]::WriteAllLines($pref, $pl, $utf8); Log ("LAN segments registered: {0}" -f ($add.Count / 2)) }
  }
} catch { Log "LAN segment registration skipped: $_" }

# ── 1. 복제 + NIC ──
foreach ($h in $hosts) {
  $t = $cfg.templates.($h.template); $v = VmxOf $h
  if (-not (Test-Path -LiteralPath $v)) {
    New-Item -ItemType Directory -Force (Split-Path $v) | Out-Null
    $r = VR @('clone', $t.vmx, $v, 'linked', "-snapshot=$($t.snapshot)", "-cloneName=$($h.name)")
    if (-not (Test-Path -LiteralPath $v)) { Log ("{0}: clone FAILED {1}" -f $h.name, $r); continue }
    $L = [IO.File]::ReadAllLines($v, $utf8) | Where-Object { $_ -notmatch '^ethernet\d+\.' }
    $i = 0
    foreach ($n in $h.nics) {
      $L += "ethernet$i.present = `"TRUE`""; $L += "ethernet$i.virtualDev = `"$($t.nic)`""
      $L += "ethernet$i.addressType = `"static`""; $L += "ethernet$i.address = `"$(MacOf $h.name $i)`""
      # 3과제: CML VM의 랜카드와 같은 VMnet에 꽂아 CML 안의 스위치·라우터와 잇는다(계획.json의 vnet — plan.js가 config.json cml.vnets로 채움)
      if ($n.vnet) { $L += "ethernet$i.connectionType = `"custom`""; $L += "ethernet$i.vnet = `"$($n.vnet)`""; $L += "ethernet$i.startConnected = `"TRUE`"" }
      elseif ($n.segment) { $L += "ethernet$i.connectionType = `"pvn`""; $L += "ethernet$i.pvnID = `"$(PvnId $n.segment)`""; $L += "ethernet$i.startConnected = `"TRUE`"" }
      else { $L += "ethernet$i.connectionType = `"hostonly`""; $L += "ethernet$i.startConnected = `"FALSE`"" }
      $i++
    }
    # 과제지에 "디스크를 디바이스에 추가"(백업 등)가 있는 장비 → 빈 디스크(4GB, nvme0:1~ 또는 scsi0:1~)
    for ($k = 1; $k -le [int]$h.disks; $k++) {
      $vd = Join-Path (Split-Path $v) ("disk$k.vmdk")
      if (-not (Test-Path -LiteralPath $vd)) { & (Join-Path (Split-Path $vmrun) 'vmware-vdiskmanager.exe') -c -s "$(if ($h.diskGB) { $h.diskGB } else { 4 })GB" -a lsilogic -t 0 $vd 2>&1 | Out-Null }
      # 템플릿에 SCSI 컨트롤러가 없으면(NVMe만) VMware가 scsi0:k를 꺼 버린다 → 시스템 디스크와 같은 컨트롤러에 붙인다(2026-12-21)
      $bus = if ($L -match '^nvme0:0\.present = "TRUE"') { 'nvme0' } else { 'scsi0' }
      $L = @($L | Where-Object { $_ -notmatch "^(scsi0|nvme0):$k\." }); $L += "${bus}:$k.present = `"TRUE`""; $L += "${bus}:$k.fileName = `"disk$k.vmdk`""
    }
    # Hyper-V를 설치할 장비(hv): VT-x 전달 + 메모리 + 과제지의 추가 하드디스크 + 서버 ISO
    # 주의: VBS가 켜진 호스트(VMware ULM 모드)에서는 VT-x를 켠 Windows가 CPU 2개 이상이면 부팅 때 0x1E로 멈춘다.
    #       Hyper-V가 설치된 뒤에는 괜찮으므로 1개로 시작하고, apply.ps1이 설치 후 재부팅 때 hv.cpu개로 늘린다
    if ($h.hv) {
      $L = @($L | Where-Object { $_ -notmatch '^(vhv\.enable|memsize|numvcpus|cpuid\.coresPerSocket|(scsi0|nvme0):[1-9]\.|sata0:[123]\.)' })   # 위에서 붙인 추가 디스크 줄도 지우고 다시 쓴다(안 지우면 nvme0:1이 두 번 → vmx를 못 읽음)
      $L += 'vhv.enable = "TRUE"'; $L += 'numvcpus = "1"'; $L += 'cpuid.coresPerSocket = "1"'; $L += "memsize = `"$([int]$h.hv.memGB * 1024)`""
      for ($k = 1; $k -le [int]$h.disks; $k++) { $L += "nvme0:$k.present = `"TRUE`""; $L += "nvme0:$k.fileName = `"disk$k.vmdk`"" }
      # 랩 전용: 안쪽 VM 디스크가 시스템 디스크(64GB)를 채우지 않게 큰 데이터 디스크(300GB, 쓰는 만큼만 커짐)를 더 붙인다 → 게스트 설정이 C:\VM·C:\VDI 폴더로 연결(2022-2는 vSRV·vCLIENT·VDI 3대로 C:가 꽉 찼다)
      $hd = Join-Path (Split-Path $v) 'hvdata.vmdk'; $k = [int]$h.disks + 1
      if (-not (Test-Path -LiteralPath $hd)) { & (Join-Path (Split-Path $vmrun) 'vmware-vdiskmanager.exe') -c -s 300GB -a lsilogic -t 0 $hd 2>&1 | Out-Null }
      # 안쪽에 Windows 11 VM을 만드는 과제(2022-2)는 RDS가 13GB 템플릿을 통째로 복사하는데, NVMe끼리 복사하면 VMware가 컨트롤러를 초기화해 "I/O 장치 오류"로 끝난다 → SATA로
      # (다른 과제는 디스크 번호가 바뀌지 않게 NVMe 그대로)
      $needClient = @($P.hosts | Where-Object { $_.parent -eq $h.name -and $_.role -eq 'client' }).Count -gt 0 -or $h.hv.client
      $hdAt = if ($needClient) { 'sata0:3' } else { "nvme0:$k" }
      $L += "$hdAt.present = `"TRUE`""; $L += "$hdAt.fileName = `"hvdata.vmdk`""
      if ($cfg.iso.winsrv -and (Test-Path -LiteralPath $cfg.iso.winsrv)) { $L += 'sata0:1.present = "TRUE"'; $L += 'sata0:1.deviceType = "cdrom-image"'; $L += "sata0:1.fileName = `"$($cfg.iso.winsrv -replace '/', '\')`""; $L += 'sata0:1.startConnected = "TRUE"' }
      else { Log ("{0}: Windows Server ISO 없음 (config.json iso.winsrv)" -f $h.name) }
      # 안쪽에 Windows 11 VM을 만드는 과제(2022-2 vCLIENT)용 — config.local.json에 iso.winclient가 있으면 두 번째 CD로
      #   안쪽 VM에 클라이언트가 있을 때만 — 없는데 붙이면 CD가 E:를 먼저 차지해 과제의 E: 디스크가 안 생긴다(2023-2 STORAGE)
      if ($needClient -and $cfg.iso.winclient -and (Test-Path -LiteralPath $cfg.iso.winclient)) { $L += 'sata0:2.present = "TRUE"'; $L += 'sata0:2.deviceType = "cdrom-image"'; $L += "sata0:2.fileName = `"$($cfg.iso.winclient -replace '/', '\')`""; $L += 'sata0:2.startConnected = "TRUE"' }
    } elseif ($h.template -like 'winsrv*' -and $cfg.iso.winsrv -and (Test-Path -LiteralPath $cfg.iso.winsrv)) {
      # 서버 설치 ISO를 CD(D:)에 넣어 둔다 — 경기장처럼 설치 미디어가 남아 있는 상태. 솔루션의 D:\sources\boot.wim·install.wim(2020-2 WDS 등)이 그대로 된다(2026-12-21)
      $L = @($L | Where-Object { $_ -notmatch '^sata0(\.present|:1\.)' })
      $L += 'sata0.present = "TRUE"'; $L += 'sata0:1.present = "TRUE"'; $L += 'sata0:1.deviceType = "cdrom-image"'; $L += "sata0:1.fileName = `"$($cfg.iso.winsrv -replace '/', '\')`""; $L += 'sata0:1.startConnected = "TRUE"'
    }
    # Hyper-V만 설치하는 장비(vhv — 2020-2 클러스터 노드): VT-x와 메모리. CPU는 위와 같은 까닭으로 1개로 시작한다
    if ($h.vhv -and -not $h.hv) {
      $L = @($L | Where-Object { $_ -notmatch '^(vhv\.enable|memsize|numvcpus|cpuid\.coresPerSocket)' })
      $L += 'vhv.enable = "TRUE"'; $L += 'numvcpus = "1"'; $L += 'cpuid.coresPerSocket = "1"'; $L += "memsize = `"$([int]$h.vhv.memGB * 1024)`""
    }
    # 리눅스: 데비안 설치 디스크 전부를 CD로 — 1번 디스크에 없는 패키지(krb5-kdc-ldap 등)도 받게. 게스트에서는 LinuxScript가 file: 저장소로 잡는다(2026-12-23)
    $deb = @($cfg.iso.debian | Where-Object { $_ -and (Test-Path -LiteralPath $_) })
    if ($t.os -eq 'linux' -and $deb.Count) {
      $L = @($L | Where-Object { $_ -notmatch '^sata0(\.present|:[1-4]\.)' }); $L += 'sata0.present = "TRUE"'; $k = 0
      foreach ($iso in $deb) { $k++; $L += "sata0:$k.present = `"TRUE`""; $L += "sata0:$k.deviceType = `"cdrom-image`""; $L += "sata0:$k.fileName = `"$($iso -replace '/', '\')`""; $L += "sata0:$k.startConnected = `"TRUE`"" }
    }
    if ($t.os -eq 'windows') {
      # sysprep 템플릿은 첫 부팅에 OOBE에서 멈춘다 → unattend.xml 플로피(이동식 미디어 암시적 검색)로 자동 통과
      $dir = Split-Path $v; $ux = Join-Path $dir 'unattend.xml'; $fl = Join-Path $dir 'unattend.flp'
      $ax = Join-Path $dir 'Autounattend.xml'
      [IO.File]::WriteAllText($ux, (UnattendXml $h), $utf8); [IO.File]::WriteAllText($ax, (UnattendXml $h), $utf8)
      & node (Join-Path $here 'mkfloppy.js') $fl $ax $ux | Out-Null
      # 템플릿의 vmx.onpoweron*.key = "floppy0.present"(켤 때 플로피 제거)도 지워야 붙는다
      $L = @($L | Where-Object { $_ -notmatch '^floppy0\.' -and $_ -notmatch '^vmx\.onpoweron\d+\.' })
      $L += 'floppy0.present = "TRUE"'; $L += 'floppy0.fileType = "file"'; $L += 'floppy0.fileName = "unattend.flp"'; $L += 'floppy0.startConnected = "TRUE"'
    }
    if ($LinuxMB -and $h.template -eq 'debian-cli') { $L = @($L | Where-Object { $_ -notmatch '^memsize' }); $L += "memsize = `"$LinuxMB`"" }
    if ($NoMemFile) { $L = @($L | Where-Object { $_ -notmatch '^mainMem\.useNamedFile' }); $L += 'mainMem.useNamedFile = "FALSE"' }
    [IO.File]::WriteAllLines($v, $L, $utf8)
    Log ("{0}: cloned from {1} (NIC {2}{3})" -f $h.name, $h.template, $h.nics.Count, $(if ([int]$h.disks) { ", disk +$($h.disks)" } else { '' }))
  } else { Log ("{0}: already exists" -f $h.name) }
}
# ── 2. 부팅 ──
$running = VR @('list')
foreach ($h in $hosts) { $v = VmxOf $h; if ((Test-Path -LiteralPath $v) -and $running -notmatch [regex]::Escape($v)) { VR @('start', $v, $(if ($NoGui) { 'nogui' } else { 'gui' })) | Out-Null; Log ("{0}: start" -f $h.name) } }
Start-Sleep 15
# 메모리가 모자라면 vmrun start가 조용히 실패한다 → 켜졌는지 보고 다시 켜고, 그래도 안 되면 20분씩 기다리지 말고 바로 멈춘다
function OffHosts { $on = VR @('list'); @($hosts | Where-Object { $v = VmxOf $_; (Test-Path -LiteralPath $v) -and $on -notmatch [regex]::Escape($v) }) }
$off = @(OffHosts)
for ($t = 0; $off.Count -and $t -lt 3; $t++) {
  foreach ($h in $off) { $r = VR @('start', (VmxOf $h), $(if ($NoGui) { 'nogui' } else { 'gui' })); Log ("{0}: 꺼져 있어 다시 켬 {1}" -f $h.name, $r) }
  Start-Sleep 20; $off = @(OffHosts)
}
if ($off.Count) { Log ("✗ 켜지지 않은 VM: {0} — 메모리가 모자란지 확인(그 VM 폴더의 vmware.log). 다른 VM을 끄고 같은 명령을 다시 실행하면 이어서 한다" -f (($off | ForEach-Object name) -join ', ')); exit 1 }
foreach ($h in $hosts) { ConnectNics $h }
if ($Level -eq 0) { Log 'level 0: cloned and started only'; exit 0 }

# ── 3. 게스트 설정 스크립트 ──
function LinuxScript($h) {
  $s = @('#!/bin/bash', 'exec > /root/wsc-setup.log 2>&1', 'dev() { ip -o link | grep -i "link/ether $1" | awk -F'': '' ''{print $2}'' | cut -d@ -f1; }',
    "hostnamectl set-hostname '$($h.name)'", "sed -i '/^127\.0\.1\.1/d' /etc/hosts", "echo '127.0.1.1 $($h.name)$(if ($h.role -eq 'client' -and $h.name.Contains('.')) { ' ' + $h.name.Split('.')[0] })' >> /etc/hosts",
    'F=/etc/network/interfaces.d/wsc; : > $F',
    # GUI 템플릿은 NetworkManager가 'Wired connection 1'(DHCP)로 NIC를 다시 가져간다 → NM이 켜져 있으면 nmcli로 고정 주소
    'NM=$(systemctl is-active NetworkManager 2>/dev/null)',
    'if [ "$NM" = active ]; then nmcli -t -f NAME,TYPE con show | grep ":802-3-ethernet$" | cut -d: -f1 | while read -r c; do nmcli con delete "$c" >/dev/null; done; fi')
  $i = 0
  foreach ($n in $h.nics) {
    $s += "D=`$(dev $(MacOf $h.name $i))"
    # NetworkManager
    $v4 = if ($n.ip4) { "ipv4.method manual ipv4.addresses '$(@($n.ip4) -join ',')'" + $(if ($n.gw4) { " ipv4.gateway $($n.gw4)" } else { '' }) } else { 'ipv4.method auto' }
    $six = @($n.ip6 | Where-Object { $_ }); $v6 = if ($six.Count) { "ipv6.method manual ipv6.addresses '$($six -join ',')'" + $(if ($n.gw6) { " ipv6.gateway $($n.gw6)" } else { '' }) } else { 'ipv6.method disabled' }
    $s += "if [ `"`$NM`" = active ]; then nmcli con add type ethernet ifname `"`$D`" con-name 'Wired connection $($i + 1)' $v4 $v6 >/dev/null; nmcli con up 'Wired connection $($i + 1)' >/dev/null; else"
    # ifupdown
    $s += '  echo "auto $D" >> $F'
    if ($n.ip4) { $first = $true; foreach ($a in $n.ip4) { $s += "  printf 'iface %s inet static\n address $a\n' `"`$D`" >> `$F"; if ($first -and $n.gw4) { $s += "  echo ' gateway $($n.gw4)' >> `$F" }; $first = $false } }
    else { $s += '  echo "iface $D inet dhcp" >> $F' }
    $first6 = $true; foreach ($a in $six) { $s += "  printf 'iface %s inet6 static\n address $a\n' `"`$D`" >> `$F"; if ($first6 -and $n.gw6) { $s += "  echo ' gateway $($n.gw6)' >> `$F" }; $first6 = $false }
    $s += 'fi'
    $i++
  }
  $s += 'if [ "$NM" != active ]; then systemctl restart networking || { ifdown -a --exclude=lo; ifup -a; }; fi'
  # 설치 디스크를 붙여 둔 채 file: 저장소로 — cdrom: 저장소는 apt update가 늘 실패하고, 디스크가 여러 장이면 바꿔 끼우라고 물어 자동 적용이 멈춘다
  $s += 'n=0; for c in /dev/sr*; do [ -b "$c" ] || continue; d=/media/wsc-$(basename $c); mkdir -p $d; mount -o ro $c $d 2>/dev/null; [ -d $d/dists/trixie ] || { umount $d 2>/dev/null; rmdir $d; continue; }; grep -q " $d " /etc/fstab || echo "$c $d udf,iso9660 ro,nofail 0 0" >> /etc/fstab; [ $n = 0 ] && : > /etc/apt/sources.list; n=1; echo "deb [trusted=yes] file:$d trixie $(cd $d/dists/trixie; ls -d main contrib non-free-firmware 2>/dev/null | tr "\n" " ")" >> /etc/apt/sources.list; done; [ $n = 0 ] || apt-get update'
  # 지급된 데비안 ISO 자리(/var/lib/libvirt/images/debian.iso): 1번 설치 디스크를 파일처럼 보이게 한다(48GB라 복사하지 않는다). 장치를 바로 이으면 xorriso는 "busy", QEMU는 "regular file 아님"으로 실패한다
  if ($h.vhv -and $h.vhv.iso) { $s += 'I=/var/lib/libvirt/images/debian.iso; mkdir -p ${I%/*}; DEBIAN_FRONTEND=noninteractive apt-get install -y qemu-utils >/dev/null; for c in /dev/sr*; do [ -d /media/wsc-$(basename $c)/install.amd ] && { printf "%s\n" "[Unit]" "Before=libvirtd.service" "[Service]" "ExecStartPre=/bin/sh -c \"rm -f $I; touch $I\"" "ExecStart=/usr/bin/qemu-storage-daemon --blockdev driver=host_device,node-name=d,filename=$c,read-only=on --export type=fuse,id=e,node-name=d,mountpoint=$I,allow-other=on" "[Install]" "WantedBy=multi-user.target" > /etc/systemd/system/wsc-iso.service; systemctl daemon-reload; systemctl enable --now wsc-iso; break; }; done' }
  if ($Level -ge 2) {
    $s += 'timedatectl set-timezone Asia/Seoul'
    $s += 'grep -q "set si ic nu" /etc/vim/vimrc.local 2>/dev/null || echo "set si ic nu" >> /etc/vim/vimrc.local'
    $s += "[ -f /etc/ssh/sshd_config ] && sed -i 's/^#\?PermitRootLogin.*/PermitRootLogin yes/' /etc/ssh/sshd_config && systemctl restart ssh"
  }
  $s += 'ip -br a; echo WSC-DONE'
  return ($s -join "`n") + "`n"
}
function WinScript($h) {
  $s = @('$ErrorActionPreference = "Continue"', 'Start-Transcript C:\Windows\Temp\wsc-setup.log -Force | Out-Null')
  # Win11 템플릿은 15분 쉬면 절전(ACPI S1)으로 들어가고 VMware가 그때 VM을 꺼 버린다 → 절전·최대 절전·화면 끄기 해제
  $s += 'powercfg /change standby-timeout-ac 0; powercfg /change hibernate-timeout-ac 0; powercfg /change monitor-timeout-ac 0; powercfg /hibernate off'
  # 켜 두면 유지 관리가 C:를 통째로 조각 모음해 링크드 클론이 대당 1GB → 8GB로 커진다(랩 하나에 60GB 넘게, 2026-12-23) → 끔
  $s += 'schtasks /Change /TN "\Microsoft\Windows\Defrag\ScheduledDefrag" /Disable | Out-Null'
  $s += 'Get-NetAdapter | ForEach-Object { Rename-NetAdapter -Name $_.Name -NewName ("wsc" + $_.ifIndex) -ErrorAction SilentlyContinue }'   # 새 이름이 다른 랜카드의 처음 이름과 겹치지 않게
  $i = 0; $has6 = $false
  foreach ($n in $h.nics) {
    $mac = (MacOf $h.name $i).ToUpper().Replace(':', '-')
    $nm = if ($n.name) { $n.name } elseif ($n.net) { $n.net.Replace('/', '_') } else { "NIC$i" }
    $s += "`$a = Get-NetAdapter | Where-Object { `$_.MacAddress -eq '$mac' } | Select-Object -First 1"
    $s += "if (`$a) { Rename-NetAdapter -Name `$a.Name -NewName '$nm' -ErrorAction SilentlyContinue; `$x = `$a.ifIndex"
    if ($n.ip4) {
      $s += "  Set-NetIPInterface -InterfaceIndex `$x -Dhcp Disabled; Get-NetIPAddress -InterfaceIndex `$x -AddressFamily IPv4 -ErrorAction SilentlyContinue | Remove-NetIPAddress -Confirm:`$false"
      $first = $true
      foreach ($a in $n.ip4) { $ip, $len = $a.Split('/'); $gw = if ($first -and $n.gw4) { " -DefaultGateway $($n.gw4)" } else { '' }; $s += "  New-NetIPAddress -InterfaceIndex `$x -IPAddress $ip -PrefixLength $len$gw | Out-Null"; $first = $false }
    } else { $s += "  Set-NetIPInterface -InterfaceIndex `$x -Dhcp Enabled" }
    # IPv6도 게이트웨이까지 넣는다 — 빠뜨리면 다른 망의 IPv6 주소로만 못 가서 DC 승격이 8524(DNS 조회 실패)로 끝없이 기다린다(2019-2 KT-DC, 2026-12-25)
    $first6 = $true; foreach ($a in @($n.ip6)) { if ($a) { $has6 = $true; $ip, $len = $a.Split('/'); $gw = if ($first6 -and $n.gw6) { " -DefaultGateway $($n.gw6)" } else { '' }; $s += "  New-NetIPAddress -InterfaceIndex `$x -IPAddress $ip -PrefixLength $len$gw | Out-Null"; $first6 = $false } }
    $s += '}'; $i++
  }
  if ($Level -ge 2) {
    $s += "Set-TimeZone -Id 'Korea Standard Time'"
    # IPv6를 쓰는 과제에서 주소를 DHCP로 받는 장비는 끄지 않는다(2019-2 student는 DHCPv6로 받는다)
    if (-not $has6 -and @($h.nics | Where-Object { -not $_.ip4 }).Count -and @($P.hosts | ForEach-Object { $_.nics } | Where-Object { $_.ip6 }).Count) { $has6 = $true }
    if (-not $has6) { $s += "Get-NetAdapter | ForEach-Object { Disable-NetAdapterBinding -Name `$_.Name -ComponentID ms_tcpip6 }" }
    $s += "Get-NetFirewallRule -Name FPS-ICMP4-ERQ-In* -ErrorAction SilentlyContinue | Enable-NetFirewallRule"
  }
  if ($h.hv) { # 랩 전용 데이터 디스크(300GB) → 파티션 두 개를 C:\VM·C:\VDI 폴더로 연결(드라이브 문자 없음 — 과제의 디스크 문자와 겹치지 않게)
    $s += '$d = Get-Disk | Where-Object { $_.PartitionStyle -eq ''RAW'' -and $_.Size -ge 290GB } | Select-Object -First 1'
    $s += 'if ($d) { Initialize-Disk $d.Number -PartitionStyle GPT; foreach ($x in @(@(''C:\VM'', 150GB), @(''C:\VDI'', 0))) { New-Item -ItemType Directory -Force $x[0] | Out-Null; $p = if ($x[1]) { New-Partition -DiskNumber $d.Number -Size $x[1] } else { New-Partition -DiskNumber $d.Number -UseMaximumSize }; $p | Format-Volume -FileSystem NTFS -NewFileSystemLabel (Split-Path $x[0] -Leaf) -Confirm:$false | Out-Null; $p | Add-PartitionAccessPath -AccessPath $x[0] } }'
  }
  $s += "if (`$env:COMPUTERNAME -ne '$($h.name)') { Rename-Computer -NewName '$($h.name)' -Force; 'WSC-REBOOT' }"
  $s += 'Get-NetIPAddress -AddressFamily IPv4 | Format-Table InterfaceAlias,IPAddress,PrefixLength | Out-String | Write-Output'
  $s += 'Stop-Transcript | Out-Null'; $s += "'WSC-DONE' | Set-Content C:\Windows\Temp\wsc.done"; $s += "'WSC-DONE'"
  return ($s -join "`r`n") + "`r`n"
}
# vmrun이 켜져 있는 VM에 가끔 'not powered on'을 돌려준다 → 몇 번 다시
function SoftReset([string]$v) { for ($t = 0; $t -lt 5; $t++) { $r = VR @('reset', $v, 'soft'); if (-not $r) { return '' }; Start-Sleep 8 }; return $r }
function WaitGuest($h, [int]$timeout) {
  $v = VmxOf $h; $t0 = Get-Date; $os = $cfg.templates.($h.template).os
  $probe = if ($os -eq 'linux') { '/etc/hostname' } else { 'C:\Windows\System32\cmd.exe' }
  $kicked = $false
  while (((Get-Date) - $t0).TotalSeconds -lt $timeout) {
    # checkToolsState는 'installed'로 한참 남아 있기도 해서 게스트 파일 확인을 바로 시도한다
    if ((GuestOp $h @('fileExistsInGuest', $v, $probe)) -match 'exists') { return [int]((Get-Date) - $t0).TotalSeconds }
    # VM이 많으면 VMware Tools가 먹통이 되는 장비가 가끔 있다 — 5분 동안 답이 없으면 한 번만 다시 켠다(2026-12-28, 16대 랩의 HQDC)
    if (-not $kicked -and ((Get-Date) - $t0).TotalSeconds -gt 300) { $kicked = $true; Log ('{0}: 5분 동안 답이 없어 다시 켬' -f $h.name); VR @('reset', $v, 'hard') | Out-Null }
    Start-Sleep 10
  }
  return -1
}

$tmp = Join-Path $planDir 'guest'; New-Item -ItemType Directory -Force $tmp | Out-Null
$rebootWait = @(); $setupBad = @()
# Win11은 절전을 끄기 전까지 15분 쉬면 꺼진다 → 클라이언트부터 설정 (VM이 많은 과제)
foreach ($h in @(@($hosts | Where-Object template -eq 'win-client') + @($hosts | Where-Object template -ne 'win-client'))) {
  $v = VmxOf $h; if (-not (Test-Path -LiteralPath $v)) { continue }
  $os = $cfg.templates.($h.template).os; $ac = Acct $h
  if ($os -eq 'windows' -and -not $ac.password) { Log ("{0}: SKIP guest setup - account '{1}' has empty password (vmrun refuses). NICs/segments are set; hostname stays default" -f $h.name, $ac.user); continue }
  $w = WaitGuest $h $BootTimeout; ConnectNics $h
  if ($w -lt 0) {
    Log ("{0}: guest not ready after {1}s - skipped" -f $h.name, $BootTimeout)
    if ($h.template -eq 'win-client') { Log ("{0}: WinCLIENT 템플릿이 sysprep 안 된 상태면 unattend가 안 먹어 Administrator 로그인이 안 된다 - 템플릿에서 Administrator 활성화(Skill39**) 후 스냅샷하거나 sysprep 필요" -f $h.name) }
    continue
  }
  if ($os -eq 'linux') {
    $f = Join-Path $tmp "$($h.name).sh"; [IO.File]::WriteAllText($f, (LinuxScript $h), $utf8)
    # 부팅 직후에는 파일 넣기가 한 번 실패하기도 한다 → 완료 글(WSC-DONE)을 볼 때까지 3번(2026-12-25, 라우터 하나가 이름·주소 없이 남아 채점이 모두 X였다)
    $lg = Join-Path $tmp "$($h.name).log"; Remove-Item -LiteralPath $lg -Force -ErrorAction Ignore
    for ($try = 1; $try -le 3; $try++) {
      GuestOp $h @('copyFileFromHostToGuest', $v, $f, '/root/wsc-setup.sh') | Out-Null
      GuestOp $h @('runProgramInGuest', $v, '/bin/bash', '/root/wsc-setup.sh') | Out-Null
      GuestOp $h @('copyFileFromGuestToHost', $v, '/root/wsc-setup.log', $lg) | Out-Null
      if ((Test-Path -LiteralPath $lg) -and ((Get-Content -Raw -LiteralPath $lg) -match 'WSC-DONE')) { break }
      Start-Sleep 15
    }
    if ($Level -ge 3) { $ap = Join-Path $planDir "apply\$($h.name).sh"; if (Test-Path $ap) { GuestOp $h @('copyFileFromHostToGuest', $v, $ap, '/root/wsc-apply.sh') | Out-Null; GuestOp $h @('runScriptInGuest', $v, '/bin/bash', 'bash /root/wsc-apply.sh > /root/wsc-apply.log 2>&1') | Out-Null; GuestOp $h @('copyFileFromGuestToHost', $v, '/root/wsc-apply.log', (Join-Path $tmp "$($h.name).apply.log")) | Out-Null; Log ("{0}: apply script done" -f $h.name) } }
  } else {
    $f = Join-Path $tmp "$($h.name).ps1"; [IO.File]::WriteAllText($f, (WinScript $h), (New-Object Text.UTF8Encoding $true))
    # 첫 로그온 직후엔 PowerShell이 바로 실패하기도 한다 → cmd로 감싸 출력 저장, 완료 파일 볼 때까지 3번
    #   파일 넣기도 같이 다시 한다 — vmrun이 켜져 있는 VM을 'not powered on'이라며 거절하면 파일이 안 들어간 채 3번 헛돈다(2026-12-23)
    for ($try = 1; $try -le 3; $try++) {
      GuestOp $h @('copyFileFromHostToGuest', $v, $f, 'C:\Windows\Temp\wsc-setup.ps1') | Out-Null
      GuestOp $h @('runProgramInGuest', $v, 'C:\Windows\System32\cmd.exe', '/c C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\Windows\Temp\wsc-setup.ps1 > C:\Windows\Temp\wsc-setup.out 2>&1') | Out-Null
      if ((GuestOp $h @('fileExistsInGuest', $v, 'C:\Windows\Temp\wsc.done')) -match 'exists') { break }
      Start-Sleep 30
    }
    GuestOp $h @('copyFileFromGuestToHost', $v, 'C:\Windows\Temp\wsc-setup.out', (Join-Path $tmp "$($h.name).log")) | Out-Null
    if ($Level -ge 3) { $ap = Join-Path $planDir "apply\$($h.name).ps1"; if (Test-Path $ap) { $wf = Join-Path $tmp "$($h.name).apply.ps1"; [IO.File]::WriteAllText($wf, "& {`r`n" + (Get-Content -Raw -Encoding UTF8 $ap) + "`r`n} *>&1 | Out-File -Encoding utf8 C:\Windows\Temp\wsc-apply.log`r`n", (New-Object Text.UTF8Encoding $true)); GuestOp $h @('copyFileFromHostToGuest', $v, $wf, 'C:\Windows\Temp\wsc-apply.ps1') | Out-Null; GuestOp $h @('runProgramInGuest', $v, 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe', '-NoProfile -ExecutionPolicy Bypass -File C:\Windows\Temp\wsc-apply.ps1') | Out-Null; GuestOp $h @('copyFileFromGuestToHost', $v, 'C:\Windows\Temp\wsc-apply.log', (Join-Path $tmp "$($h.name).apply.log")) | Out-Null; Log ("{0}: apply script done" -f $h.name) } }
    # unattend가 컴퓨터 이름을 이미 정하므로 보통 재부팅 불필요. 이름을 바꿨을 때만(WSC-REBOOT) 재부팅
    $lg = Join-Path $tmp "$($h.name).log"
    # shutdown.exe를 게스트 작업으로 부르면 재부팅이 안 될 때가 있다 → VMware Tools 재시작(reset soft)
    if ((Test-Path $lg) -and ((Get-Content -Raw $lg) -match 'WSC-REBOOT')) { $r = SoftReset $v; Log ("{0}: reboot for rename {1}" -f $h.name, $(if ($r) { $r } else { 'OK' })); $rebootWait += $h }
  }
  $ok = (Test-Path (Join-Path $tmp "$($h.name).log")) -and ((Get-Content -Raw (Join-Path $tmp "$($h.name).log")) -match 'WSC-DONE|IPAddress')
  if (-not $ok) { $setupBad += $h.name }
  Log ("{0}: guest setup {1} (ready after {2}s)" -f $h.name, $(if ($ok) { 'OK' } else { 'CHECK guest\' + $h.name + '.log' }), $w)
}
if ($setupBad.Count) { Log ("⚠ 기본 설정(이름·주소)이 안 들어간 VM: {0} — 이대로 채점하면 답안과 상관없이 X가 된다. -Only 로 다시 돌릴 것" -f ($setupBad -join ', ')) }
# Windows 재부팅(이름 변경) 끝날 때까지 기다린 뒤 스냅샷
if ($rebootWait.Count) { Start-Sleep 60 }
foreach ($h in $rebootWait) {
  $w = WaitGuest $h 900; ConnectNics $h
  $cn = GuestOp $h @('readVariable', (VmxOf $h), 'guestEnv', 'COMPUTERNAME')
  # 재부팅이 안 먹어 옛 이름 그대로면 한 번 더(그냥 두면 옛 이름으로 도메인에 가입된다)
  $want = ($h.name -replace '[^A-Za-z0-9-]', '-'); if ($want.Length -gt 15) { $want = $want.Substring(0, 15) }
  if ("$cn".Trim() -ne $want) { Log ("{0}: still {1}, reboot again {2}" -f $h.name, "$cn".Trim(), (SoftReset (VmxOf $h))); Start-Sleep 60; $w = WaitGuest $h 900; ConnectNics $h; $cn = GuestOp $h @('readVariable', (VmxOf $h), 'guestEnv', 'COMPUTERNAME') }
  Log ("{0}: back after reboot ({1}s), COMPUTERNAME={2}" -f $h.name, $w, $cn)
}
if (-not $NoSnapshot) { Snap }
Log '=== done ==='
exit 0
