using namespace System.Drawing
using namespace System.Drawing.Drawing2D
using namespace System.Drawing.Imaging

# Rebuild the original All Floors AI tower icon using Windows drawing components.
[CmdletBinding()]
param([string]$OutputDirectory)

$ErrorActionPreference = 'Stop'
if (-not $OutputDirectory) { $OutputDirectory = $PSScriptRoot }
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
$bitmap = [Bitmap]::new(768, 768, [PixelFormat]::Format32bppArgb)
$graphics = [Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = [SmoothingMode]::AntiAlias
$graphics.ScaleTransform(3, 3)
function Get-Color([string]$Hex) { [ColorTranslator]::FromHtml($Hex) }
function New-Brush([string]$Hex) { [SolidBrush]::new((Get-Color $Hex)) }
function Fill-Shape([single[]]$Coordinates, [Brush]$Brush) {
    $points = [Collections.Generic.List[PointF]]::new()
    for ($i = 0; $i -lt $Coordinates.Length; $i += 2) {
        $points.Add([PointF]::new($Coordinates[$i], $Coordinates[$i + 1]))
    }
    $graphics.FillPolygon($Brush, $points.ToArray())
}
function New-RoundPath([single]$X, [single]$Y, [single]$Width, [single]$Height, [single]$Radius) {
    $path = [GraphicsPath]::new()
    $d = $Radius * 2
    $path.AddArc($X, $Y, $d, $d, 180, 90)
    $path.AddArc(($X + $Width - $d), $Y, $d, $d, 270, 90)
    $path.AddArc(($X + $Width - $d), ($Y + $Height - $d), $d, $d, 0, 90)
    $path.AddArc($X, ($Y + $Height - $d), $d, $d, 90, 90)
    $path.CloseFigure()
    $path
}
function Fill-Color([string]$Hex, [single[]]$Coordinates) {
    $brush = New-Brush $Hex
    try { Fill-Shape $Coordinates $brush } finally { $brush.Dispose() }
}

try {
    $background = New-RoundPath 5 5 246 246 48
    $sky = [LinearGradientBrush]::new([RectangleF]::new(5, 5, 246, 246),
        (Get-Color '#193D51'), (Get-Color '#081827'), 90)
    $graphics.FillPath($sky, $background)
    $sky.Dispose()
    $border = [Pen]::new((Get-Color '#AE8652'), 2)
    $graphics.DrawPath($border, $background)
    $border.Dispose()
    $background.Dispose()

    $star = New-Brush '#D3A861'
    foreach ($p in @(@(37,58,2), @(57,36,2), @(91,23,1.5), @(186,34,2), @(214,58,2),
                      @(227,95,1.5), @(29,105,1.5), @(204,83,1), @(44,85,1))) {
        $graphics.FillEllipse($star, [single]$p[0], [single]$p[1], [single]$p[2], [single]$p[2])
    }
    $star.Dispose()
    Fill-Color '#59432E' @(20,214, 127,187, 237,215, 237,225, 128,246, 20,225)
    Fill-Color '#E9B76B' @(20,213, 127,187, 237,213, 128,239)
    Fill-Color '#936239' @(128,239, 237,213, 237,225, 128,246)
    Fill-Color '#C78A46' @(20,213, 128,239, 128,246, 20,225)

    $tiers = @(
        @(173,84,20,22), @(154,74,18,21), @(136,64,16,20), @(118,55,15,19),
        @(101,46,13,18), @(84,38,11,17), @(68,30,9,16), @(52,22,7,15)
    )
    $window = New-Brush '#392D27'
    $glow = New-Brush '#F7CD7D'
    for ($level = 0; $level -lt $tiers.Length; $level++) {
        $y, $radius, $rise, $height = $tiers[$level]
        $cx = 126 + $level * 1.5
        $front = [Collections.Generic.List[single]]::new()
        for ($angle = 0; $angle -le 180; $angle += 5) {
            $radians = $angle * [Math]::PI / 180
            $front.Add([single]($cx + $radius * [Math]::Cos($radians)))
            $front.Add([single]($y + $rise * [Math]::Sin($radians)))
        }
        for ($angle = 180; $angle -ge 0; $angle -= 5) {
            $radians = $angle * [Math]::PI / 180
            $front.Add([single]($cx + $radius * [Math]::Cos($radians)))
            $front.Add([single]($y + $height + $rise * [Math]::Sin($radians)))
        }
        $stone = [LinearGradientBrush]::new(
            [RectangleF]::new(($cx - $radius), $y, (2 * $radius), ($height + $rise)),
            (Get-Color '#F0BC70'), (Get-Color '#95602F'), 0)
        Fill-Shape $front.ToArray() $stone
        $stone.Dispose()
        $count = [Math]::Max(3, [int]($radius / 8))
        for ($j = 1; $j -le $count; $j++) {
            $angle = 16 + 148 * $j / ($count + 1)
            $radians = $angle * [Math]::PI / 180
            $wx = $cx + $radius * [Math]::Cos($radians)
            $wy = $y + $rise * [Math]::Sin($radians) + 3
            $ww = [Math]::Max(2.2, $radius / 14)
            $wh = [Math]::Max(5, $height - 8)
            $graphics.FillEllipse($window, [single]($wx - $ww / 2), [single]$wy, [single]$ww, [single]($ww + 1))
            $graphics.FillRectangle($window, [single]($wx - $ww / 2), [single]($wy + $ww / 2), [single]$ww, [single]($wh - $ww / 2))
            $graphics.FillRectangle($glow, [single]($wx - $ww / 4), [single]($wy + $ww / 2), [single]($ww / 3), [single]($wh / 2))
        }
        $rim = New-Brush '#E7AC5E'
        $graphics.FillEllipse($rim, [single]($cx - $radius - 2), [single]($y - $rise - 2),
            [single](2 * $radius + 4), [single](2 * $rise + 4))
        $rim.Dispose()
        $roof = New-Brush '#F5CC85'
        $graphics.FillEllipse($roof, [single]($cx - $radius), [single]($y - $rise),
            [single](2 * $radius), [single](2 * $rise))
        $roof.Dispose()
    }
    $window.Dispose()
    $glow.Dispose()
    # A stepped processional ramp winds up the visible face of the tower.
    function Draw-Ramp([single]$X1, [single]$Y1, [single]$X2, [single]$Y2, [int]$Steps) {
        $edge = [Collections.Generic.List[single]]::new()
        $edge.Add($X1)
        $edge.Add([single]($Y1 + 4))
        for ($step = 0; $step -lt $Steps; $step++) {
            $x = $X1 + ($X2 - $X1) * $step / $Steps
            $nextX = $X1 + ($X2 - $X1) * ($step + 1) / $Steps
            $y = $Y1 + ($Y2 - $Y1) * ($step + 1) / $Steps
            $edge.Add([single]$x)
            $edge.Add([single]$y)
            $edge.Add([single]$nextX)
            $edge.Add([single]$y)
        }
        $edge.Add($X2)
        $edge.Add([single]($Y2 + 5))
        Fill-Color '#9E652F' $edge.ToArray()
        $edge[0] = $X1
        $edge[1] = $Y1
        $edge[$edge.Count - 1] = [single]($Y2 + 2)
        Fill-Color '#F8CE83' $edge.ToArray()
    }
    Draw-Ramp 48 211 174 151 20
    Draw-Ramp 174 151 114 109 12
    Draw-Ramp 114 109 145 67 10
    Fill-Color '#C38642' @(119,50, 119,37, 135,30, 153,37, 153,50, 136,57)
    Fill-Color '#F8D594' @(116,37, 135,27, 156,36, 136,45)
    Fill-Color '#84542F' @(136,45, 156,36, 153,50, 136,57)

    New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
    $frames = [Collections.Generic.List[byte[]]]::new()
    foreach ($size in @(16, 32, 48, 64, 128, 256)) {
        $frame = [Bitmap]::new($size, $size, [PixelFormat]::Format32bppArgb)
        $draw = [Graphics]::FromImage($frame)
        $draw.InterpolationMode = [InterpolationMode]::HighQualityBicubic
        $draw.DrawImage($bitmap, 0, 0, $size, $size)
        $draw.Dispose()
        $memory = [IO.MemoryStream]::new()
        $frame.Save($memory, [ImageFormat]::Png)
        $frames.Add($memory.ToArray())
        if ($size -eq 256) { [IO.File]::WriteAllBytes((Join-Path $OutputDirectory 'tower.png'), $memory.ToArray()) }
        $memory.Dispose()
        $frame.Dispose()
    }
    $stream = [IO.File]::Create((Join-Path $OutputDirectory 'tower.ico'))
    $writer = [IO.BinaryWriter]::new($stream)
    try {
        $writer.Write([uint16]0)
        $writer.Write([uint16]1)
        $writer.Write([uint16]$frames.Count)
        $offset = 6 + 16 * $frames.Count
        $sizes = @(16, 32, 48, 64, 128, 256)
        for ($i = 0; $i -lt $frames.Count; $i++) {
            $size = $sizes[$i] % 256
            $writer.Write([byte]$size)
            $writer.Write([byte]$size)
            $writer.Write([byte]0)
            $writer.Write([byte]0)
            $writer.Write([uint16]1)
            $writer.Write([uint16]32)
            $writer.Write([uint32]$frames[$i].Length)
            $writer.Write([uint32]$offset)
            $offset += $frames[$i].Length
        }
        foreach ($frame in $frames) { $writer.Write($frame) }
    } finally { $writer.Dispose(); $stream.Dispose() }
} finally {
    $graphics.Dispose()
    $bitmap.Dispose()
}
