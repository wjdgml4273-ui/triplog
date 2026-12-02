@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Trip Log 배포를 시작합니다...

rem Node.js 찾기: PATH에 없으면 기본 설치 위치에서 찾는다
where node >nul 2>nul
if %errorlevel%==0 goto run
if exist "%ProgramFiles%\nodejs\node.exe" (
  set "PATH=%ProgramFiles%\nodejs;%PATH%"
  goto run
)
if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" (
  set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"
  goto run
)
echo.
echo [안내] 이 PC에는 Node.js가 설치되어 있지 않아요.
echo   1. https://nodejs.org 에서 LTS 버전을 받아 기본값으로 설치하세요.
echo   2. 설치가 끝나면 이 배포.bat을 다시 더블클릭하세요.
echo.
pause
exit /b 1

:run
if exist node_modules goto deploy
echo 처음 실행이라 필요한 부품을 받는 중입니다 - npm install
call npm install

:deploy
node scripts\deploy.mjs
echo.
pause
