@echo off
rem ITNSA WSC lab launcher - put this file in a folder with the task files and double-click (ASCII only on purpose)
title ITNSA WSC lab
set "RUN="
rem search order: WSC_HOME (ITNSA repo folder or its wsc folder), next to this file, then the ITNSA repo on the Desktop or up to 3 folders below it
rem the old repo (2027_WSC) is used only when no ITNSA repo is found - it can not read some newer tasks
if defined WSC_HOME if exist "%WSC_HOME%\tools\vmlab\run.ps1" set "RUN=%WSC_HOME%\tools\vmlab\run.ps1"
if defined WSC_HOME if not defined RUN if exist "%WSC_HOME%\wsc\tools\vmlab\run.ps1" set "RUN=%WSC_HOME%\wsc\tools\vmlab\run.ps1"
if not defined RUN if exist "%~dp0run.ps1" set "RUN=%~dp0run.ps1"
set "TOP=%USERPROFILE%\Desktop"
if not defined RUN call :look "%TOP%"
if not defined RUN for /d %%A in ("%TOP%\*") do if not defined RUN call :look "%%A"
if not defined RUN for /d %%A in ("%TOP%\*") do for /d %%B in ("%%A\*") do if not defined RUN call :look "%%B"
if not defined RUN for /d %%A in ("%TOP%\*") do for /d %%B in ("%%A\*") do for /d %%C in ("%%B\*") do if not defined RUN call :look "%%C"
for %%N in (2027_WSC 2027_WSC-main) do (
  if not defined RUN if exist "%TOP%\%%N\tools\vmlab\run.ps1" set "RUN=%TOP%\%%N\tools\vmlab\run.ps1"
  for /d %%A in ("%TOP%\*") do if not defined RUN if exist "%%A\%%N\tools\vmlab\run.ps1" set "RUN=%%A\%%N\tools\vmlab\run.ps1"
)
if not defined RUN (echo [!] ITNSA\wsc\tools\vmlab\run.ps1 not found. Set WSC_HOME to the ITNSA folder & pause & exit /b 1)
powershell -NoProfile -ExecutionPolicy Bypass -File "%RUN%" -Dir "%~dp0."
if errorlevel 1 pause
exit /b

:look
for %%N in (ITNSA ITNSA-main SIT SIT-main) do if not defined RUN if exist "%~1\%%N\wsc\tools\vmlab\run.ps1" set "RUN=%~1\%%N\wsc\tools\vmlab\run.ps1"
goto :eof
