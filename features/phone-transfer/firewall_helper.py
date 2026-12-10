"""Elevated, narrowly scoped firewall setup for the Phone Transfer gateway."""

from __future__ import annotations

import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path


FEATURE_VERSION = "2.0.2"
HOST_NAME = "PhoneTransferHost.exe"
PORT = 8766
RULES = (
    ("ToolCEO Phone Transfer 2.0.2 Private", "private"),
    ("ToolCEO Phone Transfer 2.0.2 Public", "public"),
)


def _feature_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent


def _run_netsh(*args: str, allow_failure: bool = False):
    result = subprocess.run(
        ["netsh.exe", *args],
        capture_output=True,
        text=True,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        check=False,
    )
    if result.returncode and not allow_failure:
        detail = (result.stderr or result.stdout or "netsh failed").strip()
        raise RuntimeError(detail)
    return result


def _save_state(installed: bool, host: Path | None = None):
    state = {
        "featureId": "phone-transfer",
        "featureVersion": FEATURE_VERSION,
        "installed": installed,
        "firewallConfigured": installed,
        "port": PORT,
        "profiles": ["private", "public"] if installed else [],
        "updatedAtUtc": datetime.now(timezone.utc).isoformat(),
    }
    if host is not None:
        state["host"] = str(host)
    target = _feature_dir() / "install-state.json"
    temporary = target.with_suffix(".tmp")
    temporary.write_text(json.dumps(state, indent=2), encoding="utf-8")
    temporary.replace(target)


def install():
    host = (_feature_dir() / HOST_NAME).resolve()
    if not host.is_file():
        raise FileNotFoundError(f"Feature gateway not found: {host}")

    for name, profile in RULES:
        _run_netsh("advfirewall", "firewall", "delete", "rule", f"name={name}", allow_failure=True)
        _run_netsh(
            "advfirewall", "firewall", "add", "rule",
            f"name={name}", "dir=in", "action=allow",
            "protocol=TCP", f"localport={PORT}",
            "remoteip=LocalSubnet", f"profile={profile}", "enable=yes",
        )
    _save_state(True, host)
    # Don't print if running without console (GUI mode)
    try:
        print("Phone Transfer firewall access is ready.")
    except:
        pass


def remove():
    for name, _profile in RULES:
        _run_netsh("advfirewall", "firewall", "delete", "rule", f"name={name}", allow_failure=True)
    _save_state(False)
    # Don't print if running without console (GUI mode)
    try:
        print("Phone Transfer firewall rules were removed.")
    except:
        pass


def main():
    if sys.platform != "win32":
        # GUI mode - can't print to stderr
        return 2
    action = sys.argv[1].lower() if len(sys.argv) > 1 else "install"
    try:
        if action == "install":
            install()
        elif action == "remove":
            remove()
        else:
            return 2
    except Exception as exc:
        # In GUI mode, we can't show errors - just fail silently
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
