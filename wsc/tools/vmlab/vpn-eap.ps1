# VPN(IKEv2, 사용자 이름·암호 = EAP-MSCHAPv2)에 화면 없이 붙는다 — 자동 확인(auto.ps1)이 게스트로 복사해 쓴다
#   vpn-eap.ps1 <서버> <도메인\사용자> <암호>  → "VPN=Ikev2 Connected", 못 붙으면 rasdial 오류(649 = 접속 권한 없음, 13801 = 인증서)
#   rasdial은 EAP 암호를 받지 못한다(오류 703) → EAP 사용자 자료를 만들어 연결에 저장한 뒤 건다. 연결 이름 wsc-auto, 지우는 것은 부른 쪽이 한다
param([string]$server, [string]$user, [string]$pw)
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class EapVpn {
  [StructLayout(LayoutKind.Sequential)] public struct EAP_TYPE { public byte type; public uint vendorId; public uint vendorType; }
  [StructLayout(LayoutKind.Sequential)] public struct EAP_METHOD_TYPE { public EAP_TYPE eapType; public uint authorId; }
  [DllImport("eappcfg.dll")] public static extern uint EapHostPeerConfigXml2Blob(uint flags, IntPtr node, out uint cb, out IntPtr pb, out EAP_METHOD_TYPE t, out IntPtr err);
  [DllImport("eappcfg.dll")] public static extern uint EapHostPeerCredentialsXml2Blob(uint flags, IntPtr node, uint cbCfg, IntPtr pbCfg, out uint cb, out IntPtr pb, out EAP_METHOD_TYPE t, out IntPtr err);
  [DllImport("rasapi32.dll", CharSet = CharSet.Unicode)] public static extern uint RasSetEapUserData(IntPtr token, string pbk, string entry, IntPtr data, uint cb);
}
'@
function XmlNode([string]$xml) {
  $d = New-Object -ComObject Msxml2.DOMDocument.6.0; if (-not $d.loadXML($xml)) { throw 'XML을 읽지 못함' }
  $p = [IntPtr]::Zero; $iid = [guid]'2933BF80-7B36-11D2-B20E-00C04F983E60'   # IXMLDOMNode
  [void][Runtime.InteropServices.Marshal]::QueryInterface([Runtime.InteropServices.Marshal]::GetIUnknownForObject($d.documentElement), [ref]$iid, [ref]$p); return $p
}
$n = 'wsc-auto'; $dom, $u = $user -split '\\', 2; $esc = [Security.SecurityElement]
Remove-VpnConnection $n -AllUserConnection -Force -ErrorAction Ignore
Add-VpnConnection $n -ServerAddress $server -TunnelType Ikev2 -AuthenticationMethod Eap -EncryptionLevel Required -RememberCredential -AllUserConnection -Force
$cfg = (Get-VpnConnection $n -AllUserConnection).EapConfigXmlStream.OuterXml
$t = New-Object EapVpn+EAP_METHOD_TYPE; $e = [IntPtr]::Zero; $cb = [uint32]0; $pb = [IntPtr]::Zero; $cu = [uint32]0; $pu = [IntPtr]::Zero
$r1 = [EapVpn]::EapHostPeerConfigXml2Blob(0, (XmlNode $cfg), [ref]$cb, [ref]$pb, [ref]$t, [ref]$e)
$ms = 'http://www.microsoft.com/provisioning'
$cred = "<EapHostUserCredentials xmlns=`"$ms/EapHostUserCredentials`" xmlns:c=`"$ms/EapCommon`" xmlns:baseEap=`"$ms/BaseEapMethodUserCredentials`"><EapMethod><c:Type>26</c:Type><c:AuthorId>0</c:AuthorId></EapMethod><Credentials xmlns:eapUser=`"$ms/EapUserPropertiesV1`" xmlns:baseEap=`"$ms/BaseEapUserPropertiesV1`" xmlns:MsChapV2=`"$ms/MsChapV2UserPropertiesV1`"><baseEap:Eap><baseEap:Type>26</baseEap:Type><MsChapV2:EapType><MsChapV2:Username>$($esc::Escape($u))</MsChapV2:Username><MsChapV2:Password>$($esc::Escape($pw))</MsChapV2:Password><MsChapV2:LogonDomain>$($esc::Escape($dom))</MsChapV2:LogonDomain></MsChapV2:EapType></baseEap:Eap></Credentials></EapHostUserCredentials>"
$r2 = [EapVpn]::EapHostPeerCredentialsXml2Blob(0, (XmlNode $cred), $cb, $pb, [ref]$cu, [ref]$pu, [ref]$t, [ref]$e)
$r3 = [EapVpn]::RasSetEapUserData([IntPtr]::Zero, "$env:ProgramData\Microsoft\Network\Connections\Pbk\rasphone.pbk", $n, $pu, $cu)
if ($r1 -or $r2 -or $r3) { "EAP 자료를 만들지 못함: $r1 $r2 $r3" }
rasdial $n
$v = Get-VpnConnection $n -AllUserConnection; "VPN=$($v.TunnelType) $($v.ConnectionStatus)"
