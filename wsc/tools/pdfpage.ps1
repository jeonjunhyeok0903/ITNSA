# PDF 페이지 → PNG (Windows 내장 WinRT Windows.Data.Pdf 사용, 무료)
# 사용법: powershell -File tools/pdfpage.ps1 <pdf> <출력폴더> [페이지번호(1부터, 생략=전체)] [폭px=1600]
param([string]$Pdf, [string]$OutDir, [int]$Page = 0, [int]$Width = 1600)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
$asTaskA = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' } | Select-Object -First 1
function Await($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); $task.Wait(); $task.Result }
$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync((Resolve-Path $Pdf).Path)) ([Windows.Storage.StorageFile])
$doc = Await ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
New-Item -ItemType Directory -Force $OutDir | Out-Null
$pages = if ($Page -gt 0) { @($Page - 1) } else { 0..($doc.PageCount - 1) }
foreach ($i in $pages) {
  $p = $doc.GetPage($i)
  $opt = New-Object Windows.Data.Pdf.PdfPageRenderOptions
  $opt.DestinationWidth = $Width
  $ms = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
  $asTaskA.Invoke($null, @($p.RenderToStreamAsync($ms, $opt))).Wait()
  $out = Join-Path $OutDir ("page{0:D2}.png" -f ($i + 1))
  $fs = [System.IO.File]::Create($out)
  $ms.Seek(0); $s = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($ms); $s.CopyTo($fs); $fs.Close()
  Write-Output $out
}
Write-Output ("pages=" + $doc.PageCount)
