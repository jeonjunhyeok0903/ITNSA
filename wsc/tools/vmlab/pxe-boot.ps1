# 네트워크 부팅(PXE) 확인을 화면 없이 — Hyper-V 호스트에 빈 2세대 VM을 만들어 네트워크로 켜고, 설치 화면을 보면서 대신 눌러 이미지 목록까지 간다
#   자동 확인(auto.ps1)이 게스트로 복사해 쓴다(C:\ProgramData\wsc-pxe.ps1). 디스크가 없는 VM이라 설치는 되지 않는다
#   wsc-pxe.ps1 -User 도메인\사용자 -Pw 암호 [-Switch 가상 스위치] [-Png 화면을 저장할 파일]
#     BOOT=OK(배포 서비스 설치 화면이 나옴)  LOGIN=OK(로그인 창이 나옴)  LIST=<목록에 나온 이미지 수>(로그인하고 이미지 목록까지 감) — 못 가면 NO
#   wsc-pxe.ps1 -Remove   만든 VM 지우기
param([string]$User, [string]$Pw, [string]$Switch, [string]$Png = 'C:\ProgramData\wsc-pxe.png', [switch]$Remove)
$vm = 'wsc-pxe'; $W = 1024; $H = 768
Get-VM $vm -ErrorAction Ignore | Stop-VM -TurnOff -Force -Passthru -WarningAction Ignore | Remove-VM -Force
if ($Remove) { 'REMOVED=' + -not (Get-VM $vm -ErrorAction Ignore); return }
if (-not $Switch) { $Switch = (Get-VMSwitch -SwitchType External | Select-Object -First 1).Name }
New-VM $vm -Generation 2 -MemoryStartupBytes 2GB -NoVHD -SwitchName $Switch | Out-Null
Set-VMFirmware $vm -FirstBootDevice (Get-VMNetworkAdapter $vm); Set-VM $vm -AutomaticCheckpointsEnabled $false
Start-VM $vm; Start-Sleep 1
$ns = 'root\virtualization\v2'; $cs = Get-CimInstance -Namespace $ns -ClassName Msvm_ComputerSystem -Filter "ElementName='$vm'"
$kb = Get-CimAssociatedInstance -InputObject $cs -ResultClassName Msvm_Keyboard
$vs = Get-CimAssociatedInstance -InputObject $cs -ResultClassName Msvm_VirtualSystemSettingData | Where-Object VirtualSystemType -eq 'Microsoft:Hyper-V:System:Realized' | Select-Object -First 1
$ms = Get-CimInstance -Namespace $ns -ClassName Msvm_VirtualSystemManagementService
function Key([int]$c) { Invoke-CimMethod -InputObject $kb -MethodName TypeKey -Arguments @{ keyCode = [uint32]$c } -ErrorAction Ignore | Out-Null }
function AltN { Invoke-CimMethod -InputObject $kb -MethodName PressKey -Arguments @{ keyCode = [uint32]18 } | Out-Null; Key 78; Invoke-CimMethod -InputObject $kb -MethodName ReleaseKey -Arguments @{ keyCode = [uint32]18 } | Out-Null }
function Text([string]$s) { Invoke-CimMethod -InputObject $kb -MethodName TypeText -Arguments @{ asciiText = $s } | Out-Null }
# 화면을 1024×768로 읽어 무엇이 떠 있는지 고른다: boot(아직) · page(다음 단추가 있는 쪽) · login(로그인 창) · list(이미지 목록)
$script:img = $null
function Px([int]$x, [int]$y) { $v = [BitConverter]::ToUInt16($script:img, 2 * ($y * $W + $x)); return @((($v -shr 11) -band 31) * 8), ((($v -shr 5) -band 63) * 4), (($v -band 31) * 8) }
function Look {
  $r = Invoke-CimMethod -InputObject $ms -MethodName GetVirtualSystemThumbnailImage -Arguments @{ TargetSystem = $vs; WidthPixels = [uint16]$W; HeightPixels = [uint16]$H }
  $script:img = [byte[]]$r.ImageData; if (-not $script:img -or $script:img.Length -lt 2 * $W * $H) { return 'boot' }
  $a = Px 250 160; $c = Px 20 20; if ($a[0] -lt 240 -or $a[2] -lt 240 -or $c[0] -gt 60 -or $c[2] -lt 40) { return 'boot' }   # 파란 바탕에 흰 창
  $l = Px 600 300; if ($l[0] -lt 120 -and $l[2] -gt 180) { return 'login' }
  $n = Px 745 549; if ($n[0] -lt 245) { return 'list' }; return 'page'
}
# 목록 칸의 줄 수: 첫 줄은 골라져 있어 남색, 다음 줄부터는 글자(어두운 점)가 있는지로 센다
function Rows {
  $n = 0; for ($r = 0; $r -lt 7; $r++) { $k = 0; for ($y = 243 + 18 * $r; $y -lt 255 + 18 * $r; $y += 2) { for ($x = 248; $x -lt 474; $x += 2) { if ((Px $x $y)[0] -lt 110) { $k++ } } }; if ($k -lt 15) { break }; $n++ }; return $n
}
function Save {
  if (-not $script:img) { return }; Add-Type -AssemblyName System.Drawing; $m = New-Object Drawing.Bitmap $W, $H, ([Drawing.Imaging.PixelFormat]::Format16bppRgb565)
  $d = $m.LockBits((New-Object Drawing.Rectangle 0, 0, $W, $H), [Drawing.Imaging.ImageLockMode]::WriteOnly, $m.PixelFormat); [Runtime.InteropServices.Marshal]::Copy($script:img, 0, $d.Scan0, 2 * $W * $H); $m.UnlockBits($d); $m.Save($Png, [Drawing.Imaging.ImageFormat]::Png)
}
# "Press ENTER for network boot service"가 나오는 동안만 Enter
1..30 | ForEach-Object { Key 13; Start-Sleep 1 }
$t0 = Get-Date; $boot = $false; $login = $false; $list = $false; $s = ''
while (((Get-Date) - $t0).TotalSeconds -lt 300) {
  $s = Look
  if ($s -ne 'boot' -and -not $boot) { $boot = $true; 'BOOT=OK' }
  if ($s -eq 'login' -and -not $login) { $login = $true; 'LOGIN=OK'; Start-Sleep 2; Text $User; Key 9; Text $Pw; Start-Sleep 1; Key 13; Start-Sleep 10; continue }
  if ($s -eq 'list' -and $login) { $list = $true; Start-Sleep 3; [void](Look); "LIST=$(Rows)"; break }
  if ($s -eq 'page' -and -not $login) { AltN; Start-Sleep 4 }   # 사용 중단 알림 → 로캘·키보드
  Start-Sleep 3
}
Save
if (-not $boot) { 'BOOT=NO' } elseif (-not $login) { 'LOGIN=NO' } elseif (-not $list) { "LIST=NO ($s)" }
