$ErrorActionPreference = 'SilentlyContinue'
$dest = Join-Path $env:LOCALAPPDATA 'Programs\OlkAdblock'
$data = Join-Path $env:LOCALAPPDATA 'OlkAdblock'
Get-Process -Name OlkAdblock, olk | Stop-Process -Force
reg delete 'HKCU\Software\Microsoft\Windows\CurrentVersion\Run' /v OlkAdblock /f | Out-Null
Remove-Item (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\OlkAdblock.lnk') -Force
Remove-Item (Join-Path ([Environment]::GetFolderPath('Desktop')) 'OlkAdblock.lnk') -Force
Remove-Item 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\OlkAdblock' -Recurse -Force
$ws = New-Object -ComObject WScript.Shell
if (($ws.Popup("是否同时删除配置、日志等数据？`n`n$data", 0, 'OlkAdblock 卸载', 4 + 32)) -eq 6) {
    Remove-Item $data -Recurse -Force
}
cmd /c ('timeout /t 1 >nul & rmdir /s /q "' + $dest + '"')
