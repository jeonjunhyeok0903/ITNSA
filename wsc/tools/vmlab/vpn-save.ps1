# 만들어 둔 VPN 연결에 사용자 이름·암호를 저장한다 — 설정 화면의 "내 로그인 정보 저장"과 같은 일(rasdial은 붙기만 하고 저장하지 않는다)
#   vpn-save.ps1 <연결 이름> <도메인\사용자> <암호> [-All]   -All = 모든 사용자용 연결
param([string]$name, [string]$user, [string]$pw, [switch]$All)
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class RasCred {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode, Pack = 4)] public struct CRED { public int size; public int mask;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 257)] public string user; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 257)] public string pw; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 16)] public string domain; }
  [DllImport("rasapi32.dll", CharSet = CharSet.Unicode)] public static extern int RasSetCredentialsW(string pbk, string entry, ref CRED c, bool clear);
}
'@
$c = New-Object RasCred+CRED; $c.size = [Runtime.InteropServices.Marshal]::SizeOf([type][RasCred+CRED]); $c.mask = 7
$d, $u = $user -split '\\', 2; if (-not $u) { $u = $d; $d = '' }; $c.user = $u; $c.pw = $pw; $c.domain = $d
$pbk = "$(if ($All) { $env:ProgramData } else { $env:APPDATA })\Microsoft\Network\Connections\Pbk\rasphone.pbk"
$r = [RasCred]::RasSetCredentialsW($pbk, $name, [ref]$c, $false); if ($r) { "VPNSAVE=오류 $r" } else { 'VPNSAVE=OK' }
