$ErrorActionPreference = 'Stop'
$src  = $PSScriptRoot
$dest = Join-Path $env:LOCALAPPDATA 'Programs\OlkAdblock'
$data = Join-Path $env:LOCALAPPDATA 'OlkAdblock'

# 升级/重装：先结束正在运行的 Outlook(olk) 与 OlkAdblock，释放 exe/dll 文件占用
Get-Process -Name OlkAdblock, olk -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 700

New-Item -ItemType Directory -Force -Path $dest | Out-Null
New-Item -ItemType Directory -Force -Path $data | Out-Null

function Copy-WithRetry($from, $to) {
    for ($i = 0; $i -lt 6; $i++) {
        try { Copy-Item $from $to -Force; return }
        catch { Start-Sleep -Milliseconds 450 }
    }
    Copy-Item $from $to -Force
}

$files = 'OlkAdblock.exe','olk_hook.dll','README.md','config.sample.json','uninstall.ps1'
foreach ($f in $files) { Copy-WithRetry (Join-Path $src $f) $dest }
Copy-WithRetry (Join-Path $src 'hide_script.js') (Join-Path $data 'hide_script.js')
Copy-WithRetry (Join-Path $src 'hide_script.js') $dest

$exe = Join-Path $dest 'OlkAdblock.exe'
$ws = New-Object -ComObject WScript.Shell
foreach ($lnk in @((Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\OlkAdblock.lnk'), (Join-Path ([Environment]::GetFolderPath('Desktop')) 'OlkAdblock.lnk'))) {
    $s = $ws.CreateShortcut($lnk)
    $s.TargetPath = $exe
    $s.WorkingDirectory = $dest
    $s.IconLocation = $exe
    $s.Description = 'OlkAdblock - Outlook 广告拦截'
    $s.Save()
}

$u = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\OlkAdblock'
New-Item -Path $u -Force | Out-Null
Set-ItemProperty $u -Name 'DisplayName' -Value 'OlkAdblock'
Set-ItemProperty $u -Name 'DisplayVersion' -Value '0.1.0'
Set-ItemProperty $u -Name 'Publisher' -Value 'OlkAdblock'
Set-ItemProperty $u -Name 'DisplayIcon' -Value $exe
Set-ItemProperty $u -Name 'InstallLocation' -Value $dest
Set-ItemProperty $u -Name 'UninstallString' -Value ('powershell.exe -NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $dest 'uninstall.ps1') + '"')
Set-ItemProperty $u -Name 'NoModify' -Value 1 -Type DWord
Set-ItemProperty $u -Name 'NoRepair' -Value 1 -Type DWord

$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$autostart = ($ws.Popup("是否设置 OlkAdblock 随 Windows 登录自动启动？`n`n（程序需要管理员权限，开机时会弹出 UAC 确认框）", 0, 'OlkAdblock 安装 - 开机自启', 4 + 32) -eq 6)
if ($autostart) {
    New-Item -Path $runKey -Force | Out-Null
    Set-ItemProperty -Path $runKey -Name 'OlkAdblock' -Value ('"' + $exe + '" --autostart')
}

$launch = ($ws.Popup("是否现在启动 OlkAdblock 并打开 Outlook？`n`n安装时会先关闭正在运行的 Outlook；选「是」安装完成后自动重新打开，选「否」稍后自行打开。", 0, 'OlkAdblock 安装 - 启动', 4 + 32) -eq 6)

$ws.Popup("安装完成！`n`n以后修改配置请在【系统托盘】的 OlkAdblock 图标上右键：`n  · 打开配置文件（改完退出并重新打开程序生效）`n  · 打开数据目录`n  · 开机自启 开关`n  · 暂停守护`n  · 打开 Outlook（已在运行则重启）`n`n注意：程序必须以管理员权限运行。", 0, 'OlkAdblock 安装完成', 0 + 64) | Out-Null

if ($launch) {
    Start-Sleep -Milliseconds 800
    try { Start-Process -FilePath $exe -ArgumentList '--open-outlook' -Verb RunAs } catch { $ws.Popup("启动失败：" + $_.Exception.Message, 0, 'OlkAdblock', 0 + 48) | Out-Null }
}
