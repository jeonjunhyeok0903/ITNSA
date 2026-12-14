@echo off
rem 2027 WSC lab launcher - put this file in a folder with the task files and double-click (ASCII only on purpose)
title 2027 WSC lab
set "RUN="
rem search order: WSC_HOME, next to this file, Desktop, one folder below Desktop (repo name 2027_WSC or ZIP name 2027_WSC-main)
if defined WSC_HOME if exist "%WSC_HOME%\tools\vmlab\run.ps1" set "RUN=%WSC_HOME%\tools\vmlab\run.ps1"
if not defined RUN if exist "%~dp0run.ps1" set "RUN=%~dp0run.ps1"
for %%N in (2027_WSC 2027_WSC-main) do (
  if not defined RUN if exist "%USERPROFILE%\Desktop\%%N\tools\vmlab\run.ps1" set "RUN=%USERPROFILE%\Desktop\%%N\tools\vmlab\run.ps1"
  for /d %%D in ("%USERPROFILE%\Desktop\*") do if not defined RUN if exist "%%D\%%N\tools\vmlab\run.ps1" set "RUN=%%D\%%N\tools\vmlab\run.ps1"
)
if not defined RUN (echo [!] 2027_WSC\tools\vmlab\run.ps1 not found. Set WSC_HOME to the repo folder & pause & exit /b 1)
powershell -NoProfile -ExecutionPolicy Bypass -File "%RUN%" -Dir "%~dp0."
if errorlevel 1 pause