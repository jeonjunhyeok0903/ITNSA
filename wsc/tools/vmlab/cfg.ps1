# 풀이 랩 설정 읽기: config.json(저장소 공용) 위에 config.local.json(이 PC만, .gitignore)을 덮어씀 — 2026-12-14
#   PC마다 다른 값(vmrun 경로·vmRoot·템플릿 vmx·ISO 경로 등)만 config.local.json에 적으면 됨. 형식은 config.local.example.json
#   객체는 키별로 합치고(예: templates.debian-cli.vmx만 바꾸기), 값·배열은 통째로 바꿈
function Merge-WscObject($base, $over) {
  foreach ($p in $over.PSObject.Properties) {
    $b = $base.PSObject.Properties[$p.Name]
    if ($b -and ($b.Value -is [System.Management.Automation.PSCustomObject]) -and ($p.Value -is [System.Management.Automation.PSCustomObject])) { Merge-WscObject $b.Value $p.Value }
    elseif ($b) { $base.($p.Name) = $p.Value }
    else { $base | Add-Member -NotePropertyName $p.Name -NotePropertyValue $p.Value }
  }
}
# 그 장비가 들어 있는 AD 도메인의 관리자("LYON\Administrator"). 계획.json 장비의 adDomain(자식 도메인 등)이 먼저, 없으면 과제 전체의 adDomain. 도메인이 없으면 $null
function Get-WscAdAdmin($plan, $h) {
  $d = if ($h -and $h.adDomain) { $h.adDomain } else { $plan.adDomain }
  if ($d) { return (($d -split '\.')[0].ToUpper() + '\Administrator') }
}
function Get-WscConfig([string]$dir) {
  $cfg = Get-Content -Raw -Encoding UTF8 (Join-Path $dir 'config.json') | ConvertFrom-Json
  $lf = Join-Path $dir 'config.local.json'
  if (Test-Path -LiteralPath $lf) { Merge-WscObject $cfg (Get-Content -Raw -Encoding UTF8 $lf | ConvertFrom-Json) }
  return $cfg
}
# 기대 줄 가운데 출력에 없는 것. 같은 기대가 k번 적혀 있으면(라우터 세 대에 같은 확인) k번 나와야 맞다 — 전에는 한 대만 답해도 O였다(2026-12-25 랩 603)
function Get-WscMiss([string[]]$expect, [string]$body) {
  $n = New-Object 'Collections.Generic.Dictionary[string,int]'   # \s와 \S를 가려야 하므로 대소문자를 구분하는 표
  foreach ($e in $expect) { $k = 0; [void]$n.TryGetValue($e, [ref]$k); $n[$e] = ++$k; if ([regex]::Matches($body, "(?im)$e").Count -lt $k) { $e } }
}
# vmrun은 로그온 없이 실행해 사용자 프로필이 없다 → 프로필이 있어야 되는 명령(사용자 인증서 저장소, 파일 히스토리 상태) 앞에서 게스트에 돌리는 글.
# 같은 계정으로 프로필을 불러온 프로세스를 10분 띄워 둔다(사람이 로그온해서 하는 것과 같은 상태, 2026-12-25 랩 933·506)
function Get-WscProfileScript([string]$pw) { "Start-Process powershell.exe -Credential (New-Object PSCredential((whoami), (ConvertTo-SecureString '$pw' -AsPlainText -Force))) -LoadUserProfile -WindowStyle Hidden -WorkingDirectory C:\Windows -ArgumentList '-NoProfile','-Command','Start-Sleep 600'; Start-Sleep 5" }
# LAN 세그먼트 이름 → pvnID (lab.ps1이 만들 때와 grade.ps1이 망을 옮길 때 같은 값)
function Hash([string]$s) { [Security.Cryptography.MD5]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($s)) }
function PvnId([string]$name) { $x = (Hash ("WSC:" + $name)) | ForEach-Object { $_.ToString('x2') }; ($x[0..7] -join ' ') + '-' + ($x[8..15] -join ' ') }

# 부드럽게 끄기. 게스트가 답하지 않으면 vmrun이 끝나지 않고 계속 기다린다(2026-12-28 새벽, 랩 두 개가 여기서 8시간 멈춤)
# → $sec초 뒤 그 vmrun만 멈추고 강제로 끈다. 안에 VM이 있는 Hyper-V 장비는 정상일 때도 2분쯤 걸려 넉넉히 10분. 강제로 껐으면 $true
function Stop-WscVm([string]$vmrun, [string]$v, [int]$sec = 600) {
  $p = Start-Process -FilePath $vmrun -ArgumentList ('-T ws stop "{0}" soft' -f $v) -PassThru -WindowStyle Hidden
  if ($p.WaitForExit($sec * 1000)) { return $false }
  try { $p.Kill() } catch {}; & $vmrun -T ws stop $v hard 2>&1 | Out-Null; return $true
}
