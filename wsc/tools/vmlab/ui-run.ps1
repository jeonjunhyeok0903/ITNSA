# 로그온한 사용자의 화면에서 프로그램을 띄워 보고, 정책 때문에 막히는지 읽는다 — 자동 확인(auto.ps1)이 게스트로 복사해 쓴다(C:\ProgramData\wsc-ui.ps1)
#   wsc-ui.ps1 -Run regedit.exe,cmd.exe   탐색기에서 더블 클릭한 것처럼 하나씩 연다  → RUN regedit.exe=막힘 <창에 나온 글> / =실행됨
#   wsc-ui.ps1 -WinR                      Win + R을 누른다                             → WINR=막힘 <창에 나온 글> / =실행됨
#   wsc-ui.ps1 -FileHistory               제어판의 파일 히스토리를 켤 수 있는 상태인지      → FH=정책으로 꺼짐 / =켤 수 있음
#   wsc-ui.ps1 -WorkFolders https://…     클라우드 폴더(작업 폴더) 설정 창에 URL을 넣고 끝까지 누른다  → PAGE=<화면 제목>마다 한 줄, WF=OK <마지막 글> / =NO <오류 글> / =이미 설정됨
#   -Run·-WinR·-WorkFolders는 바탕 화면이 있는 로그온에서만 된다("로그온" 줄). 띄운 창과 프로그램은 바로 닫는다
param([string[]]$Run, [switch]$WinR, [switch]$FileHistory, [string]$WorkFolders)
if ($FileHistory) {   # 제어판이 쓰는 파일 히스토리 구성 개체에 상태를 묻는다(1 = 그룹 정책으로 꺼짐)
  Add-Type @'
using System; using System.Runtime.InteropServices;
[ComImport, Guid("6A5FEA5B-BF8F-4EE5-B8C3-44D8A0D7331C"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IFh {
  [PreserveSig] int LoadConfiguration(); [PreserveSig] int CreateDefaultConfiguration([MarshalAs(UnmanagedType.Bool)] bool o); [PreserveSig] int SaveConfiguration();
  [PreserveSig] int AddRemoveExcludeRule([MarshalAs(UnmanagedType.Bool)] bool a, int c, [MarshalAs(UnmanagedType.BStr)] string i); [PreserveSig] int GetIncludeExcludeRules([MarshalAs(UnmanagedType.Bool)] bool i, int c, out IntPtr p);
  [PreserveSig] int GetLocalPolicy(int t, out ulong v); [PreserveSig] int SetLocalPolicy(int t, ulong v); [PreserveSig] int GetBackupStatus(out int s);
}
public static class Fh { public static string Ask() { var o = (IFh)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("ED43BB3C-09E9-498A-9DF6-2177244C6DB4"))); int s = -1, a = o.LoadConfiguration(), b = 0; if (a != 0) b = o.CreateDefaultConfiguration(false); int c = o.GetBackupStatus(out s); return s + " " + a.ToString("X") + " " + b.ToString("X") + " " + c.ToString("X"); } }
'@
  $q = [Fh]::Ask(); $(switch -regex ($q) { '^1 ' { "FH=정책으로 꺼짐 ($q)" } '^[023] ' { "FH=켤 수 있음 ($q)" } default { "FH=알 수 없음 ($q)" } }); return
}
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -Namespace Wsc -Name Ui -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr x); [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);'
$A = [Windows.Automation.AutomationElement]
function Wins {   # 화면에 떠 있는 창 { 번호, 종류, 제목, 글 }
  foreach ($w in $A::RootElement.FindAll('Children', [Windows.Automation.Condition]::TrueCondition)) {
    try {
      $t = @($w.FindAll('Descendants', (New-Object Windows.Automation.PropertyCondition $A::ControlTypeProperty, ([Windows.Automation.ControlType]::Text))) | Select-Object -First 6 | ForEach-Object { $_.Current.Name }) -join ' '
      [pscustomobject]@{ h = $w.Current.NativeWindowHandle; c = $w.Current.ClassName; n = $w.Current.Name; t = $t; p = (Get-Process -Id $w.Current.ProcessId -ErrorAction Ignore).Name }
    } catch { }
  }
}
# 새로 뜬 창을 12초까지 기다려 읽고 닫는다. 정책이 막으면 글만 있는 작은 창(#32770)에 "제한"이나 "관리자"가 나온다
#   $mine = 우리가 띄운 창인지 가리는 식. 그 사이 우연히 뜬 다른 창(시작 프로그램·예약 작업)은 세지도 닫지도 않는다(2026-12-27: 남의 터미널 창을 실행 창으로 보고 닫아 버림)
#   $any = 가려지지 않는 새 창도 끝까지 막힘 창이 없으면 실행된 것으로 본다(제목으로는 알 수 없는 프로그램)
function Look([string]$tag, [int[]]$had, [string]$proc, [scriptblock]$mine, [switch]$any) {
  $r = "$tag=창이 뜨지 않음"; $shut = @()
  for ($i = 0; $i -lt 12; $i++) {
    Start-Sleep 1; $new = @(Wins | Where-Object { $had -notcontains $_.h -and $_.c -notmatch '^(Shell_|tooltips|Xaml_Windowed|Windows\.UI\.Core)' })
    $d = $new | Where-Object { $_.c -eq '#32770' -and ($_.n + $_.t) -match '제한|관리자' } | Select-Object -First 1
    if ($d) { $r = "$tag=막힘 [$($d.n)] $($d.t)"; $shut = @($d); break }
    $w = @($new | Where-Object $mine)[0]; if (-not $w -and $any -and $i -eq 11) { $w = $new[0] }
    if ($w) { $r = "$tag=실행됨 [$($w.n)] $($w.c) $($w.p)"; $shut = @($w); break }
    if ($proc -and (Get-Process $proc -ErrorAction Ignore | Where-Object { $_.Id -ne $PID -and $_.StartTime -gt $script:t0 })) { $r = "$tag=실행됨 $proc" }
  }
  $r; foreach ($w in $shut) { [void][Wsc.Ui]::PostMessage([IntPtr]$w.h, 0x10, [IntPtr]::Zero, [IntPtr]::Zero) }; Start-Sleep 1
}
foreach ($e in @($Run | ForEach-Object { $_ -split ',' } | Where-Object { $_ })) {
  $f = (Get-Command $e -CommandType Application -ErrorAction Ignore | Select-Object -First 1).Source; if (-not $f) { "RUN $e=없음"; continue }
  $had = @(Wins | ForEach-Object h); $script:t0 = Get-Date
  Start-Process explorer.exe "`"$f`""; $n = [IO.Path]::GetFileNameWithoutExtension($e)
  Look "RUN $e" $had $n { $_.p -eq $n -or ($_.c -match 'CASCADIA|ConsoleWindow' -and $_.n -match [regex]::Escape($n)) } -any
}
function Keys([byte]$k) { foreach ($x in @(0x5B, 0), @($k, 0), @($k, 2), @(0x5B, 2)) { [Wsc.Ui]::keybd_event($x[0], 0, $x[1], [UIntPtr]::Zero); Start-Sleep -Milliseconds 80 } }
if ($WinR) {
  for ($try = 1; $try -le 3; $try++) {   # 처음 로그온해 화면이 덜 떴으면 키 입력이 안 먹는다(2026-12-25 랩 506) → "알 수 없음"이면 15초 뒤 다시
  $had = @(Wins | ForEach-Object h); $script:t0 = Get-Date; Keys 0x52; $o = Look 'WINR' $had '' { $_.c -eq '#32770' -and $_.p -eq 'explorer' }
  if ($o -match '뜨지 않음') {   # 정책(시작 메뉴에서 실행 메뉴 제거)이 있으면 탐색기가 Win + R을 아예 받지 않는다 → 키 입력 자체는 되는지 Win + E로 본다
    $had = @(Wins | ForEach-Object h); Keys 0x45
    $o = if ((Look 'WINE' $had '' { $_.c -eq 'CabinetWClass' }) -match '실행됨') { 'WINR=막힘 (눌러도 실행 창이 안 뜸, Win + E는 열림)' } else { 'WINR=알 수 없음 (키 입력이 안 됨)' }
  }
  if ($o -notmatch '알 수 없음') { break }; Start-Sleep 15 }
  $o
}
if ($WorkFolders) {
  $T = [Windows.Automation.Condition]::TrueCondition
  function WfWin { $A::RootElement.FindAll('Children', $T) | Where-Object { $_.Current.ClassName -eq 'CabinetWClass' } | Select-Object -First 1 }
  function WfId([string]$id, [int]$sec = 0) { for ($i = 0; $i -le $sec; $i++) { $w = WfWin; $e = if ($w) { $w.FindFirst('Descendants', (New-Object Windows.Automation.PropertyCondition $A::AutomationIdProperty, $id)) }; if ($e) { return $e }; if ($i -lt $sec) { Start-Sleep 1 } } }
  function WfClick($e) {   # 링크는 UI 자동화로, 단추는 창 번호로 누른다
    if ($e.Current.NativeWindowHandle) { [void][Wsc.Ui]::PostMessage([IntPtr]$e.Current.NativeWindowHandle, 0xF5, [IntPtr]::Zero, [IntPtr]::Zero) } else { $e.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke() }
  }
  function WfNext([int]$sec) {   # '다음'을 누르고 화면이 바뀔 때까지 → 바뀐 화면 제목, 오류 창이면 'NO 글'
    $was = (WfId 'PageHeaderTitle').Current.Name; for ($i = 0; $i -lt 10 -and -not (WfId 'PageFooterOkay').Current.IsEnabled; $i++) { Start-Sleep 1 }; WfClick (WfId 'PageFooterOkay')
    for ($i = 0; $i -lt $sec; $i++) { Start-Sleep 1; $m = WfId 'MainInstruction'; if ($m -and $m.Current.Name -match '중$|중\.*$') { continue }; if ($m) { return "NO $($m.Current.Name)" }; $h = WfId 'PageHeaderTitle'; if ($h -and $h.Current.Name -ne $was) { return $h.Current.Name } }
    "NO '$was' 화면에서 넘어가지 않음 (떠 있는 창: $(@(Wins | ForEach-Object n | Where-Object { $_ }) -join ' / '))"
  }
  function WfEnd { $c = WfId 'CommandButton_8'; if ($c) { WfClick $c; Start-Sleep 1 }; $w = WfWin; if ($w) { [void][Wsc.Ui]::PostMessage([IntPtr]$w.Current.NativeWindowHandle, 0x10, [IntPtr]::Zero, [IntPtr]::Zero) } }
  if (WfWin) { WfEnd; Start-Sleep 2 }; Start-Process C:\Windows\System32\WorkFolders.exe; $b = WfId 'EnableUserDataSpButton' 25
  if (-not $b) { "WF=이미 설정됨 ($(@((WfWin).FindAll('Descendants', $T) | Where-Object { $_.Current.ControlType -eq [Windows.Automation.ControlType]::Text } | Select-Object -First 5 | ForEach-Object { $_.Current.Name }) -join ' | '))"; WfEnd; return }
  WfClick $b; $u = WfId 'GetUserUrlButton' 15; if (-not $u) { 'WF=NO 설정 창이 열리지 않음'; WfEnd; return }
  WfClick $u; $e = WfId 'UserEnteredUrlPath' 15; if (-not $e) { 'WF=NO URL 입력 화면이 열리지 않음'; WfEnd; return }
  # 한 글자씩 쳐야 '다음'이 켜진다(글을 통째로 넣으면 창이 모른다)
  foreach ($ch in $WorkFolders.ToCharArray()) { [void][Wsc.Ui]::PostMessage([IntPtr]$e.Current.NativeWindowHandle, 0x102, [IntPtr][int]$ch, [IntPtr]1); Start-Sleep -Milliseconds 30 }; Start-Sleep 1
  $r = WfNext 90
  for ($n = 0; $n -lt 4 -and $r -notlike 'NO *'; $n++) {
    "PAGE=$r"; $ok = WfId 'PageFooterOkay'; if (-not $ok) { break }
    foreach ($k in @((WfWin).FindAll('Descendants', $T) | Where-Object { $_.Current.ControlType -eq [Windows.Automation.ControlType]::CheckBox -or $_.Current.ClassName -match 'CheckBox' })) { if ($k.Current.NativeWindowHandle) { WfClick $k } else { $k.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern).Toggle() }; Start-Sleep 1 }   # 보안 정책 수락
    $r = WfNext 90
  }
  if ($r -like 'NO *') { "WF=$r" } else { "WF=OK $r" }; WfEnd
}
