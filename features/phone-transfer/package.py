"""
Package Phone Transfer feature into a distributable ZIP file.
Creates phone-transfer-feature-v2.0.2-win-x64.zip with manifest and checksums.
"""

import sys
import json
import hashlib
import zipfile
import shutil
from pathlib import Path
from datetime import datetime, timezone

FEATURE_VERSION = "2.0.2"
APP_VERSION = "2.0.2"
ARCHIVE_NAME = "phone-transfer-feature-v2.0.2-win-x64.zip"

def compute_sha256(file_path):
    """Compute SHA-256 hash of a file"""
    sha256 = hashlib.sha256()
    with open(file_path, 'rb') as f:
        for chunk in iter(lambda: f.read(8192), b''):
            sha256.update(chunk)
    return sha256.hexdigest()

def copy_frontend_assets(package_dir):
    """Copy frontend mobile assets to package directory"""
    frontend_src = Path(__file__).parent.parent.parent / "frontend" / "mobile"
    frontend_dst = package_dir / "frontend" / "mobile"
    frontend_dst.mkdir(parents=True, exist_ok=True)
    
    for file in ["mobile_upload.css", "mobile_upload.js"]:
        src_file = frontend_src / file
        dst_file = frontend_dst / file
        if src_file.exists():
            shutil.copy2(src_file, dst_file)
            print(f"Copied: {file}")
        else:
            raise FileNotFoundError(f"Required frontend file not found: {src_file}")

def copy_assets(package_dir):
    """Copy app icon to package directory"""
    assets_src = Path(__file__).parent.parent.parent / "assets"
    assets_dst = package_dir / "assets"
    assets_dst.mkdir(parents=True, exist_ok=True)
    
    # Try multiple icon names
    for icon_name in ["icon.png", "icon1.png"]:
        src_file = assets_src / icon_name
        if src_file.exists():
            shutil.copy2(src_file, assets_dst / "icon.png")
            print(f"Copied: {icon_name} as icon.png")
            return
    
    raise FileNotFoundError("No icon.png or icon1.png found in assets directory")

def create_package():
    """Create the feature package with manifest"""
    script_dir = Path(__file__).parent
    dist_dir = script_dir / "dist"
    package_dir = script_dir / "package_temp"
    
    # Clean and create temp package directory
    if package_dir.exists():
        shutil.rmtree(package_dir)
    package_dir.mkdir(parents=True)
    
    print(f"\n{'='*60}")
    print("Creating Phone Transfer Feature Package")
    print(f"{'='*60}\n")
    
    # Copy executables
    print("Copying executables...")
    for exe in ["PhoneTransferHost.exe", "ToolCEO Phone Transfer Setup.exe"]:
        src = dist_dir / exe
        dst = package_dir / exe
        if not src.exists():
            raise FileNotFoundError(f"Build {exe} first using build.py")
        shutil.copy2(src, dst)
        print(f"  OK {exe}")
    
    # Copy README
    print("\nCopying documentation...")
    readme_src = script_dir / "README.md"
    if readme_src.exists():
        shutil.copy2(readme_src, package_dir / "README.md")
        print("  OK README.md")
    
    # Copy frontend assets
    print("\nCopying frontend assets...")
    copy_frontend_assets(package_dir)
    
    # Copy app assets
    print("\nCopying app assets...")
    copy_assets(package_dir)
    
    # Compute file hashes
    print("\nComputing file hashes...")
    file_hashes = {}
    for file_path in package_dir.rglob("*"):
        if file_path.is_file():
            rel_path = str(file_path.relative_to(package_dir)).replace("\\", "/")
            file_hash = compute_sha256(file_path)
            file_hashes[rel_path] = file_hash
            print(f"  {rel_path}: {file_hash[:16]}...")
    
    # Create manifest
    print("\nCreating manifest...")
    manifest = {
        "featureId": "phone-transfer",
        "featureVersion": FEATURE_VERSION,
        "appCompatibility": [APP_VERSION],
        "platform": "win32",
        "architecture": "x64",
        "createdAt": datetime.now(timezone.utc).isoformat(),
        "files": file_hashes,
        "description": "Optional LAN gateway for ToolCEO Phone Transfer",
        "installInstructions": "See README.md for installation steps"
    }
    
    manifest_path = package_dir / "feature.json"
    with open(manifest_path, 'w', encoding='utf-8') as f:
        json.dump(manifest, f, indent=2)
    print("  OK feature.json created")
    
    # Create ZIP archive
    print(f"\nCreating ZIP archive: {ARCHIVE_NAME}")
    archive_path = script_dir / ARCHIVE_NAME
    if archive_path.exists():
        archive_path.unlink()
    
    with zipfile.ZipFile(archive_path, 'w', zipfile.ZIP_DEFLATED) as zf:
        # Add manifest first
        zf.write(manifest_path, "feature.json")
        
        # Add all other files
        for file_path in package_dir.rglob("*"):
            if file_path.is_file() and file_path != manifest_path:
                arcname = str(file_path.relative_to(package_dir)).replace("\\", "/")
                zf.write(file_path, arcname)
                print(f"  Added: {arcname}")
    
    # Compute archive hash
    archive_hash = compute_sha256(archive_path)
    
    # Clean up temp directory
    shutil.rmtree(package_dir)
    
    print(f"\n{'='*60}")
    print("Package created successfully!")
    print(f"{'='*60}")
    print(f"Archive: {archive_path.absolute()}")
    print(f"Size:    {archive_path.stat().st_size:,} bytes")
    print(f"SHA-256: {archive_hash}")
    print(f"\n{'='*60}")
    print("IMPORTANT: Update main.js with this SHA-256:")
    print(f"{'='*60}")
    print(f"const PHONE_TRANSFER_ARCHIVE_SHA256 = '{archive_hash}';")
    print(f"{'='*60}\n")
    
    return archive_path, archive_hash

if __name__ == "__main__":
    try:
        create_package()
    except Exception as e:
        print(f"\nError: {e}", file=sys.stderr)
        import sys
        sys.exit(1)
