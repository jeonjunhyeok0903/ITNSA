@echo off
rem ITNSA WSC lab launcher - put this file in a folder with the task files and double-click (ASCII only on purpose)
title ITNSA WSC lab
set "RUN="
rem search order: WSC_HOME (ITNSA repo folder or its wsc folder), next to this file, Desktop, one folder below Desktop
rem folder names: ITNSA\wsc, ITNSA-main\wsc (ZIP) since 2026-12-15, old names SIT\wsc, SIT-main\wsc, 2027_WSC, 2027_WSC-main
if defined WSC_HOME if exist "%WSC_HOME%\tools\vmlab\run.ps1" set "RUN=%WSC_HOME%\tools\vmlab\run.ps1"
if defined WSC_HOME if not defined RUN if exist "%WSC_HOME%\wsc\tools\vmlab\run.ps1" set "RUN=%WSC_HOME%\wsc\tools\vmlab\run.ps1"
if not defined RUN if exist "%~dp0run.ps1" set "RUN=%~dp0run.ps1"
for %%N in (ITNSA\wsc ITNSA-main\wsc SIT\wsc SIT-main\wsc 2027_WSC 2027_WSC-main) do (
  if not defined RUN if exist "%USERPROFILE%\Desktop\%%N\tools\vmlab\run.ps1" set "RUN=%USERPROFILE%\Desktop\%%N\tools\vmlab\run.ps1"
  for /d %%D in ("%USERPROFILE%\Desktop\*") do if not defined RUN if exist "%%D\%%N\tools\vmlab\run.ps1" set "RUN=%%D\%%N\tools\vmlab\run.ps1"
)
if not defined RUN (echo [!] ITNSA\wsc\tools\vmlab\run.ps1 not found. Set WSC_HOME to the ITNSA folder & pause & exit /b 1)
powershell -NoProfile -ExecutionPolicy Bypass -File "%RUN%" -Dir "%~dp0."
if errorlevel 1 pause
