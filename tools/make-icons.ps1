# 从 og.png 裁一张方形主图，生成 PWA + Android 各尺寸图标
# 用法：pwsh -File tools/make-icons.ps1
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$src  = [System.Drawing.Image]::FromFile((Join-Path $root 'og.png'))

# og.png 是 1730x909，取右侧人脸 + 花丛的 909x909 方形
$side = [Math]::Min($src.Width, $src.Height)
$cropX = $src.Width - $side - 30
$cropY = 0
$square = New-Object System.Drawing.Bitmap($side, $side)
$g = [System.Drawing.Graphics]::FromImage($square)
$g.DrawImage($src, (New-Object System.Drawing.Rectangle(0, 0, $side, $side)),
             (New-Object System.Drawing.Rectangle($cropX, $cropY, $side, $side)),
             [System.Drawing.GraphicsUnit]::Pixel)
$g.Dispose()

function Save-Resized {
    param($source, [int]$size, [string]$path)
    $bmp = New-Object System.Drawing.Bitmap($size, $size)
    $gr = [System.Drawing.Graphics]::FromImage($bmp)
    $gr.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $gr.PixelOffsetMode   = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $gr.SmoothingMode     = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $gr.DrawImage($source, 0, 0, $size, $size)
    $gr.Dispose()
    $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
}

# --- PWA / 网页侧 ---
Save-Resized $square 512 (Join-Path $root 'icons/icon-512.png')
Save-Resized $square 192 (Join-Path $root 'icons/icon-192.png')
Save-Resized $square 180 (Join-Path $root 'icons/apple-touch-icon-180.png')

# --- L 图标（安全区内缩 75%，四周留底色，给 Android 圆形/方形遮罩用）---
$bgColor = [System.Drawing.ColorTranslator]::FromHtml('#0b1220')
function Save-Maskable {
    param($source, [int]$size, [string]$path, [double]$ratio)
    $bmp = New-Object System.Drawing.Bitmap($size, $size)
    $gr = [System.Drawing.Graphics]::FromImage($bmp)
    $gr.Clear($bgColor)
    $gr.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $inner = [int]($size * $ratio)
    $off = [int](($size - $inner) / 2)
    $gr.DrawImage($source, $off, $off, $inner, $inner)
    $gr.Dispose()
    $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
}
Save-Maskable $square 512 (Join-Path $root 'icons/icon-maskable-512.png') 0.78

# --- Android 传统 mipmap ---
$mip = @{ 'mdpi' = 48; 'hdpi' = 72; 'xhdpi' = 96; 'xxhdpi' = 144; 'xxxhdpi' = 192 }
foreach ($k in $mip.Keys) {
    $p = Join-Path $root "android-app/app/src/main/res/mipmap-$k/ic_launcher.png"
    Save-Maskable $square $mip[$k] $p 0.86
    $p2 = Join-Path $root "android-app/app/src/main/res/mipmap-$k/ic_launcher_round.png"
    Save-Maskable $square $mip[$k] $p2 0.72
}

# --- Android 自适应图标前景（432px，内容占 66%）---
Save-Maskable $square 432 (Join-Path $root 'android-app/app/src/main/res/drawable/ic_launcher_foreground.png') 0.62

$square.Dispose()
$src.Dispose()
Write-Host 'icons done'
