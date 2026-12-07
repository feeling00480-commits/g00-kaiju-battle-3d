@echo off
chcp 65001 >nul
title G -0.0 Kaiju Battle 3D - Local Server
color 0B
cd /d "%~dp0"
echo.
echo  ==================================================
echo    G -0.0 Kaiju Battle 3D (WebGL2 Local Server)
echo  ==================================================
echo.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0local-server.ps1" -AppMode
pause
