Add-Type -AssemblyName System.Drawing

function Fill-RoundRect($graphics, $brush, [int]$x, [int]$y, [int]$width, [int]$height, [int]$radius) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $diameter = [Math]::Max(2, $radius * 2)
  if ($diameter -gt $width) { $diameter = $width }
  if ($diameter -gt $height) { $diameter = $height }
  $path.AddArc($x, $y, $diameter, $diameter, 180, 90)
  $path.AddArc($x + $width - $diameter, $y, $diameter, $diameter, 270, 90)
  $path.AddArc($x + $width - $diameter, $y + $height - $diameter, $diameter, $diameter, 0, 90)
  $path.AddArc($x, $y + $height - $diameter, $diameter, $diameter, 90, 90)
  $path.CloseFigure()
  $graphics.FillPath($brush, $path)
  $path.Dispose()
}

function Draw-Pocket([int]$size) {
  $bitmap = New-Object System.Drawing.Bitmap $size, $size
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.Clear([System.Drawing.Color]::Transparent)

  $outline = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 244, 247, 250))
  $body = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 62, 92, 118))
  $flap = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 47, 72, 96))
  $shield = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 232, 238, 244))
  $hole = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 36, 49, 64))

  $pad = [Math]::Max(1, [int][Math]::Round($size * 0.06))
  $outerX = $pad
  $outerY = [int][Math]::Round($size * 0.16)
  $outerW = $size - ($pad * 2)
  $outerH = $size - $outerY - $pad
  $radius = [Math]::Max(2, [int][Math]::Round($size * 0.22))
  Fill-RoundRect $graphics $outline $outerX $outerY $outerW $outerH $radius

  $inset = [Math]::Max(1, [int][Math]::Round($size * 0.055))
  $bodyX = $outerX + $inset
  $bodyY = $outerY + $inset
  $bodyW = $outerW - ($inset * 2)
  $bodyH = $outerH - ($inset * 2)
  Fill-RoundRect $graphics $body $bodyX $bodyY $bodyW $bodyH ([Math]::Max(2, $radius - $inset))

  $flapH = [Math]::Max(2, [int][Math]::Round($size * 0.16))
  $flapPath = New-Object System.Drawing.Drawing2D.GraphicsPath
  $flapPath.AddArc($bodyX, $bodyY, [Math]::Max(2, ($radius - $inset) * 2), [Math]::Max(2, ($radius - $inset) * 2), 180, 90)
  $flapPath.AddArc($bodyX + $bodyW - [Math]::Max(2, ($radius - $inset) * 2), $bodyY, [Math]::Max(2, ($radius - $inset) * 2), [Math]::Max(2, ($radius - $inset) * 2), 270, 90)
  $flapPath.AddLine($bodyX + $bodyW, $bodyY + $flapH, $bodyX, $bodyY + $flapH)
  $flapPath.CloseFigure()
  $graphics.FillPath($flap, $flapPath)
  $flapPath.Dispose()

  $shieldW = [int][Math]::Round($bodyW * 0.46)
  $shieldH = [int][Math]::Round($bodyH * 0.62)
  $shieldX = $bodyX + [int](($bodyW - $shieldW) / 2)
  $shieldY = $bodyY + $flapH + [Math]::Max(1, [int]($size * 0.04))
  $shieldPath = New-Object System.Drawing.Drawing2D.GraphicsPath
  $shieldPath.AddArc($shieldX, $shieldY, $shieldW, [int]($shieldH * 0.72), 180, 180)
  $shieldPath.AddLine($shieldX + $shieldW, $shieldY + [int]($shieldH * 0.36), $shieldX + [int]($shieldW / 2), $shieldY + $shieldH)
  $shieldPath.CloseFigure()
  $graphics.FillPath($shield, $shieldPath)
  $shieldPath.Dispose()

  $holeSize = [Math]::Max(2, [int][Math]::Round($size * 0.09))
  $holeX = $shieldX + [int](($shieldW - $holeSize) / 2)
  $holeY = $shieldY + [int]($shieldH * 0.28)
  $graphics.FillEllipse($hole, $holeX, $holeY, $holeSize, $holeSize)
  $stemW = [Math]::Max(1, [int][Math]::Round($holeSize * 0.45))
  $stemH = [Math]::Max(2, [int][Math]::Round($size * 0.08))
  $graphics.FillRectangle($hole, $holeX + [int](($holeSize - $stemW) / 2), $holeY + $holeSize - 1, $stemW, $stemH)

  $graphics.Dispose()
  $outline.Dispose()
  $body.Dispose()
  $flap.Dispose()
  $shield.Dispose()
  $hole.Dispose()
  return $bitmap
}

$root = Split-Path -Parent $PSScriptRoot
$resourceDir = Join-Path $root 'resources'
New-Item -ItemType Directory -Force -Path $resourceDir | Out-Null

foreach ($size in 16, 24, 32, 48, 256) {
  $image = Draw-Pocket $size
  $target = Join-Path $resourceDir ("icon-{0}.png" -f $size)
  $image.Save($target, [System.Drawing.Imaging.ImageFormat]::Png)
  $image.Dispose()
}

Copy-Item (Join-Path $resourceDir 'icon-256.png') (Join-Path $resourceDir 'icon.png') -Force
Copy-Item (Join-Path $resourceDir 'icon-32.png') (Join-Path $resourceDir 'tray.png') -Force
Copy-Item (Join-Path $resourceDir 'icon-16.png') (Join-Path $resourceDir 'tray-16.png') -Force

$preview = New-Object System.Drawing.Bitmap 640, 280
$previewGraphics = [System.Drawing.Graphics]::FromImage($preview)
$previewGraphics.Clear([System.Drawing.Color]::FromArgb(255, 238, 242, 246))
$dark = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 32, 36, 42))
$previewGraphics.FillRectangle($dark, 320, 0, 320, 280)
$dark.Dispose()
function Paste-Icon($graphics, $file, $x, $y, $box) {
  $source = [System.Drawing.Image]::FromFile($file)
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
  $graphics.DrawImage($source, $x, $y, $box, $box)
  $source.Dispose()
}
Paste-Icon $previewGraphics (Join-Path $resourceDir 'icon-256.png') 24 8 220
Paste-Icon $previewGraphics (Join-Path $resourceDir 'icon-256.png') 344 8 220
$smallX = 28
foreach ($size in 16, 24, 32) {
  Paste-Icon $previewGraphics (Join-Path $resourceDir "icon-$size.png") $smallX 236 $size
  Paste-Icon $previewGraphics (Join-Path $resourceDir "icon-$size.png") ($smallX + 320) 236 $size
  $smallX += ($size + 18)
}
$previewGraphics.Dispose()
$desktop = 'C:\Users\caocc\Desktop\MyPocket-installers'
New-Item -ItemType Directory -Force -Path $desktop | Out-Null
$preview.Save((Join-Path $desktop 'icon-preview.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$preview.Dispose()
