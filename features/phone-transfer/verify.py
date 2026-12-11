"""
Verification script for Phone Transfer feature package.
Checks that all files are present and package is ready for distribution.
"""

import sys
import hashlib
import zipfile
from pathlib import Path

def colored(text, color):
    """Add color to console output (Windows compatible)"""
    colors = {
        'green': '\033[92m',
        'red': '\033[91m',
        'yellow': '\033[93m',
        'blue': '\033[94m',
        'reset': '\033[0m'
    }
    return f"{colors.get(color, '')}{text}{colors['reset']}"

def check_file(path, description):
    """Check if a file exists"""
    if path.exists():
        size = path.stat().st_size
        print(f"  OK {description}: {size:,} bytes")
        return True
    else:
        print(f"  MISSING {description}")
        return False

def verify_package():
    """Verify the package is complete and ready"""
    script_dir = Path(__file__).parent
    
    print("\n" + "="*60)
    print("Phone Transfer Feature - Package Verification")
    print("="*60 + "\n")
    
    all_ok = True
    
    # Check source files
    print("Checking source files...")
    files_to_check = [
        (script_dir / "host.py", "Gateway host script"),
        (script_dir / "firewall_helper.py", "Firewall helper script"),
        (script_dir / "README.md", "Documentation"),
        (script_dir / "build.py", "Build script"),
        (script_dir / "package.py", "Package script"),
    ]
    
    for file_path, desc in files_to_check:
        if not check_file(file_path, desc):
            all_ok = False
    
    # Check built executables
    print("\nChecking built executables...")
    dist_dir = script_dir / "dist"
    if not dist_dir.exists():
        print(f"  ERROR Dist directory not found - run build.py first")
        all_ok = False
    else:
        exe_files = [
            (dist_dir / "PhoneTransferHost.exe", "Gateway executable"),
            (dist_dir / "ToolCEO Phone Transfer Setup.exe", "Phone Transfer setup executable"),
        ]
        for file_path, desc in exe_files:
            if not check_file(file_path, desc):
                all_ok = False
    
    # Check frontend assets
    print("\nChecking frontend assets...")
    frontend_dir = script_dir.parent.parent / "frontend" / "mobile"
    frontend_files = [
        (frontend_dir / "mobile_upload.css", "Mobile CSS"),
        (frontend_dir / "mobile_upload.js", "Mobile JavaScript"),
    ]
    for file_path, desc in frontend_files:
        if not check_file(file_path, desc):
            all_ok = False
    
    # Check app assets
    print("\nChecking app assets...")
    assets_dir = script_dir.parent.parent / "assets"
    icon_found = False
    for icon_name in ["icon.png", "icon1.png"]:
        icon_path = assets_dir / icon_name
        if icon_path.exists():
            check_file(icon_path, f"App icon ({icon_name})")
            icon_found = True
            break
    if not icon_found:
        print(f"  ERROR App icon: MISSING (need icon.png or icon1.png)")
        all_ok = False
    
    # Check package
    print("\nChecking package...")
    package_path = script_dir / "phone-transfer-feature-v2.0.2-win-x64.zip"
    if not package_path.exists():
        print(f"  ERROR Package ZIP not found - run package.py first")
        all_ok = False
    else:
        check_file(package_path, "Feature package")
        
        # Verify ZIP contents
        print("\nVerifying package contents...")
        try:
            with zipfile.ZipFile(package_path, 'r') as zf:
                expected_files = [
                    "feature.json",
                    "PhoneTransferHost.exe",
                    "ToolCEO Phone Transfer Setup.exe",
                    "README.md",
                    "frontend/mobile/mobile_upload.css",
                    "frontend/mobile/mobile_upload.js",
                    "assets/icon.png",
                ]
                
                zip_files = zf.namelist()
                for expected in expected_files:
                    if expected in zip_files:
                        info = zf.getinfo(expected)
                        print(f"  OK {expected}: {info.file_size:,} bytes")
                    else:
                        print(f"  ERROR {expected}: MISSING from ZIP")
                        all_ok = False
        except Exception as e:
            print(f"  ERROR Failed to read ZIP: {e}")
            all_ok = False
    
    # Check SHA-256 hash
    print("\nVerifying package hash...")
    if package_path.exists():
        try:
            sha256 = hashlib.sha256()
            with open(package_path, 'rb') as f:
                for chunk in iter(lambda: f.read(8192), b''):
                    sha256.update(chunk)
            package_hash = sha256.hexdigest()
            print(f"  SHA-256: {package_hash}")
            
            # Check if main.js has the correct hash
            main_js_path = script_dir.parent.parent / "electron" / "main.js"
            if main_js_path.exists():
                with open(main_js_path, 'r', encoding='utf-8') as f:
                    main_js_content = f.read()
                    if package_hash in main_js_content:
                        print(f"  OK Hash matches main.js")
                    else:
                        print(f"  WARNING Hash NOT found in main.js - update needed!")
                        print(f"    Update this line in electron/main.js:")
                        print(f"    const PHONE_TRANSFER_ARCHIVE_SHA256 = '{package_hash}';")
            else:
                print(f"  WARNING main.js not found - cannot verify hash")
        except Exception as e:
            print(f"  ERROR Failed to compute hash: {e}")
            all_ok = False
    
    # Check documentation
    print("\nChecking documentation...")
    docs = [
        (script_dir / "README.md", "User documentation"),
        (script_dir / "INSTALL.md", "Installation guide"),
        (script_dir / "TESTING.md", "Testing guide"),
        (script_dir / "CHANGES.md", "Change log"),
    ]
    for doc_path, desc in docs:
        if doc_path.exists():
            lines = len(doc_path.read_text(encoding='utf-8').splitlines())
            print(f"  OK {desc}: {lines} lines")
        else:
            print(f"  WARNING {desc}: not found (optional)")
    
    # Final verdict
    print("\n" + "="*60)
    if all_ok:
        print("ALL CHECKS PASSED - Package is ready!")
        print("="*60)
        print("\nPackage is ready for distribution!")
        print(f"\nPackage location:")
        print(f"  {package_path.absolute()}")
        print("\nNext steps:")
        print("  1. Upload to GitHub releases or file hosting")
        print("  2. Update download URL in electron/main.js if needed")
        print("  3. Test installation on a clean Windows system")
        print("  4. Distribute to users")
    else:
        print("SOME CHECKS FAILED")
        print("="*60)
        print("\nPlease fix the issues above before distributing.")
        print("\nTo rebuild:")
        print("  1. Run: python build.py")
        print("  2. Run: python package.py")
        print("  3. Run: python verify.py")
    print()
    
    return all_ok

if __name__ == "__main__":
    try:
        success = verify_package()
        sys.exit(0 if success else 1)
    except Exception as e:
        print(f"\nVerification failed with error: {e}")
        import traceback
        traceback.print_exc()
        sys.exit(1)
