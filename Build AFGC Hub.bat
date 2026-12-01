@echo off
rem Builds the "AFGC Hub" app folder and an "AFGC Hub" shortcut in this folder.
rem Run it again after changing the code.
cd /d "%~dp0"
echo Building AFGC Hub. A copy of everything below is saved to build-log.txt.
echo.
powershell -NoProfile -ExecutionPolicy Bypass -Command "npm run exe 2>&1 | ForEach-Object { \"$_\" } | Tee-Object -FilePath build-log.txt; exit $LASTEXITCODE"
if errorlevel 1 goto failed
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s = (New-Object -ComObject WScript.Shell).CreateShortcut('%~dp0AFGC Hub.lnk'); $s.TargetPath = '%~dp0AFGC Hub\AFGC Hub.exe'; $s.WorkingDirectory = '%~dp0AFGC Hub'; $s.IconLocation = '%~dp0AFGC Hub\resources\app\resources\icons\icon.ico'; $s.Save()"
echo.
echo Done. Double-click the "AFGC Hub" shortcut in this folder to open the app.
echo To take it with you, copy the whole "AFGC Hub" folder (see README.md).
pause
exit /b 0
:failed
echo.
echo The build failed. The messages above say why (also saved in build-log.txt).
pause
exit /b 1
