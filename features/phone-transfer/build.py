"""
Build script for Phone Transfer feature executables.
Creates PhoneTransferHost.exe and ToolCEO Phone Transfer Setup.exe
"""

import subprocess
import sys
import os
import shutil
from pathlib import Path

def build_exe(script_name, exe_name, icon_path=None, add_data=None):
    """Build a single executable with PyInstaller"""
    print(f"\n{'='*60}")
    print(f"Building {exe_name}...")
    print(f"{'='*60}\n")
    
    cmd = [
        sys.executable, "-m", "PyInstaller",
        "--onefile",
        "--clean",
        "--noconfirm",
        "--name", exe_name.replace('.exe', ''),
        "--noconsole",  # Hide console window completely
    ]
    
    if icon_path and Path(icon_path).exists():
        cmd.extend(["--icon", icon_path])
    
    if add_data:
        for src, dest in add_data:
            cmd.extend(["--add-data", f"{src};{dest}"])
    
    cmd.append(script_name)
    
    result = subprocess.run(cmd, check=True)
    if result.returncode != 0:
        raise RuntimeError(f"Failed to build {exe_name}")
    
    return Path("dist") / exe_name

def main():
    script_dir = Path(__file__).parent
    os.chdir(script_dir)
    
    # Clean previous builds
    for folder in ["build", "dist"]:
        if Path(folder).exists():
            shutil.rmtree(folder)
    for file in Path(".").glob("*.spec"):
        file.unlink()
    
    # Build the executables
    icon_path = script_dir.parent.parent / "assets" / "icon.ico"
    if not icon_path.exists():
        icon_path = None
    
    # Prepare data files for host (mobile frontend assets + app icon)
    project_root = script_dir.parent.parent
    frontend_mobile = project_root / "frontend" / "mobile"
    app_icon = project_root / "assets" / "icon.png"
    
    host_data = []
    if frontend_mobile.exists():
        host_data.append((str(frontend_mobile), "frontend/mobile"))
    if app_icon.exists():
        host_data.append((str(app_icon), "assets"))
    
    host_exe = build_exe("host.py", "PhoneTransferHost.exe", icon_path, add_data=host_data)
    helper_exe = build_exe("firewall_helper.py", "ToolCEO Phone Transfer Setup.exe", icon_path)
    
    print(f"\n{'='*60}")
    print("Build completed successfully!")
    print(f"{'='*60}")
    print(f"Host:   {host_exe.absolute()}")
    print(f"Helper: {helper_exe.absolute()}")
    print(f"\nExecutables are in: {Path('dist').absolute()}")

if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(f"\nError: {e}", file=sys.stderr)
        sys.exit(1)
