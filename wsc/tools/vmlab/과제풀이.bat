@echo off
rem 2027 WSC lab launcher - put this file in a folder with the task files and double-click (ASCII only on purpose)
title 2027 WSC lab
set "RUN="
for /d %%D in ("%USERPROFILE%\Desktop\*") do if exist "%%D\2027_WSC\tools\vmlab\run.ps1" set "RUN=%%D\2027_WSC\tools\vmlab\run.ps1"
if not defined RUN (echo [!] 2027_WSC\tools\vmlab\run.ps1 not found under Desktop & pause & exit /b 1)
powershell -NoProfile -ExecutionPolicy Bypass -File "%RUN%" -Dir "%~dp0."
if errorlevel 1 pause