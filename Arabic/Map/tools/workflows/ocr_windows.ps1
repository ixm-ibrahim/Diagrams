param([string]$InDir, [string]$OutFile, [string]$Lang = "ar-SA", [int]$Start = 1, [int]$End = 0)
# Windows built-in OCR (Windows.Media.Ocr) over every pNNN.png in $InDir; one JSON line per page.
[Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime] | Out-Null
[Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime] | Out-Null
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}
$language = New-Object Windows.Globalization.Language $Lang
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($language)
if ($null -eq $engine) { throw "No OCR engine for $Lang" }
$files = Get-ChildItem -Path $InDir -Filter "p*.png" | Sort-Object Name
if ($End -gt 0) { $files = $files | Where-Object { [int]($_.BaseName.Substring(1)) -ge $Start -and [int]($_.BaseName.Substring(1)) -le $End } }
$sw = New-Object System.IO.StreamWriter($OutFile, $false, (New-Object System.Text.UTF8Encoding $false))
$n = 0
foreach ($f in $files) {
  $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($f.FullName)) ([Windows.Storage.StorageFile])
  $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
  $lines = @()
  foreach ($line in $result.Lines) {
    $xs = @(); $ys = @(); $x2 = @(); $y2 = @(); $ws = @()
    foreach ($w in $line.Words) { $r = $w.BoundingRect; $xs += $r.X; $ys += $r.Y; $x2 += ($r.X + $r.Width); $y2 += ($r.Y + $r.Height); $ws += [pscustomobject]@{ t = $w.Text; x = [int]$r.X; w = [int]$r.Width } }
    $lines += [pscustomobject]@{ x = ($xs | Measure-Object -Minimum).Minimum; y = ($ys | Measure-Object -Minimum).Minimum; r = ($x2 | Measure-Object -Maximum).Maximum; b = ($y2 | Measure-Object -Maximum).Maximum; words = $ws }
  }
  $obj = [pscustomobject]@{ page = [int]($f.BaseName.Substring(1)); w = $bitmap.PixelWidth; h = $bitmap.PixelHeight; angle = $result.TextAngle; lines = $lines }
  $sw.WriteLine(($obj | ConvertTo-Json -Compress -Depth 5))
  $bitmap.Dispose(); $stream.Dispose()
  $n++
  if ($n % 25 -eq 0) { Write-Host "ocr $n / $($files.Count)" }
}
$sw.Close()
Write-Host "done $n pages -> $OutFile"
