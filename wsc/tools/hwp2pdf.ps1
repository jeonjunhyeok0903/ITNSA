param([string]$ListFile, [switch]$StripRed)
# 각 줄: 원본경로<TAB>출력PDF경로[<TAB>delete|recolor|hybrid]
# -StripRed : 원본 → 임시 HWPX(한컴 COM) → tools/strip_red.js로 적색 글자 삭제 → PDF
#   3번째 칸이 hybrid면 점수표 적색만 삭제하고 나머지 적색은 검정, recolor면 적색을 지우지 않고 검정으로만 바꾼다(예: 2025-3 채점기준표의 적색은 기대 출력 강조)
$ErrorActionPreference = 'Stop'
$node = (Get-Command node).Source
$strip = Join-Path $PSScriptRoot 'strip_red.js'
$tmp = Join-Path $env:TEMP 'wsc_hwpx'
New-Item -ItemType Directory -Force $tmp | Out-Null
$hwp = New-Object -ComObject HWPFrame.HwpObject
try { $null = $hwp.RegisterModule('FilePathCheckDLL', 'FilePathCheckerModule') } catch {}
$null = $hwp.SetMessageBoxMode(0x00020000 -bor 0x00000010 -bor 0x00000100)
function Open-Doc($p) { foreach ($k in 1..3) { if ($hwp.Open($p, '', 'forceopen:true;suspendpassword:true;versionwarning:false')) { return $true }; $null = $hwp.Clear(1); Start-Sleep -Milliseconds 800 }; return $false }
$i = 0
foreach ($line in [IO.File]::ReadAllLines($ListFile, [Text.Encoding]::UTF8)) {
  if (-not $line.Trim()) { continue }
  $src, $dst, $opt = $line -split "`t"
  if ($src -notmatch '\.hwpx?$') { continue }
  try {
    New-Item -ItemType Directory -Force -Path (Split-Path $dst) | Out-Null
    $open = $src
    if ($StripRed) {
      $i++
      $a = Join-Path $tmp "a$i.hwpx"; $b = Join-Path $tmp "b$i.hwpx"
      Remove-Item $a, $b -ErrorAction SilentlyContinue
      if (-not (Open-Doc $src)) { "FAIL open: $src"; continue }
      $null = $hwp.SaveAs($a, 'HWPX', ''); $null = $hwp.Clear(1)
      $args2 = @($strip, 'hwpx', $a, $b)
      if ($opt -eq 'recolor') { $args2 += '--recolor' } elseif ($opt -eq 'hybrid') { $args2 += '--hybrid' }
      & $node @args2
      if (-not (Test-Path $b)) { "FAIL strip: $src"; continue }
      $open = $b
    }
    $ok = Open-Doc $open
    if (-not $ok) { "FAIL open: $open"; continue }
    $ok2 = $hwp.SaveAs($dst, 'PDF', '')
    "$(if ($ok2) {'OK'} else {'FAIL save'}): $dst"
    $null = $hwp.Clear(1)
  } catch { "ERR $src : $($_.Exception.Message)" }
}
$hwp.Quit()
