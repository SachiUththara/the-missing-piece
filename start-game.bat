@echo off
rem Double-click to start The Missing Piece and open it in the browser.
rem Close this window (or press Ctrl+C) to stop the game server.
cd /d "%~dp0"
if not exist node_modules call npm.cmd install
rem Open the browser 3 seconds from now, once the server has started.
start "" /b cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:3000"
call npm.cmd start
pause
