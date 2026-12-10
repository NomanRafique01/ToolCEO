@echo off
echo ============================================================
echo Updating Installed Phone Transfer Feature
echo ============================================================
echo.

echo Stopping Phone Transfer processes...
taskkill /F /IM PhoneTransferHost.exe >nul 2>&1
timeout /t 2 /nobreak >nul

set "DEST=%APPDATA%\ToolCEO\features\phone-transfer"

echo Backing up old version...
if exist "%DEST%_backup" rmdir /s /q "%DEST%_backup"
if exist "%DEST%" move "%DEST%" "%DEST%_backup" >nul

echo Copying new version...
mkdir "%DEST%" 2>nul
xcopy /E /I /Y "dist\*" "%DEST%\" >nul
xcopy /Y "..\..\frontend\mobile\mobile_upload.css" "%DEST%\frontend\mobile\" >nul
xcopy /Y "..\..\frontend\mobile\mobile_upload.js" "%DEST%\frontend\mobile\" >nul
xcopy /Y "..\..\assets\icon.png" "%DEST%\assets\" >nul

echo.
echo ============================================================
echo Update complete! Please restart ToolCEO.
echo ============================================================
pause
