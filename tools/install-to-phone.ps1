# 把 debug APK 装到已连接的安卓手机，启动并截图
# 用法：pwsh -File tools/install-to-phone.ps1
# 前置：手机开「开发者选项 → USB 调试」，插 USB，手机上点「允许调试」

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

$adb  = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
$apk  = Join-Path $root 'android-app\app\build\outputs\apk\debug\app-debug.apk'
$pkg  = 'com.zhaosotsu.app.debug'
$comp = 'com.zhaosotsu.app.debug/com.zhaosotsu.app.MainActivity'

if (-not (Test-Path $adb)) { throw "找不到 adb：$adb" }
if (-not (Test-Path $apk)) { throw "找不到 APK：$apk（先跑 gradle assembleDebug）" }

# 1. 等设备上线
& $adb start-server | Out-Null
$serial = $null
foreach ($line in (& $adb devices)) {
    if ($line -match '^(\S+)\s+device(\s|$)') { $serial = $matches[1]; break }
}
if (-not $serial) {
    Write-Host "没有检测到设备。" -ForegroundColor Yellow
    Write-Host "检查：① 手机已开 USB 调试 ② 数据线支持传输（不是只能充电的线） ③ 手机弹的「允许 USB 调试」点了允许"
    & $adb devices -l
    exit 2
}
Write-Host "设备：$serial" -ForegroundColor Green

# 2. 装包（-r 覆盖安装，保留数据；-d 允许降级）
& $adb -s $serial install -r -d $apk
if ($LASTEXITCODE -ne 0) { throw "安装失败，看上面的输出" }

# 3. 启动
& $adb -s $serial shell am start -n $comp | Out-Null
Start-Sleep -Seconds 6

# 4. 截图拉回来
$out = Join-Path $root 'tools\out'
New-Item -ItemType Directory -Force -Path $out | Out-Null
$shot = Join-Path $out ("phone-{0}.png" -f (Get-Date -Format 'HHmmss'))
& $adb -s $serial shell screencap -p /sdcard/_shot.png | Out-Null
& $adb -s $serial pull /sdcard/_shot.png $shot | Out-Null
& $adb -s $serial shell rm /sdcard/_shot.png | Out-Null

Write-Host "截图：$shot" -ForegroundColor Green
Write-Host "要看崩溃日志就跑： adb logcat -s AndroidRuntime chromium"
