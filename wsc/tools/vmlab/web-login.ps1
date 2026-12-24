# 웹 브라우저로 하던 확인을 화면 없이 한다 — 자동 확인(auto.ps1)이 게스트로 복사해 쓴다(C:\ProgramData\wsc-web.ps1)
#   wsc-web.ps1 <주소>                              그냥 접속
#   wsc-web.ps1 <주소> -User 도메인\사용자 -Pw 암호   AD FS 로그인 창이 나오면 그 사용자로 로그인하고 끝까지 따라간다
#   wsc-web.ps1 <주소> -CertIssuer <정규식>          로그온한 사용자의 개인 인증서(발급자가 맞는 것)로 접속 — 자동 발급을 100초까지 기다린다
#   wsc-web.ps1 <…/RDWeb> -User … -Pw … [-Rdp <아이콘 이름>]   RD 웹 로그인 창이면 로그인하고 아이콘을 읽는다. -Rdp면 그 아이콘을 원격 데스크톱으로 연다(로그온한 사용자의 화면에서만 됨)
#   wsc-web.ps1 <…/RDWeb> … -Rdp <아이콘 이름> -Accept    연결할 때 인증서 경고가 떠도 '예'를 누른다(채점 문장이 "연결 창이 뜨면 연결"일 때)
#   wsc-web.ps1 -Remove                             -Rdp로 연 창과 남긴 설정을 치운다
#   출력: APP=<아이콘 이름>  RDP=<연결 파일이 가리키는 서버> SIGN=<서명한 인증서를 믿는지> CERT=<그 서버의 인증서를 믿는지>  CONN=<실제로 붙은 컴퓨터 주소>  · RemoteApp이면 CONN=<원격 프로그램 창의 제목>
#   출력: LOGIN=<로그인 창 주소>  WEB=<상태 코드> <본문 글>  ISSUER=<서버 인증서 발급자>  · 인증서 경고가 날 상황이면 WEB=NO <까닭>
#   서버 인증서 검사는 끄지 않는다(브라우저의 인증서 경고와 같은 뜻으로 실패해야 하므로)
param([string]$Url, [string]$User, [string]$Pw, [string]$CertIssuer, [string]$Rdp, [switch]$Accept, [switch]$Remove)
$rdKey = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services'
if ($Remove) { Get-Process mstsc -ErrorAction Ignore | Stop-Process -Force; Remove-ItemProperty $rdKey TrustedCertThumbprints -ErrorAction Ignore; 'REMOVE=OK'; return }
$ProgressPreference = 'SilentlyContinue'
$a = @{ UseBasicParsing = $true; MaximumRedirection = 20; SessionVariable = 's'; TimeoutSec = 40 }
if ($CertIssuer) {
  for ($i = 0; $i -lt 20; $i++) {
    $c = Get-ChildItem Cert:\CurrentUser\My | Where-Object { $_.Issuer -match $CertIssuer -and $_.HasPrivateKey } | Select-Object -First 1
    if ($c) { break }; if ($i % 4 -eq 1) { certutil -user -pulse | Out-Null }; Start-Sleep 5
  }
  if (-not $c) { 'CERT=NO'; return }; "CERT=$($c.Subject)"; $a.Certificate = $c
}
function At($r) { $r.BaseResponse.ResponseUri }
# 폼 하나를 읽어 { 주소, 숨은 값 }
function Form($r, [string]$pat) {
  $f = [regex]::Matches($r.Content, '(?is)<form\b(.*?)>(.*?)</form>') | Where-Object { $_.Value -match $pat } | Select-Object -First 1
  if (-not $f) { return $null }
  $act = if ($f.Groups[1].Value -match '(?i)\baction\s*=\s*"([^"]*)"') { [Net.WebUtility]::HtmlDecode($Matches[1]) } else { '' }
  $v = @{}
  foreach ($m in [regex]::Matches($f.Groups[2].Value, '(?is)<input\b[^>]*>')) {
    if ($m.Value -match '(?i)\bname\s*=\s*"([^"]+)"') { $n = $Matches[1]; $v[$n] = $(if ($m.Value -match '(?is)\bvalue\s*=\s*"([^"]*)"') { [Net.WebUtility]::HtmlDecode($Matches[1]) } else { '' }) }
  }
  return @{ url = $(if ($act) { New-Object Uri((At $r), $act) } else { At $r }); v = $v }
}
# 원격 데스크톱 서버가 내미는 인증서의 이름·발급자가 맞는지
function RdpCert([string]$srv) {
  try {
    $t = New-Object Net.Sockets.TcpClient $srv, 3389; $n = $t.GetStream(); [byte[]]$q = 3, 0, 0, 19, 14, 0xE0, 0, 0, 0, 0, 0, 1, 0, 8, 0, 3, 0, 0, 0; $n.Write($q, 0, 19); $b = New-Object byte[] 19; [void]$n.Read($b, 0, 19)
    $script:rc = $null; $script:re = ''
    $x = New-Object Net.Security.SslStream $n, $false, { param($o, $c, $h, $e) $script:rc = New-Object Security.Cryptography.X509Certificates.X509Certificate2 $c; $script:re = "$e"; $true }
    $x.AuthenticateAsClient($srv, $null, 'Tls12', $false); $x.Dispose(); $t.Close()
    if ($script:re -eq 'None') { 'OK' } else { "NO $($script:re) ($($script:rc.Subject))" }
  } catch { "NO $($_.Exception.Message)" }
}
# "원격 컴퓨터의 ID를 확인할 수 없습니다" 창의 예 단추(번호 14004). 도메인 밖의 PC는 CA의 해지 목록(LDAP)을 못 읽어 인증서가 맞아도 이 창이 뜬다
function RdpYes {
  foreach ($w in [Windows.Automation.AutomationElement]::RootElement.FindAll('Children', [Windows.Automation.Condition]::TrueCondition)) {
    if ((Get-Process -Id $w.Current.ProcessId -ErrorAction Ignore).Name -ne 'mstsc') { continue }
    $b = [Wsc.Win]::GetDlgItem([IntPtr]$w.Current.NativeWindowHandle, 14004); if ($b -ne [IntPtr]::Zero) { [void][Wsc.Win]::PostMessage($b, 0xF5, [IntPtr]::Zero, [IntPtr]::Zero); return $true }
  }
  return $false
}
# 원격 프로그램(RemoteApp)의 창 제목 — mstsc가 만든 RAIL_WINDOW
function RailTitle {
  foreach ($w in [Windows.Automation.AutomationElement]::RootElement.FindAll('Children', [Windows.Automation.Condition]::TrueCondition)) {
    if ($w.Current.ClassName -like 'RAIL_WINDOW*' -and $w.Current.Name) { return $w.Current.Name }
  }
}
# RD 웹 아이콘 열기: 연결 파일을 받아 로그온 정보를 넣고 mstsc로 연다. 브라우저에서 아이콘을 누르고 "연결"을 누르는 것과 같다
function Rdp($r, $app) {
  if (-not $app) { "CONN=NO '$Rdp' 아이콘 없음"; return }
  $f = "$env:TEMP\wsc-rd.rdp"; Invoke-WebRequest (New-Object Uri((At $r), $app.u)) -WebSession $s -UseBasicParsing -TimeoutSec 40 -OutFile $f
  $t = Get-Content $f -Raw; $srv = [regex]::Match($t, '(?m)^full address:s:([^\s:]+)').Groups[1].Value
  $sg = [regex]::Match($t, '(?m)^signature:s:(.+)$').Groups[1].Value -replace '\s', ''; $sign = '없음'
  if ($sg) {   # 서명한 게시자를 "다시 묻지 않음"으로 둔다 — 화면의 신뢰 물음을 대신한다. 인증서 자체를 믿는지는 따로 찍는다
    Add-Type -AssemblyName System.Security; $b = [Convert]::FromBase64String($sg); $cms = New-Object Security.Cryptography.Pkcs.SignedCms; $cms.Decode([byte[]]$b[12..($b.Length - 1)])
    $c = $cms.SignerInfos[0].Certificate; $ch = New-Object Security.Cryptography.X509Certificates.X509Chain; $ch.ChainPolicy.RevocationMode = 'NoCheck'; $sign = if ($ch.Build($c)) { 'OK' } else { 'NO ' + $ch.ChainStatus[0].Status }
    if (-not (Test-Path $rdKey)) { New-Item $rdKey -Force | Out-Null }; Set-ItemProperty $rdKey TrustedCertThumbprints $c.Thumbprint
  }
  $cert = RdpCert $srv; "RDP=$srv SIGN=$sign CERT=$cert"; Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  Add-Type -Namespace Wsc -Name Win -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr h, int id); [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);'
  cmdkey "/generic:TERMSRV/$srv" "/user:$User" "/pass:$Pw" | Out-Null
  $own = @([Net.Dns]::GetHostAddresses($srv) | ForEach-Object { "$_" }); Get-Process mstsc -ErrorAction Ignore | Stop-Process -Force
  Start-Process mstsc.exe "`"$f`""; $last = ''; $n = 0; $yes = $Accept -or $cert -eq 'OK'
  if ($t -match '(?m)^remoteapplicationmode:i:1') {
    for ($i = 0; $i -lt 60 -and -not ($last = RailTitle); $i++) { Start-Sleep 3; if ($yes) { [void](RdpYes) } }
    if ($last) { "CONN=$last" } else { "CONN=NO 원격 프로그램 창이 뜨지 않음" + $($w = Get-Process mstsc -ErrorAction Ignore | Select-Object -First 1; if ($w) { " (창: $($w.MainWindowTitle))" } else { ' (원격 데스크톱이 닫힘)' }) }
    cmdkey "/delete:TERMSRV/$srv" | Out-Null; Remove-Item $f -ErrorAction Ignore; return
  }
  for ($i = 0; $i -lt 60 -and $n -lt 5; $i++) {   # 연결 브로커가 넘겨준 컴퓨터에 15초 넘게 붙어 있으면 접속된 것
    Start-Sleep 3; if ($yes -and -not $last -and (RdpYes)) { continue }; $ip = "$(Get-NetTCPConnection -State Established -RemotePort 3389 -ErrorAction Ignore | Where-Object { $own -notcontains $_.RemoteAddress } | Select-Object -First 1 -ExpandProperty RemoteAddress)"
    if ($ip -and $ip -eq $last) { $n++ } else { $n = 0 }; $last = $ip
  }
  $(if ($n -ge 5) { "CONN=$last" } else { "CONN=NO 가상 데스크톱에 붙지 못함" + $($w = Get-Process mstsc -ErrorAction Ignore | Select-Object -First 1; if ($w) { " (창: $($w.MainWindowTitle))" } else { ' (원격 데스크톱이 닫힘)' }) }); cmdkey "/delete:TERMSRV/$srv" | Out-Null; Remove-Item $f -ErrorAction Ignore
}
try {
  $r = Invoke-WebRequest $Url @a
  $rd = if ($User) { Form $r 'name="?DomainUserName' }
  if ($rd) {
    "LOGIN=$((At $r).GetLeftPart('Path'))"
    $rd.v['DomainUserName'] = $User; $rd.v['UserPass'] = $Pw; $rd.v['MachineType'] = 'private'
    $r = Invoke-WebRequest $rd.url -Method Post -WebSession $s -UseBasicParsing -MaximumRedirection 20 -TimeoutSec 60 -Body $rd.v
    if (Form $r 'name="?DomainUserName') { "WEB=NO 로그인 거부 $((At $r).GetLeftPart('Path'))"; return }
    $apps = @([regex]::Matches($r.Content, '(?is)<Resource\b[^>]*>.*?</Resource>') | ForEach-Object {
      if ($_.Value -match '(?is)^<Resource\b[^>]*\bTitle="([^"]*)"') { $n = [Net.WebUtility]::HtmlDecode($Matches[1]); if ($_.Value -match '(?is)<ResourceFile\b[^>]*\bURL="([^"]+)"') { [pscustomobject]@{ n = $n; u = [Net.WebUtility]::HtmlDecode($Matches[1]) } } } })
    $apps | ForEach-Object { "APP=$($_.n)" }
    "WEB=$($r.StatusCode)"; if ($Rdp) { Rdp $r ($apps | Where-Object { $_.n -eq $Rdp } | Select-Object -First 1) }; return
  } elseif ($User) {
    $f = Form $r 'name="?UserName'
    if (-not $f) { "LOGIN=NO $(At $r)" }
    else {
      "LOGIN=$((At $r).GetLeftPart('Path'))"
      $r = Invoke-WebRequest $f.url -Method Post -WebSession $s -UseBasicParsing -MaximumRedirection 20 -TimeoutSec 40 -Body @{ UserName = $User; Password = $Pw; AuthMethod = 'FormsAuthentication' }
      # WS-Federation이면 토큰이 든 숨은 폼이 한 번 더 온다(브라우저는 스크립트로 저절로 보냄)
      for ($i = 0; $i -lt 3 -and ($f = Form $r 'name="?(wresult|SAMLResponse)'); $i++) { $r = Invoke-WebRequest $f.url -Method Post -WebSession $s -UseBasicParsing -MaximumRedirection 20 -TimeoutSec 40 -Body $f.v }
      if (Form $r 'name="?UserName') { "WEB=NO 로그인 거부 $((At $r).GetLeftPart('Path'))"; return }
    }
  }
  $t = $r.Content; if ($t -is [byte[]]) { $t = [Text.Encoding]::UTF8.GetString($t) }
  $t = [Net.WebUtility]::HtmlDecode(($t -replace '(?is)<(script|style)\b.*?</\1>', ' ' -replace '<[^>]+>', ' ' -replace '\s+', ' ')).Trim()
  "WEB=$($r.StatusCode) " + $t.Substring(0, [Math]::Min(300, $t.Length))
} catch {
  $x = $_.Exception; $w = $x.Response
  if ($w) { "WEB=$([int]$w.StatusCode) $($w.StatusDescription)" } else { while ($x.InnerException) { $x = $x.InnerException }; "WEB=NO $($x.Message)" }
}
$p = [Net.ServicePointManager]::FindServicePoint([Uri]$Url); if ($p.Certificate) { "ISSUER=$($p.Certificate.Issuer)" }
