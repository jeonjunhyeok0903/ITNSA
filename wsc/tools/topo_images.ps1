# 4과제 원본 토폴로지 그림 → data/topo/<id>.jpg (생성기 과제지 부록용)
# 기출 원본은 읽기만 한다. PDF는 tools/pdfpage.ps1(WinRT)로 페이지를 렌더링한 뒤 구성도 영역만 자른다.
# 사용법: powershell -File tools\topo_images.ps1 [-Only 2019-4]   (-Only: 이름이 그 글자로 시작하는 그림만 만든다)
param([string]$Only = '')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
# 기출 원본 폴더: 환경변수 WSC_ORIGINALS → 위로 올라가며 찾기 → 바탕화면 (tools/originals.js와 같은 순서)
$src = $env:WSC_ORIGINALS
if (-not $src) { $d = $root; while ($d -and -not $src) { if (Test-Path (Join-Path $d '전국기능경기대회')) { $src = Join-Path $d '전국기능경기대회' }; $d = Split-Path -Parent $d } }
if (-not $src) { $src = Join-Path ([Environment]::GetFolderPath('Desktop')) '전국기능경기대회' }
$out = Join-Path $root 'data\topo'; New-Item -ItemType Directory -Force $out | Out-Null
$tmp = Join-Path $env:TEMP 'wsc_topo'; New-Item -ItemType Directory -Force $tmp | Out-Null

function Save-Jpeg([string]$in, [string]$dst, [double[]]$crop = @(0, 0, 1, 1), [int]$maxW = 1500) {
  if ($Only -and -not (Split-Path -Leaf $dst).StartsWith($Only)) { return }
  $img = [System.Drawing.Image]::FromFile($in)
  $x = [int]($img.Width * $crop[0]); $y = [int]($img.Height * $crop[1])
  $w = [int]($img.Width * ($crop[2] - $crop[0])); $h = [int]($img.Height * ($crop[3] - $crop[1]))
  $scale = [Math]::Min(1.0, $maxW / $w)
  $bmp = New-Object System.Drawing.Bitmap ([int]($w * $scale)), ([int]($h * $scale))
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.Clear([System.Drawing.Color]::White)
  $g.InterpolationMode = 'HighQualityBicubic'
  $g.DrawImage($img, (New-Object System.Drawing.Rectangle 0, 0, $bmp.Width, $bmp.Height), (New-Object System.Drawing.Rectangle $x, $y, $w, $h), 'Pixel')
  $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
  $ep = New-Object System.Drawing.Imaging.EncoderParameters 1
  $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), 82L
  $bmp.Save($dst, $codec, $ep); $g.Dispose(); $bmp.Dispose(); $img.Dispose()
  Write-Output ("{0}  {1:N0} KB" -f $dst, ((Get-Item $dst).Length / 1KB))
}
# 구성도가 여러 장인 과제(2019-4 서울): 2열로 이어 붙인 한 장을 만든다
function Join-Images([string[]]$files, [string]$dst, [int]$cellW = 1100, [int]$gap = 24) {
  if ($Only -and -not (Split-Path -Leaf $dst).StartsWith($Only)) { return }
  $imgs = @($files | ForEach-Object { [System.Drawing.Image]::FromFile($_) })
  $rows = [Math]::Ceiling($imgs.Count / 2); $hs = @()
  for ($r = 0; $r -lt $rows; $r++) { $m = 0; foreach ($i in (2 * $r), (2 * $r + 1)) { if ($i -lt $imgs.Count) { $m = [Math]::Max($m, [int]($imgs[$i].Height * [Math]::Min(1.0, $cellW / $imgs[$i].Width))) } }; $hs += $m }
  $bmp = New-Object System.Drawing.Bitmap (2 * $cellW + 3 * $gap), ([int](($hs | Measure-Object -Sum).Sum + ($rows + 1) * $gap))
  $g = [System.Drawing.Graphics]::FromImage($bmp); $g.Clear([System.Drawing.Color]::White); $g.InterpolationMode = 'HighQualityBicubic'
  $y = $gap
  for ($r = 0; $r -lt $rows; $r++) {
    foreach ($i in (2 * $r), (2 * $r + 1)) { if ($i -lt $imgs.Count) { $k = [Math]::Min(1.0, $cellW / $imgs[$i].Width); $g.DrawImage($imgs[$i], (New-Object System.Drawing.Rectangle ($gap + ($i % 2) * ($cellW + $gap)), $y, ([int]($imgs[$i].Width * $k)), ([int]($imgs[$i].Height * $k)))) } }
    $y += $hs[$r] + $gap
  }
  $tmpPng = Join-Path $tmp 'join.png'; $bmp.Save($tmpPng, [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose(); $imgs | ForEach-Object { $_.Dispose() }
  Save-Jpeg $tmpPng $dst @(0, 0, 1, 1) 2300
}
function Pdf-Page([string]$pdf, [int]$page, [string]$name) {
  if ($Only -and -not $name.StartsWith($Only)) { return '' }
  $d = Join-Path $tmp $name
  powershell -NoProfile -File (Join-Path $PSScriptRoot 'pdfpage.ps1') $pdf $d $page 2400 | Out-Null
  Join-Path $d ("page{0:D2}.png" -f $page)
}
$c = Join-Path $root 'corpus'
$s19 = Join-Path $c '2019 전국\4과제'
Join-Images @(1..5 | ForEach-Object { Join-Path $s19 "서울\(서울)4과제_과제지 및 채점기준_최종.hwp.images\BIN000$_.png" }) (Join-Path $out '2019-4-서울.jpg')
Save-Jpeg (Join-Path $s19 '경북\경북_4과제_FINAL.hwp.images\BIN0001.bmp') (Join-Path $out '2019-4-경북.jpg')
Save-Jpeg (Join-Path $s19 '부산\4과제.docx.images\image1.png') (Join-Path $out '2019-4-부산.jpg')
Save-Jpeg (Join-Path $s19 '충북\4과제.docx.images\image1.png') (Join-Path $out '2019-4-충북.jpg')
Save-Jpeg (Join-Path $c '2020 전국\4과제\1. 인천\2020 인천 4과제 문제지.hwp.images\BIN0001.PNG') (Join-Path $out '2020-4.jpg')
Save-Jpeg (Join-Path $c '2021 전국\4과제\서울_4과제\4과제 문제지.docx.images\image1.png') (Join-Path $out '2021-4.jpg')
Save-Jpeg (Join-Path $c '2022 전국(채점지X)\4과제\4과제 과제지.hwp.images\BIN0001.png') (Join-Path $out '2022-4.jpg')
Save-Jpeg (Pdf-Page (Join-Path $src '2023 전국\4과제\23년_IT네트워크시스템_전국기능경기대회_4과제_과제지.pdf') 4 '2023-4') (Join-Path $out '2023-4.jpg') @(0.07, 0.17, 0.93, 0.82)
Save-Jpeg (Join-Path $c '2024 전국\4과제\전국_24년도_광주_4과제_과제.hwp.images\BIN0001.bmp') (Join-Path $out '2024-4.jpg')
Save-Jpeg (Pdf-Page (Join-Path $src '2025년 전국\샘플\4 과제\2026 지방 3과제 과제지.pdf') 7 '2025-4') (Join-Path $out '2025-4.jpg') @(0.05, 0.19, 0.95, 0.93)
