@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -Command "Add-Type -AssemblyName System.Drawing; $fc = New-Object System.Drawing.Text.InstalledFontCollection; $names = @($fc.Families | ForEach-Object { $_.Name } | Sort-Object -Unique); $json = ConvertTo-Json -InputObject $names -Compress; [IO.File]::WriteAllText((Join-Path (Get-Location) 'assets\system-fonts.js'), ('window.CAL_SYSTEM_FONTS=' + $json + ';'), (New-Object System.Text.UTF8Encoding($false)))"
start "" "%~dp0index.html"
