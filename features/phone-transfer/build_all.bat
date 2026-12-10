@echo off
echo ============================================================
echo Building Phone Transfer Feature
echo ============================================================
echo.

REM Build executables
echo Step 1: Building executables...
python build.py
if %errorlevel% neq 0 (
    echo ERROR: Build failed
    exit /b 1
)

echo.
echo Step 2: Creating package...
python package.py
if %errorlevel% neq 0 (
    echo ERROR: Packaging failed
    exit /b 1
)

echo.
echo ============================================================
echo Build Complete!
echo ============================================================
echo.
echo Package: phone-transfer-feature-v2.0.2-win-x64.zip
echo.
echo Next steps:
echo 1. The ZIP file is ready for distribution
echo 2. Update electron/main.js with the new SHA-256 hash (shown above)
echo 3. Test the installation in ToolCEO
echo.
pause
