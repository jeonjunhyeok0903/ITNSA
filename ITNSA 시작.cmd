@echo off
chcp 65001 >nul
cd /d "%~dp0"
title ITNSA

REM 이미 ITNSA 서버가 켜져 있으면 앱만 연다
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
if %errorlevel%==0 goto open

REM 처음이거나 코드가 바뀐 뒤라면 빌드 (1분 정도)
if not exist ".next\BUILD_ID" (
  echo ITNSA를 준비하는 중입니다. 처음 한 번은 1분 정도 걸려요...
  call npm run build
)

echo ITNSA 서버를 켭니다. 이 창은 최소화된 채로 두세요. (닫으면 앱이 꺼져요)
start "ITNSA 서버" /min cmd /c "npm run start"
timeout /t 5 /nobreak >nul

:open
start "" "http://localhost:3000"
exit
