# Hyper-V 안의 VM(계획.json template: hyperv)에서 스크립트 실행: 부모 VM(vmrun) → PowerShell Direct(Invoke-Command -VMName)
#   부모의 C:\Windows\Temp\wsc-nested.ps1 을 돌리는 래퍼 텍스트를 만든다. 안쪽 결과 파일($outF)을 부모의 같은 경로로 가져온다
function NestedWrap([string]$vm, [string]$scriptF, [string]$outF, [string[]]$users, [string]$pw) {
  # 도메인에 가입하면 "Administrator"만으로는 거부된다 → 안쪽 VM 이름을 붙인다
  $users = @($users | ForEach-Object { if ($_ -match '\\') { $_ } else { "$vm\$_"; $_ } })
  $u = ($users | ForEach-Object { "'$_'" }) -join ','
  return @"
`$ProgressPreference = 'SilentlyContinue'
Remove-Item '$outF' -ErrorAction Ignore
`$pw = ConvertTo-SecureString '$pw' -AsPlainText -Force
if (-not (Get-VM '$vm' -ErrorAction Ignore)) { exit 1 }   # 그 VM이 아직 없다(만드는 단계가 실패 등) → 15분 기다리지 않는다
if ((Get-VM '$vm' -ErrorAction Ignore).State -ne 'Running') { Start-VM '$vm' -ErrorAction Ignore }
`$s = `$null; `$t0 = Get-Date
while (-not `$s -and ((Get-Date) - `$t0).TotalSeconds -lt 900) {
  foreach (`$u in $u) { `$s = New-PSSession -VMName '$vm' -Credential (New-Object PSCredential(`$u, `$pw)) -ErrorAction Ignore; if (`$s) { break } }
  if (-not `$s) { Start-Sleep 5 }
}
if (-not `$s) { exit 1 }
if ('$scriptF' -eq 'REBOOT') {
  `$b = Invoke-Command -Session `$s { (Get-CimInstance Win32_OperatingSystem).LastBootUpTime }
  Invoke-Command -Session `$s { Restart-Computer -Force } -ErrorAction Ignore; Remove-PSSession `$s -ErrorAction Ignore; `$ok = `$false; `$t0 = Get-Date
  while (-not `$ok -and ((Get-Date) - `$t0).TotalSeconds -lt 900) { Start-Sleep 10; foreach (`$u in $u) { `$n = Invoke-Command -VMName '$vm' -Credential (New-Object PSCredential(`$u, `$pw)) { (Get-CimInstance Win32_OperatingSystem).LastBootUpTime } -ErrorAction Ignore; if (`$n -and `$n -gt `$b) { `$ok = `$true; break } } }
  if (`$ok) { 'OK' | Set-Content '$outF' }; exit 0
}
`$outF = '$outF'
Invoke-Command -Session `$s { Remove-Item `$using:outF -ErrorAction Ignore }
Copy-Item '$scriptF' -Destination C:\Windows\Temp\wsc-in.ps1 -ToSession `$s -Force
Invoke-Command -Session `$s { powershell -NoProfile -ExecutionPolicy Bypass -File C:\Windows\Temp\wsc-in.ps1 } | Out-Null
Copy-Item '$outF' -Destination '$outF' -FromSession `$s -Force
Remove-PSSession `$s
"@
}
