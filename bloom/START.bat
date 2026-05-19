@echo off
title Bloom Music Player
color 0D
echo.
echo   +------------------------------------------+
echo   ^|  Bloom Music Player                      ^|
echo   ^|  Starting up...                          ^|
echo   +------------------------------------------+
echo.

:: Check if node is available in PATH
where node >nul 2>&1
if %errorlevel% neq 0 (
    color 0C
    echo   ERROR: Node.js not found.
    echo.
    echo   Please install Node.js from:
    echo   https://nodejs.org  ^(choose LTS^)
    echo.
    echo   After installing, restart this file.
    echo.
    pause
    start https://nodejs.org
    exit /b 1
)

:: Show Node version
echo   Node.js version:
node --version
echo.

:: Check minimum Node version (need 14.17.0+)
for /f "tokens=*" %%v in ('node --version') do set NODEVER=%%v
echo   Required: v14.17.0 or higher
echo.

:: Open browser after 2 seconds in background
start /b cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3000"

:: Run server (blocking - stays open until Ctrl+C)
node server.js

:: If server exits, pause so user can see any error
echo.
echo   Server stopped. Press any key to exit.
pause >nul
