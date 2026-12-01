@echo off
rem Quick mode: opens AFGC Hub straight from the code, no build. Screens reload by themselves
rem when the code changes. Uses the same database as the built app, so close that one first.
cd /d "%~dp0"
echo Starting AFGC Hub in quick mode. Close the built AFGC Hub first (they share one database).
echo Closing this window closes the app.
echo.
call npm run dev
pause
