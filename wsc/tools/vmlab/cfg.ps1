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
# LAN 세그먼트 이름 → pvnID (lab.ps1이 만들 때와 grade.ps1이 망을 옮길 때 같은 값)
function Hash([string]$s) { [Security.Cryptography.MD5]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($s)) }
function PvnId([string]$name) { $x = (Hash ("WSC:" + $name)) | ForEach-Object { $_.ToString('x2') }; ($x[0..7] -join ' ') + '-' + ($x[8..15] -join ' ') }
