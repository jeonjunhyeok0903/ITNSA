# 유선 802.1X 사용자 넣기 — 이더넷 속성 → 인증 → 추가 설정 → 자격 증명 저장을 화면 없이(grade.ps1·auto.ps1이 C:\Windows\Temp\wsc-1x.ps1로 넣어 쓴다)
#   wsc-1x.ps1 사용자 암호 도메인 [-NewProfile]
#     SET=OK          저장된 사용자를 바꾸고 다시 인증을 시작함(되었는지는 스위치·NPS에서 본다)
#     SET=NO-PROFILE  이더넷에 802.1X 설정이 없음(인증 탭의 체크를 안 함)
#   -NewProfile : 인증 탭 설정(PEAP · EAP-MSCHAP v2 · 사용자 인증 · 서버 인증서 확인 끔)도 만든다
param([string]$User, [string]$Password, [string]$Domain, [switch]$NewProfile)
$ErrorActionPreference = 'Stop'
$nic = (Get-NetAdapter -Physical | Sort-Object ifIndex | Select-Object -First 1).Name
$x = { param($s) [Security.SecurityElement]::Escape($s) }
$tmp = Join-Path $env:TEMP 'wsc-1x.xml'
if ((Get-Service dot3svc).Status -ne 'Running') { if ($NewProfile) { Set-Service dot3svc -StartupType Automatic }; Start-Service dot3svc; Start-Sleep 3 }
if ($NewProfile) {
  @'
<?xml version="1.0"?>
<LANProfile xmlns="http://www.microsoft.com/networking/LAN/profile/v1"><MSM><security><OneXEnforced>false</OneXEnforced><OneXEnabled>true</OneXEnabled>
<OneX xmlns="http://www.microsoft.com/networking/OneX/v1"><cacheUserData>true</cacheUserData><authMode>user</authMode><EAPConfig>
<EapHostConfig xmlns="http://www.microsoft.com/provisioning/EapHostConfig"><EapMethod><Type xmlns="http://www.microsoft.com/provisioning/EapCommon">25</Type><VendorId xmlns="http://www.microsoft.com/provisioning/EapCommon">0</VendorId><VendorType xmlns="http://www.microsoft.com/provisioning/EapCommon">0</VendorType><AuthorId xmlns="http://www.microsoft.com/provisioning/EapCommon">0</AuthorId></EapMethod>
<Config xmlns="http://www.microsoft.com/provisioning/EapHostConfig"><Eap xmlns="http://www.microsoft.com/provisioning/BaseEapConnectionPropertiesV1"><Type>25</Type><EapType xmlns="http://www.microsoft.com/provisioning/MsPeapConnectionPropertiesV1">
<ServerValidation><DisableUserPromptForServerValidation>false</DisableUserPromptForServerValidation><ServerNames></ServerNames></ServerValidation><FastReconnect>true</FastReconnect><InnerEapOptional>false</InnerEapOptional>
<Eap xmlns="http://www.microsoft.com/provisioning/BaseEapConnectionPropertiesV1"><Type>26</Type><EapType xmlns="http://www.microsoft.com/provisioning/MsChapV2ConnectionPropertiesV1"><UseWinLogonCredentials>false</UseWinLogonCredentials></EapType></Eap>
<EnableQuarantineChecks>false</EnableQuarantineChecks><RequireCryptoBinding>false</RequireCryptoBinding><PeapExtensions><PerformServerValidation xmlns="http://www.microsoft.com/provisioning/MsPeapConnectionPropertiesV2">false</PerformServerValidation><AcceptServerName xmlns="http://www.microsoft.com/provisioning/MsPeapConnectionPropertiesV2">false</AcceptServerName></PeapExtensions>
</EapType></Eap></Config></EapHostConfig></EAPConfig></OneX></security></MSM></LANProfile>
'@ | Set-Content $tmp -Encoding UTF8
  netsh lan add profile filename="$tmp" interface="$nic"; if ($LASTEXITCODE) { 'SET=PROFILE-FAIL'; exit 1 }
}
netsh lan export profile folder="$env:TEMP" interface="$nic" | Out-Null
$p = Join-Path $env:TEMP "$nic.xml"; $has = (Test-Path $p) -and ((Get-Content -Raw $p) -match '<OneXEnabled>true</OneXEnabled>'); Remove-Item $p -ErrorAction Ignore
if (-not $has) { 'SET=NO-PROFILE'; exit 1 }
@"
<?xml version="1.0"?>
<EapHostUserCredentials xmlns="http://www.microsoft.com/provisioning/EapHostUserCredentials" xmlns:eapCommon="http://www.microsoft.com/provisioning/EapCommon" xmlns:baseEap="http://www.microsoft.com/provisioning/BaseEapMethodUserCredentials">
<EapMethod><eapCommon:Type>25</eapCommon:Type><eapCommon:AuthorId>0</eapCommon:AuthorId></EapMethod>
<Credentials xmlns:eapUser="http://www.microsoft.com/provisioning/EapUserPropertiesV1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:baseEap="http://www.microsoft.com/provisioning/BaseEapUserPropertiesV1" xmlns:MsPeap="http://www.microsoft.com/provisioning/MsPeapUserPropertiesV1" xmlns:MsChapV2="http://www.microsoft.com/provisioning/MsChapV2UserPropertiesV1">
<baseEap:Eap><baseEap:Type>25</baseEap:Type><MsPeap:EapType><MsPeap:RoutingIdentity>$(& $x $User)</MsPeap:RoutingIdentity><baseEap:Eap><baseEap:Type>26</baseEap:Type><MsChapV2:EapType><MsChapV2:Username>$(& $x $User)</MsChapV2:Username><MsChapV2:Password>$(& $x $Password)</MsChapV2:Password><MsChapV2:LogonDomain>$(& $x $Domain)</MsChapV2:LogonDomain></MsChapV2:EapType></baseEap:Eap></MsPeap:EapType></baseEap:Eap>
</Credentials></EapHostUserCredentials>
"@ | Set-Content $tmp -Encoding UTF8
netsh lan set eapuserdata filename="$tmp" allusers=yes interface="$nic"; $rc = $LASTEXITCODE; Remove-Item $tmp -ErrorAction Ignore
if ($rc) { 'SET=USER-FAIL'; exit 1 }
netsh lan reconnect interface="$nic" | Out-Null; Start-Sleep 20
'SET=OK'
netsh lan show interfaces
