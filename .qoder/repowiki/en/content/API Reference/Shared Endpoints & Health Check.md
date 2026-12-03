# Shared Endpoints & Health Check

<cite>
**Referenced Files in This Document**   
- [backend/main.py](file://backend/main.py)
- [backend/main_backend.py](file://backend/main_backend.py)
- [electron/main.js](file://electron/main.js)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Dependency Analysis](#dependency-analysis)
7. [Performance Considerations](#performance-considerations)
8. [Troubleshooting Guide](#troubleshooting-guide)
9. [Conclusion](#conclusion)

## Introduction
This document describes ToolCEO’s shared backend endpoints used for service discovery and health monitoring:

- `GET /` returns basic service identity information.
- `GET /health` is the primary capability check used by the Electron frontend to detect whether a compatible ToolCEO backend is already running on the local port. It exposes a `mobile_transfer_api` capability flag that prevents the frontend from reusing an older backend version that does not support mobile transfer features.

It also documents CORS configuration, startup exception handling, platform-specific Windows socket fixes, backend process lifecycle behavior, error responses, status codes, debugging signals, deployment considerations, and best practices for health-check integration with load balancers or reverse proxies.

## Project Structure
The relevant implementation is concentrated in three files:

| File | Responsibility |
|---|---|
| [backend/main.py](file://backend/main.py) | FastAPI application definition, CORS middleware, startup event handler, root endpoint, health endpoint, and router registration. |
| [backend/main_backend.py](file://backend/main_backend.py) | Backend entry point; sets Python path, applies Windows socket fix, reads environment variables, and starts Uvicorn. |
| [electron/main.js](file://electron/main.js) | Electron main process logic that discovers or spawns the backend, probes `/health`, handles incompatible processes, manages Windows firewall rules, and configures the backend port. |

```mermaid
graph TB
  Client["Electron Frontend"] --> HTTP["HTTP /health Probe"]
  HTTP --> FastAPI["FastAPI Application"]
  FastAPI --> Root["GET /"]
  FastAPI --> Health["GET /health"]
  FastAPI --> Middlewares["CORS Middleware"]
  FastAPI --> Startup["Startup Exception Handler"]
  Electron["electron/main.js"] --> BackendLauncher["Backend Launcher"]
  BackendLauncher --> Uvicorn["Uvicorn Server"]
  Uvicorn --> FastAPI
```

**Diagram sources** 
- [backend/main.py:86-130](file://backend/main.py#L86-L130)
- [backend/main_backend.py:54-66](file://backend/main_backend.py#L54-L66)
- [electron/main.js:728-940](file://electron/main.js#L728-L940)

**Section sources**
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [electron/main.js:720-940](file://electron/main.js#L720-L940)

## Core Components

### Service Discovery Endpoint: `GET /`
- **Purpose:** Lightweight service discovery response indicating that the ToolCEO backend is active.
- **Method:** `GET`
- **Path:** `/`
- **Status code:** `200 OK`
- **Response body:** A JSON object containing a `status` field indicating that the backend is running.
- **Use case:** Confirm that the backend process is reachable and responsive before attempting more expensive operations.

**Section sources**
- [backend/main.py:122-125](file://backend/main.py#L122-L125)

### Capability Health Endpoint: `GET /health`
- **Purpose:** Used by the Electron frontend to determine whether a compatible backend is available and what capabilities it supports.
- **Method:** `GET`
- **Path:** `/health`
- **Status code:** `200 OK` when the backend is healthy.
- **Response body:** A JSON object containing:
  - `status`: Health indicator.
  - `mobile_transfer_api`: Boolean capability marker indicating support for the mobile transfer API. The frontend treats this as a compatibility gate.
- **Use case:** Avoid connecting to an older backend instance that lacks mobile transfer support.

**Section sources**
- [backend/main.py:127-130](file://backend/main.py#L127-L130)
- [electron/main.js:777-804](file://electron/main.js#L777-L804)

### CORS Middleware Configuration
- The backend enables CORS through FastAPI’s CORS middleware.
- Allowed origins are set broadly, credentials are allowed, all HTTP methods are permitted, and all headers are permitted.
- This allows the web interface and other cross-origin clients to call backend endpoints directly from browser-based contexts.

| Setting | Value |
|---|---|
| Allow origins | All origins |
| Allow credentials | Enabled |
| Allow methods | All methods |
| Allow headers | All headers |

**Section sources**
- [backend/main.py:86-96](file://backend/main.py#L86-L96)

### Startup Event Handler and Exception Management
- On startup, the backend installs a custom asyncio event-loop exception handler.
- The handler suppresses expected network disconnect errors such as `ConnectionResetError`, `ConnectionAbortedError`, and Windows error codes `10053` and `10054`.
- Unexpected exceptions continue through the original loop exception handler or the default handler.

```mermaid
flowchart TD
  Start["FastAPI startup event"] --> GetLoop["Get running asyncio event loop"]
  GetLoop --> InstallHandler["Install custom exception handler"]
  InstallHandler --> HandleException{"Exception received?"}
  HandleException -->|Yes| Classify["Classify exception type"]
  Classify --> Expected{"Expected disconnect error?"}
  Expected -->|Yes| Suppress["Suppress log noise"]
  Expected -->|No| Forward["Forward to original or default handler"]
  HandleException -->|No| Idle["Normal operation"]
```

**Diagram sources**
- [backend/main.py:98-119](file://backend/main.py#L98-L119)

**Section sources**
- [backend/main.py:98-119](file://backend/main.py#L98-L119)

### Platform-Specific Windows Socket Handling
On Windows, the backend patches the asyncio Proactor transport’s connection-loss callback to avoid unhandled exceptions when a client closes an asynchronous server-sent events connection prematurely. This stabilizes backend logs and avoids noisy crash-like callbacks during normal client disconnection scenarios.

```mermaid
flowchart TD
  Win32Check{"Platform is Windows?"}
  Win32Check -->|Yes| PatchTransport["Patch Proactor transport connection-loss callback"]
  Win32Check -->|No| SkipPatch["Skip patch"]
  PatchTransport --> ShutdownSocket["Shutdown and close socket safely"]
  ShutdownSocket --> DetachServer["Detach from server"]
  DetachServer --> MarkCalled["Mark connection lost as handled"]
```

**Diagram sources**
- [backend/main.py:2-27](file://backend/main.py#L2-L27)
- [backend/main_backend.py:14-43](file://backend/main_backend.py#L14-L43)

**Section sources**
- [backend/main.py:2-27](file://backend/main.py#L2-L27)
- [backend/main_backend.py:14-43](file://backend/main_backend.py#L14-L43)

## Architecture Overview
The Electron frontend owns the backend process lifecycle on desktop environments. It determines the backend port, checks whether a compatible backend is already listening, replaces incompatible legacy backends on Windows, optionally pre-authorizes Windows Firewall rules, and then launches either the packaged backend executable or the development Uvicorn server.

```mermaid
sequenceDiagram
    participant Electron as "Electron Main Process"
    participant OS as "Operating System"
    participant Backend as "ToolCEO Backend"
    participant FastAPI as "FastAPI App"

    Electron->>OS: Read TOOLCEO_PORT
    Electron->>Backend: GET http://127.0.0.1:${TOOLCEO_PORT}/health
    alt Compatible backend exists
        Backend-->>Electron: 200 OK with health JSON
        Electron->>Electron: Skip spawning backend
    else No compatible backend
        Electron->>OS: Optionally kill incompatible process (Windows)
        Electron->>OS: Optionally add firewall rule (Windows)
        Electron->>Backend: Spawn packaged backend or dev Uvicorn
        Backend-->>Electron: Process started
    end
```

**Diagram sources**
- [electron/main.js:728-940](file://electron/main.js#L728-L940)
- [backend/main_backend.py:54-66](file://backend/main_backend.py#L54-L66)

**Section sources**
- [electron/main.js:728-940](file://electron/main.js#L728-L940)
- [backend/main_backend.py:54-66](file://backend/main_backend.py#L54-L66)

## Detailed Component Analysis

### Backend Entry Point and Port Configuration
The backend entry point:
- Adds the backend directory and frozen package paths to `sys.path`.
- Applies the Windows socket fix before importing the FastAPI app.
- Reads the backend host and port from environment variables and command-line arguments.
- Starts Uvicorn with informational logging.

| Environment Variable | Default | Purpose |
|---|---:|---|
| `TOOLCEO_PORT` | `8765` | TCP port the backend listens on. |
| `TOOLCEO_HOST` | `0.0.0.0` | Network interface bound by Uvicorn. |

Command-line argument:
- `--port <number>` overrides the port when launching the packaged backend executable.

**Section sources**
- [backend/main_backend.py:1-68](file://backend/main_backend.py#L1-L68)

### Electron Backend Discovery Flow
The Electron process performs these steps:
1. Resolve `BACKEND_PORT` from `TOOLCEO_PORT`, defaulting to `8765`.
2. Construct `BACKEND_URL` using `http://127.0.0.1:${BACKEND_PORT}`.
3. Call `/health`.
4. Treat the backend as compatible only if the response status is `200`, `status` equals `"ok"`, and `mobile_transfer_api` is `true`.
5. If compatible, skip spawning another backend.
6. Otherwise, replace an incompatible `main_backend.exe` listener on Windows, wait briefly, and spawn the backend.

```mermaid
flowchart TD
  Start(["Electron startBackend"]) --> CheckEnv["Read TOOLCEO_PORT<br/>Default 8765"]
  CheckEnv --> ManualMode{"TOOLCEO_MANUAL_BACKEND=1?"}
  ManualMode -->|Yes| AssumeRunning["Assume backend already running"]
  ManualMode -->|No| ProbeHealth["GET /health"]
  ProbeHealth --> StatusOK{"HTTP 200?"}
  StatusOK -->|No| SpawnBackend["Spawn backend"]
  StatusOK -->|Yes| ParseJSON["Parse JSON body"]
  ParseJSON --> Capable{"status === 'ok'<br/>AND mobile_transfer_api === true"}
  Capable -->|Yes| SkipSpawn["Skip spawn"]
  Capable -->|No| ReplaceOrSpawn["Replace incompatible process<br/>then spawn backend"]
```

**Diagram sources**
- [electron/main.js:728-940](file://electron/main.js#L728-L940)

**Section sources**
- [electron/main.js:728-940](file://electron/main.js#L728-L940)

### Error Responses and Status Codes
The documented shared endpoints behave as follows:

| Endpoint | Success Response | Failure Behavior | Notes |
|---|---|---|---|
| `GET /` | `200 OK` with JSON containing a `status` field. | Likely FastAPI error response if route fails unexpectedly. | Intended for simple service discovery. |
| `GET /health` | `200 OK` with JSON containing `status` and `mobile_transfer_api`. | Non-`200` status indicates backend is unavailable or unhealthy. | Electron requires both `status === "ok"` and `mobile_transfer_api === true`. |
| Other backend routes | Defined by individual routers under `/api/*`. | Not covered by this document. | These are business endpoints, not health endpoints. |

Important operational interpretation:
- A non-`200` response from `/health` means the frontend should not consider the backend ready.
- A successful `200` response without the required capability fields is treated as incompatible by the current Electron logic.

**Section sources**
- [backend/main.py:122-130](file://backend/main.py#L122-L130)
- [electron/main.js:777-804](file://electron/main.js#L777-L804)

### Debugging Information Available Through These Endpoints
- `GET /` provides a minimal confirmation that the FastAPI application is responding.
- `GET /health` provides a readiness signal plus the `mobile_transfer_api` capability flag.
- The backend itself logs startup and exit events from the spawned process in Electron, but those logs come from the Electron process rather than the HTTP response bodies.

Recommended debugging workflow:
1. Verify the backend process is listening on the expected port.
2. Call `GET /health` manually or via a tool like `curl`.
3. Inspect the JSON payload for `status` and `mobile_transfer_api`.
4. If the backend was auto-spawned, inspect Electron console logs for backend launch messages.
5. On Windows, verify firewall rules if mobile access or external connectivity is required.

**Section sources**
- [backend/main.py:122-130](file://backend/main.py#L122-L130)
- [electron/main.js:777-940](file://electron/main.js#L777-L940)

## Dependency Analysis
The following diagram shows how the shared endpoints and their consumers depend on each other.

```mermaid
graph LR
  MainPy["backend/main.py"] --> FastAPI["FastAPI App"]
  MainPy --> CORSMiddleware["CORS Middleware"]
  MainPy --> RootEndpoint["GET /"]
  MainPy --> HealthEndpoint["GET /health"]
  MainBackend["backend/main_backend.py"] --> Uvicorn["Uvicorn Server"]
  Uvicorn --> FastAPI
  ElectronMain["electron/main.js"] --> HealthProbe["GET /health"]
  ElectronMain --> ProcessLifecycle["Backend Lifecycle"]
```

**Diagram sources**
- [backend/main.py:86-130](file://backend/main.py#L86-L130)
- [backend/main_backend.py:54-66](file://backend/main_backend.py#L54-L66)
- [electron/main.js:728-940](file://electron/main.js#L728-L940)

**Section sources**
- [backend/main.py:86-130](file://backend/main.py#L86-L130)
- [backend/main_backend.py:54-66](file://backend/main_backend.py#L54-L66)
- [electron/main.js:728-940](file://electron/main.js#L728-L940)

## Performance Considerations
- Both shared endpoints are lightweight and do not perform heavy computation.
- The `/health` endpoint is intentionally cheap so it can be polled frequently during startup.
- The Electron probe includes a timeout, preventing long waits when the backend is unreachable.
- CORS is configured permissively for local desktop integration; keep this in mind when exposing the backend behind a public-facing proxy.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Backend Is Not Detected by Electron
Symptoms:
- Electron repeatedly attempts to spawn the backend.
- `/health` is called but does not return the expected capability payload.

Checks:
- Confirm the backend is listening on the correct port.
- Verify that `GET /health` returns `200 OK` with `status` equal to `"ok"` and `mobile_transfer_api` equal to `true`.
- Ensure the backend is not an older version lacking the mobile transfer capability marker.

**Section sources**
- [electron/main.js:777-804](file://electron/main.js#L777-L804)
- [backend/main.py:127-130](file://backend/main.py#L127-L130)

### Incompatible Backend Running on the Same Port
Symptoms:
- An older ToolCEO backend occupies the port.
- Electron detects incompatibility and kills the old process on Windows.

Behavior:
- Electron scans listening TCP sockets, identifies `main_backend.exe` processes, and terminates them.
- After termination, Electron waits briefly before starting the new backend.

**Section sources**
- [electron/main.js:733-776](file://electron/main.js#L733-L776)
- [electron/main.js:804-833](file://electron/main.js#L804-L833)

### Windows Firewall Blocking Access
Symptoms:
- External devices cannot reach the backend over the network.
- Mobile upload or cross-machine access fails.

Behavior:
- Electron adds Windows Firewall rules for the packaged backend executable and for the backend port.
- Development mode adds similar rules for the Python executable and the backend port.

**Section sources**
- [electron/main.js:833-912](file://electron/main.js#L833-L912)

### Excessive Windows Connection Reset Errors
Symptoms:
- Backend logs show repeated connection reset or Windows error `10054` messages.

Resolution:
- The backend patches the Windows asyncio transport to handle client-initiated SSE disconnects gracefully.
- This reduces noise and prevents expected disconnects from surfacing as unhandled exceptions.

**Section sources**
- [backend/main.py:2-27](file://backend/main.py#L2-L27)
- [backend/main_backend.py:14-43](file://backend/main_backend.py#L14-L43)
- [backend/main.py:98-119](file://backend/main.py#L98-L119)

### CORS Issues from Web Interfaces
Symptoms:
- Browser-based web interfaces cannot call backend endpoints due to cross-origin restrictions.

Configuration:
- CORS is enabled with broad allow settings.
- For production deployments behind a reverse proxy, ensure the proxy forwards requests correctly and does not strip necessary headers.

**Section sources**
- [backend/main.py:86-96](file://backend/main.py#L86-L96)

## Conclusion
ToolCEO’s shared backend endpoints provide a small but important contract:
- `GET /` confirms the backend is alive.
- `GET /health` confirms readiness and capability, specifically mobile transfer API support.
- CORS is enabled for flexible local integration.
- Startup exception handling and Windows socket fixes improve stability.
- The Electron frontend uses `/health` as the authoritative source for backend availability and compatibility.

For production deployments, treat `/health` as a readiness endpoint, preserve its capability marker semantics, and configure your load balancer or reverse proxy to forward health checks reliably while respecting CORS and authentication boundaries appropriate to your deployment model.