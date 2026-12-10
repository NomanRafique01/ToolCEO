"""
Test script for Phone Transfer Host
Tests that the gateway properly serves assets and proxies API requests
"""

import http.client
import json
import sys
import time
import subprocess
from pathlib import Path

HOST = "127.0.0.1"
GATEWAY_PORT = 8766
BACKEND_PORT = 8765

def test_connection(host, port, path="/", timeout=2):
    """Test if a service is reachable"""
    try:
        conn = http.client.HTTPConnection(host, port, timeout=timeout)
        conn.request("GET", path)
        response = conn.getresponse()
        conn.close()
        return response.status
    except Exception as e:
        return None

def test_gateway():
    """Test the phone transfer gateway"""
    print("\n" + "="*60)
    print("Testing Phone Transfer Gateway")
    print("="*60 + "\n")
    
    # Test backend is running
    print("1. Checking backend connection...")
    backend_status = test_connection(HOST, BACKEND_PORT, "/health")
    if backend_status == 200:
        print(f"   OK - Backend is running on port {BACKEND_PORT}")
    else:
        print(f"   ERROR - Backend not reachable on port {BACKEND_PORT}")
        print("   Please start the backend first (python backend/main_backend.py)")
        return False
    
    # Test gateway is running
    print("\n2. Checking gateway connection...")
    gateway_status = test_connection(HOST, GATEWAY_PORT, "/mobile-upload")
    if gateway_status == 200:
        print(f"   OK - Gateway is running on port {GATEWAY_PORT}")
    else:
        print(f"   ERROR - Gateway not reachable on port {GATEWAY_PORT}")
        print("   Please start the gateway first")
        return False
    
    # Test mobile page loads
    print("\n3. Testing mobile upload page...")
    try:
        conn = http.client.HTTPConnection(HOST, GATEWAY_PORT, timeout=5)
        conn.request("GET", "/mobile-upload?session=test_123&tool=images-pdf")
        response = conn.getresponse()
        content = response.read().decode('utf-8')
        conn.close()
        
        if response.status == 200:
            # Check for key HTML elements
            checks = [
                ("<!DOCTYPE html>" in content, "HTML DOCTYPE"),
                ("<title>ToolCEO - Mobile Transfer</title>" in content, "Page title"),
                ("/mobile/mobile_upload.css" in content, "CSS link"),
                ("/mobile/mobile_upload.js" in content, "JS link"),
                ("/mobile-logo.png" in content, "Logo link"),
            ]
            
            all_ok = True
            for check, desc in checks:
                if check:
                    print(f"   OK - {desc} found")
                else:
                    print(f"   ERROR - {desc} missing")
                    all_ok = False
            
            if not all_ok:
                print("\n   Page content preview:")
                print("   " + content[:500].replace("\n", "\n   "))
                return False
        else:
            print(f"   ERROR - HTTP {response.status}")
            return False
    except Exception as e:
        print(f"   ERROR - {e}")
        return False
    
    # Test CSS asset loads
    print("\n4. Testing CSS asset...")
    css_status = test_connection(HOST, GATEWAY_PORT, "/mobile/mobile_upload.css")
    if css_status == 200:
        print(f"   OK - CSS loads successfully")
    else:
        print(f"   ERROR - CSS returned HTTP {css_status}")
        return False
    
    # Test JS asset loads
    print("\n5. Testing JS asset...")
    js_status = test_connection(HOST, GATEWAY_PORT, "/mobile/mobile_upload.js")
    if js_status == 200:
        print(f"   OK - JavaScript loads successfully")
    else:
        print(f"   ERROR - JS returned HTTP {js_status}")
        return False
    
    # Test logo asset loads
    print("\n6. Testing logo asset...")
    logo_status = test_connection(HOST, GATEWAY_PORT, "/mobile-logo.png")
    if logo_status == 200:
        print(f"   OK - Logo loads successfully")
    else:
        print(f"   ERROR - Logo returned HTTP {logo_status}")
        return False
    
    # Test API proxy (create session)
    print("\n7. Testing API proxy (session creation)...")
    try:
        conn = http.client.HTTPConnection(HOST, GATEWAY_PORT, timeout=5)
        headers = {"Content-Type": "application/json"}
        payload = json.dumps({"tool": "images-pdf", "tool_name": "Test Tool"})
        conn.request("POST", "/api/mobile/session/create", payload, headers)
        response = conn.getresponse()
        data = json.loads(response.read().decode('utf-8'))
        conn.close()
        
        if response.status == 200 and "session_id" in data:
            print(f"   OK - Session created: {data['session_id']}")
        else:
            print(f"   ERROR - Session creation failed: HTTP {response.status}")
            return False
    except Exception as e:
        print(f"   ERROR - {e}")
        return False
    
    print("\n" + "="*60)
    print("All tests passed! Phone Transfer is working correctly.")
    print("="*60 + "\n")
    return True

def start_test_servers():
    """Start backend and gateway for testing"""
    print("Starting test servers...")
    
    backend_cmd = [sys.executable, "backend/main_backend.py"]
    gateway_cmd = [
        str(Path("dist/PhoneTransferHost.exe").absolute()),
        "--port", str(GATEWAY_PORT),
        "--core-port", str(BACKEND_PORT)
    ]
    
    print(f"Backend: {' '.join(backend_cmd)}")
    print(f"Gateway: {' '.join(gateway_cmd)}")
    
    return None, None  # Return processes if you want to manage them

if __name__ == "__main__":
    try:
        # Wait a moment for services to be ready
        time.sleep(1)
        
        success = test_gateway()
        sys.exit(0 if success else 1)
    except KeyboardInterrupt:
        print("\n\nTest interrupted by user")
        sys.exit(1)
    except Exception as e:
        print(f"\nTest failed with error: {e}")
        import traceback
        traceback.print_exc()
        sys.exit(1)
