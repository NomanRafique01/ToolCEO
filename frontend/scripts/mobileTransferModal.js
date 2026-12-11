/**
 * frontend/scripts/mobileTransferModal.js
 *
 * Renders the "Send from Phone" QR pairing panel DIRECTLY INSIDE the drop zone,
 * matching the native ToolCEO in-place morphing pattern (no separate overlay/window).
 */

import { getActiveTool, onToolChange, setToolSwitchGuard } from './toolstate.js';
import { pushNotification } from './notificationStore.js';
import { handleExternalFiles, showPhoneReceiveProgress, clearPhoneReceiveProgress } from './dropzone.js';
import { bindMirrorSession, unbindMirrorSession, setDesktopClearNotifySuppressed } from './mobileJobMirror.js';

let _activeSessionId = null;
let _pollTimer = null;
let _activeMobileUrl = null;
let _networkQrUrls = [];
let _networkQrIndex = 0;
let _networkQrTimer = null;
let _connectedNotified = false;
let _activeToolLabel = null;
let _pairedToolId = null;
let _suppressDisconnectNotice = false;
const _ingestedFileKeys = new Set();
let _ingestingFiles = false;
let _executingFromPhone = false;
let _phoneDisconnectCandidateAt = 0;

function _deriveToolOptions(tool) {
  const tid = (tool?.id || '').toLowerCase();
  const label = tool?.label || 'Convert';

  let output_ext = 'pdf';
  if (tid.includes('-')) {
    const parts = tid.split('-');
    output_ext = parts[parts.length - 1];
  } else if (tid === 'image_compressor' || tid.startsWith('archive-')) {
    output_ext = 'zip';
  } else if (tid === 'slice-cutter') {
    output_ext = 'png';
  } else if (tid === 'compress' || tid === 'merge' || tid === 'split' || tid === 'encrypt' || tid === 'add-pages') {
    output_ext = 'pdf';
  }

  const isMulti = tid === 'images-pdf' || tid === 'image_compressor' || tid === 'merge' || tid === 'add-pages' ||
                  tid.endsWith('-pdf') || tid.startsWith('jpg-') || tid.startsWith('png-') ||
                  tid.startsWith('webp-') || tid.startsWith('svg-') || tid.startsWith('archive-create') ||
                  tid === 'archive-merge';

  const isReorder = tid === 'images-pdf' || tid === 'merge' || tid === 'jpg-pdf' ||
                    tid === 'png-pdf' || tid === 'webp-pdf' || tid === 'svg-pdf' ||
                    tid === 'archive-merge';

  const hasModeToggle = tid === 'jpg-pdf' || tid === 'png-pdf' || tid === 'webp-pdf' ||
                        tid === 'svg-pdf' || tid === 'images-pdf';

  let action_label = label;
  if (tid === 'images-pdf') action_label = 'Convert to PDF';
  else if (tid === 'image_compressor') action_label = 'Compress';
  else if (tid === 'compress') action_label = 'Compress PDF';
  else if (tid === 'split') action_label = 'Split PDF';
  else if (tid === 'merge') action_label = 'Merge PDF';
  else if (tid === 'add-pages') action_label = 'Add Pages to PDF';
  else if (tid === 'encrypt') action_label = 'Encrypt PDF';
  else if (tid === 'slice-cutter') action_label = 'Slice & Cut';

  return {
    action_label,
    output_ext,
    supports_multi: isMulti,
    supports_reorder: isReorder,
    has_mode_toggle: hasModeToggle,
  };
}

function _isPhoneLive() {
  return Boolean(_activeSessionId && _connectedNotified);
}

function _notifyDisconnectBeforeLoad(requestedName) {
  const connectedName = _activeToolLabel || getActiveTool()?.label || getActiveTool()?.name || 'the current tool';
  const loadName = requestedName || 'this tool';
  pushNotification({
    type: 'warning',
    message: `To load ${loadName}, please first disconnect ${connectedName} from phone`,
  });
}

async function _fetchBackendWithRetry(url, options, attempts = 15) {
  let lastError = null;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url, options);
      if (response.ok || attempt === attempts - 1) return response;
    } catch (error) {
      lastError = error;
      if (attempt === attempts - 1) throw error;
    }

    // Packaged Python startup can take a moment after the Electron window is
    // visible. Retry both connection failures and an incompatible backend
    // being replaced on the shared local port.
    await new Promise((resolve) => setTimeout(resolve, 350));
  }

  throw lastError || new Error('Backend is unavailable');
}

function _guardToolSwitch(nextTool, currentTool) {
  if (!_isPhoneLive()) return true;
  // Clearing the active tool is how sidebar/category navigation resets the
  // hero. Refuse it silently while paired so browsing other categories keeps
  // the session alive and the tool is still connected when the user returns.
  if (!nextTool) return false;
  const nextId = nextTool?.id || null;
  const currentId = currentTool?.id || _pairedToolId || null;
  if (nextId && currentId && String(nextId) === String(currentId)) return true;
  _notifyDisconnectBeforeLoad(nextTool?.label || nextTool?.name || null);
  return false;
}

setToolSwitchGuard(_guardToolSwitch);

function _networkQrWaitingText() {
  if (_networkQrUrls.length < 2) return 'Waiting for phone to scan…';
  const current = _networkQrUrls[_networkQrIndex];
  let host = '';
  try { host = new URL(current).hostname; } catch (_) {}
  return `Scan QR · Trying network ${_networkQrIndex + 1}/${_networkQrUrls.length}${host ? ` (${host})` : ''}`;
}

function _stopNetworkQrRotation() {
  if (_networkQrTimer) clearInterval(_networkQrTimer);
  _networkQrTimer = null;
}

function _startNetworkQrRotation(qrImg, statusText) {
  _stopNetworkQrRotation();
  if (_networkQrUrls.length < 2) return;
  _networkQrTimer = setInterval(async () => {
    if (!_activeSessionId || _connectedNotified || !qrImg?.isConnected) {
      _stopNetworkQrRotation();
      return;
    }
    _networkQrIndex = (_networkQrIndex + 1) % _networkQrUrls.length;
    _activeMobileUrl = _networkQrUrls[_networkQrIndex];
    try {
      const qr = await window.toolceo?.generateQrCode?.(_activeMobileUrl, { width: 190, margin: 1 });
      if (!qr?.ok || !qrImg.isConnected) return;
      qrImg.src = qr.dataUrl;
      if (statusText) statusText.textContent = _networkQrWaitingText();
    } catch (_) {}
  }, 8000);
}

// Selecting another tool (or clearing the selection) must tear the QR panel
// down: its dz-has-phone-transfer class hides the dropzone's default contents,
// so a stale panel would block the newly selected tool from rendering.
onToolChange((tool) => {
  if (!_activeSessionId) return;
  if (tool && _pairedToolId && String(tool.id) === String(_pairedToolId)) return;
  closeMobileTransferModal();
});

/**
 * Opens the mobile transfer panel directly inside the dropzone.
 */
export async function openMobileTransferModal() {
  const zone = document.getElementById('drop-zone');
  if (!zone) return;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    pushNotification({
      type: 'warning',
      message: 'You are currently offline',
      detail: 'Connect to the internet to share files from your phone.',
    });
    return;
  }

  if (_activeSessionId && _connectedNotified) {
    _ensureConnectedBadge('connected');
    return;
  }

  // Clear previous panel if any
  closeMobileTransferModal();

  const tool = getActiveTool();
  if (!tool) {
    pushNotification({
      type: 'warning',
      message: 'Please Select a Tool First',
    });
    return;
  }

  const toolName = tool.label || tool.name || 'Tool';
  const formatLabel = _mobileFormatLabel(tool);
  _activeToolLabel = toolName;
  _pairedToolId = tool.id || null;

  // Theme the panel to the active tool's color
  const toolColor = tool.color || '#00E5C0';
  _applyToolAccent(toolColor);

  // Set active class on dropzone
  zone.classList.add('dz-has-phone-transfer');

  const isLongScreenshotTool = tool.id === 'long-screen-shot';
  const toolBadge = `<div class="dz-phone-tool-badge${isLongScreenshotTool ? ' dz-phone-tool-badge--reserved-hidden' : ''}"${isLongScreenshotTool ? ' aria-hidden="true"' : ''}>${toolName}</div>`;
  const panelHtml = `
    <div class="dz-phone-panel" id="dz-phone-panel">
      <!-- Header -->
      <div class="dz-phone-header">
        <div class="dz-phone-header-text">
          <h3>Send from Phone</h3>
          <p>Scan to transfer ${formatLabel} directly to this tool</p>
        </div>
        <div class="dz-phone-header-right">
          ${toolBadge}
          <button type="button" class="dz-phone-close-btn" id="dz-phone-close-btn" title="Back to dropzone">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
      </div>

      <!-- Main content — two-column layout -->
      <div class="dz-phone-body">
      <!-- Left: QR -->
      <div class="dz-phone-qr-box">
        <div class="dz-phone-qr-card">
          <div class="dz-phone-qr-loader" id="dz-phone-qr-loader">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#00E5C0" stroke-width="2.5" stroke-linecap="round">
              <path d="M21 12a9 9 0 1 1-6.219-8.56"></path>
            </svg>
            <span>Generating…</span>
          </div>
          <img id="dz-phone-qr-img" class="dz-phone-qr-img" style="display: none;" alt="QR Code" />
        </div>
      </div>

      <!-- Right: Status + Steps + Actions -->
      <div class="dz-phone-details">
        <div class="dz-phone-status-pill" id="dz-phone-status-pill">
          <span class="dz-phone-status-dot"></span>
          <span id="dz-phone-status-text">Generating QR code…</span>
        </div>

        <div class="dz-phone-steps">
          <div class="dz-phone-step">
            <span class="dz-phone-step-num">1</span>
            <span>Connect phone to the same Wi-Fi network</span>
          </div>
          <div class="dz-phone-step">
            <span class="dz-phone-step-num">2</span>
            <span>Scan the QR code with your phone camera</span>
          </div>
          <div class="dz-phone-step">
            <span class="dz-phone-step-num">3</span>
            <span>Select or snap photos to upload directly</span>
          </div>
        </div>

        <div class="dz-phone-footer">
          <button type="button" class="dz-phone-cancel-btn" id="dz-phone-cancel-btn">← Back to Dropzone</button>
          <button type="button" class="dz-phone-copy-btn" id="dz-phone-copy-btn">Copy Link</button>
        </div>
      </div>
      </div>
    </div>
  `;

  zone.insertAdjacentHTML('beforeend', panelHtml);

  // Bind close and cancel handlers
  document.getElementById('dz-phone-close-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeMobileTransferModal();
  });

  document.getElementById('dz-phone-cancel-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeMobileTransferModal();
  });

  document.getElementById('dz-phone-copy-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (_activeMobileUrl) {
      navigator.clipboard.writeText(_activeMobileUrl).then(() => {
        const btn = document.getElementById('dz-phone-copy-btn');
        if (btn) {
          btn.textContent = '✓ Copied';
          setTimeout(() => { btn.textContent = 'Copy Link'; }, 2000);
        }
      });
    }
  });

  // Prevent clicks inside panel from triggering file picker
  document.getElementById('dz-phone-panel')?.addEventListener('click', (e) => {
    e.stopPropagation();
  });

  // Call backend to create pairing session
  try {
    const backendUrl = window.TOOLCEO_BACKEND_URL || 'http://127.0.0.1:8765';
    const formatMeta = getToolFormatMeta(tool);
    const toolOpts = _deriveToolOptions(tool);
    const lanInterfaces = await (window.toolceo?.getNetworkIps?.() || Promise.resolve([])).catch(() => []);
    const res = await _fetchBackendWithRetry(`${backendUrl}/api/mobile/session/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tool: tool.id,
        tool_name: toolName,
        color: tool.color || '#00E5C0',
        bg: tool.bg || 'rgba(0, 229, 192, 0.15)',
        icon: tool.icon || '',
        mainText: tool.mainText || '',
        subText: tool.subText || '',
        tag: tool.tag || '',
        action_label: toolOpts.action_label,
        output_ext: toolOpts.output_ext,
        supports_multi: toolOpts.supports_multi,
        supports_reorder: toolOpts.supports_reorder,
        has_mode_toggle: toolOpts.has_mode_toggle,
        allowed_exts: formatMeta.allowed_exts,
        accept_attr: formatMeta.accept_attr,
        format_label: formatMeta.format_label,
        allows_camera: formatMeta.allows_camera,
        lan_ips: lanInterfaces,
      }),
    });

    if (!res.ok) {
      const failure = await res.json().catch(() => ({}));
      throw new Error(failure.detail || `Pairing request failed (${res.status})`);
    }
    const sessionData = await res.json();
    _activeSessionId = sessionData.session_id;
    _networkQrUrls = Array.isArray(sessionData.network_urls) && sessionData.network_urls.length
      ? sessionData.network_urls
      : [sessionData.url];
    _networkQrIndex = 0;
    _activeMobileUrl = _networkQrUrls[0] || sessionData.url;

    const gateway = await window.toolceo?.checkPhoneTransferGateway?.(_activeSessionId);
    if (gateway && !gateway.ok) throw new Error(gateway.error || 'Phone Transfer gateway is unavailable.');

    // Bind this session so any tool job is automatically mirrored to the phone
    bindMirrorSession(_activeSessionId, tool.id || null);

    // Generate QR code
    let qrDataUrl = null;
    if (window.toolceo?.generateQrCode) {
      const qrRes = await window.toolceo.generateQrCode(_activeMobileUrl, { width: 190, margin: 1 });
      if (qrRes?.ok) qrDataUrl = qrRes.dataUrl;
    }

    if (!qrDataUrl) {
      throw new Error('Could not generate the QR code. Please try again.');
    }

    const qrLoader = document.getElementById('dz-phone-qr-loader');
    const qrImg = document.getElementById('dz-phone-qr-img');
    const statusText = document.getElementById('dz-phone-status-text');

    if (qrImg) {
      // Wire handlers BEFORE setting src. For base64 data URLs Chromium
      // resolves the image synchronously — if src is set first the 'load'
      // event can fire before the onload handler is attached (first-click
      // race) leaving the spinner stuck and the QR image hidden forever.
      qrImg.onload = () => {
        if (qrLoader) qrLoader.style.display = 'none';
        qrImg.style.display = 'block';
        if (statusText) statusText.textContent = _networkQrWaitingText();
      };
      qrImg.onerror = () => {
        if (qrLoader) {
          qrLoader.classList.add('is-error');
          const label = qrLoader.querySelector('span');
          if (label) label.textContent = 'QR code unavailable';
        }
        if (statusText) statusText.textContent = 'Could not load QR code. Please try again.';
      };
      qrImg.src = qrDataUrl;

      // Safety net: data URLs can decode so fast that 'load' fires in the
      // same microtask as the src assignment, before the JS engine returns
      // to the event-listener queue. If img.complete is already true after
      // setting src, the onload callback will never fire — reveal manually.
      if (qrImg.complete && qrImg.naturalWidth > 0) {
        if (qrLoader) qrLoader.style.display = 'none';
        qrImg.style.display = 'block';
        if (statusText) statusText.textContent = _networkQrWaitingText();
      }
      _startNetworkQrRotation(qrImg, statusText);
    }

    // Start polling
    _startPolling(backendUrl, _activeSessionId);

  } catch (err) {
    console.error('[mobile-transfer]', err);
    _stopNetworkQrRotation();
    if (_activeSessionId) {
      const sessionId = _activeSessionId;
      const backendUrl = window.TOOLCEO_BACKEND_URL || 'http://127.0.0.1:8765';
      fetch(`${backendUrl}/api/mobile/session/${sessionId}`, { method: 'DELETE' }).catch(() => {});
      _activeSessionId = null;
      _activeMobileUrl = null;
      _networkQrUrls = [];
      _networkQrIndex = 0;
      unbindMirrorSession();
    }
    const statusText = document.getElementById('dz-phone-status-text');
    const qrLoader = document.getElementById('dz-phone-qr-loader');
    if (qrLoader) {
      qrLoader.classList.add('is-error');
      const label = qrLoader.querySelector('span');
      if (label) label.textContent = 'QR code unavailable';
    }
    if (statusText) statusText.textContent = 'Error: ' + err.message;
  }
}

/**
 * Returns complete format metadata (allowed extensions, accept attribute, format label, camera allowed)
 * for the given tool, used by the mobile upload page to validate and filter files.
 */
export function getToolFormatMeta(tool) {
  const id = String(tool?.id || '').toLowerCase();

  // 1. Images to PDF
  if (id === 'images-pdf') {
    return {
      allowed_exts: ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif', '.tiff', '.tif', '.svg', '.avif', '.heic', '.heif'],
      accept_attr: 'image/*,.png,.jpg,.jpeg,.webp,.bmp,.gif,.tiff,.tif,.svg,.avif,.heic,.heif',
      format_label: 'Image files (PNG, JPG, WebP, SVG...)',
      allows_camera: true,
    };
  }

  // 2. Specific Image input tools
  if (id === 'image_compressor' || id === 'slice-cutter') {
    return {
      allowed_exts: ['.jpg', '.jpeg', '.png', '.webp', '.avif', '.gif', '.bmp', '.dib', '.tiff', '.tif', '.ico', '.heic', '.heif', '.svg'],
      accept_attr: 'image/*,.jpg,.jpeg,.png,.webp,.avif,.gif,.bmp,.dib,.tiff,.tif,.ico,.heic,.heif,.svg',
      format_label: 'Image files (JPG, PNG, WebP...)',
      allows_camera: true,
    };
  }
  if (id === 'jpg' || id.startsWith('jpg-')) {
    return {
      allowed_exts: ['.jpg', '.jpeg'],
      accept_attr: 'image/jpeg,.jpg,.jpeg',
      format_label: 'JPG / JPEG images (.jpg, .jpeg)',
      allows_camera: true,
    };
  }
  if (id === 'png' || id.startsWith('png-')) {
    return {
      allowed_exts: ['.png'],
      accept_attr: 'image/png,.png',
      format_label: 'PNG images (.png)',
      allows_camera: true,
    };
  }
  if (id === 'webp' || id.startsWith('webp-')) {
    return {
      allowed_exts: ['.webp'],
      accept_attr: 'image/webp,.webp',
      format_label: 'WebP images (.webp)',
      allows_camera: true,
    };
  }
  if (id === 'svg' || id.startsWith('svg-')) {
    return {
      allowed_exts: ['.svg'],
      accept_attr: 'image/svg+xml,.svg',
      format_label: 'SVG vector files (.svg)',
      allows_camera: false,
    };
  }
  if (id === 'gif' || id.startsWith('gif-')) {
    return {
      allowed_exts: ['.gif'],
      accept_attr: 'image/gif,.gif',
      format_label: 'GIF images (.gif)',
      allows_camera: true,
    };
  }
  if (id === 'bmp' || id.startsWith('bmp-')) {
    return {
      allowed_exts: ['.bmp'],
      accept_attr: 'image/bmp,.bmp',
      format_label: 'BMP images (.bmp)',
      allows_camera: true,
    };
  }
  if (id === 'tiff' || id.startsWith('tiff-')) {
    return {
      allowed_exts: ['.tiff', '.tif'],
      accept_attr: 'image/tiff,.tiff,.tif',
      format_label: 'TIFF images (.tiff, .tif)',
      allows_camera: true,
    };
  }
  if (id === 'heic' || id.startsWith('heic-')) {
    return {
      allowed_exts: ['.heic', '.heif'],
      accept_attr: '.heic,.heif,image/heic,image/heif',
      format_label: 'HEIC images (.heic, .heif)',
      allows_camera: true,
    };
  }

  // 3. PDF tools
  if (id === 'merge' || id === 'add-pages' || id.startsWith('pdf-') || id.match(/^(split|compress|encrypt|watermark|edit-pdf|editor|extract-images|extractor|rotate)$/) || id.endsWith('-pdf')) {
    const isEncrypt = id === 'encrypt';
    return {
      allowed_exts: isEncrypt ? ['.pdf', '.tceo'] : ['.pdf'],
      accept_attr: isEncrypt ? '.pdf,.tceo,application/pdf' : '.pdf,application/pdf',
      format_label: isEncrypt ? 'PDF or TCEO files (.pdf, .tceo)' : 'PDF documents (.pdf)',
      allows_camera: false,
    };
  }

  // 4. Document tools
  if (id.startsWith('docx-') || id === 'docx') {
    return {
      allowed_exts: ['.docx'],
      accept_attr: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      format_label: 'Word documents (.docx)',
      allows_camera: false,
    };
  }
  if (id.startsWith('xlsx-') || id === 'xlsx') {
    return {
      allowed_exts: ['.xlsx', '.xls'],
      accept_attr: '.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      format_label: 'Excel spreadsheets (.xlsx, .xls)',
      allows_camera: false,
    };
  }
  if (id.startsWith('pptx-') || id === 'pptx') {
    return {
      allowed_exts: ['.pptx', '.ppt'],
      accept_attr: '.pptx,.ppt,application/vnd.openxmlformats-officedocument.presentationml.presentation',
      format_label: 'PowerPoint presentations (.pptx, .ppt)',
      allows_camera: false,
    };
  }
  if (id.startsWith('txt-') || id === 'txt') {
    return {
      allowed_exts: ['.txt'],
      accept_attr: '.txt,text/plain',
      format_label: 'Plain text files (.txt)',
      allows_camera: false,
    };
  }
  if (id.startsWith('odt-') || id === 'odt') {
    return {
      allowed_exts: ['.odt'],
      accept_attr: '.odt,application/vnd.oasis.opendocument.text',
      format_label: 'OpenDocument text files (.odt)',
      allows_camera: false,
    };
  }
  if (id.startsWith('csv-') || id === 'csv') {
    return {
      allowed_exts: ['.csv'],
      accept_attr: '.csv,text/csv',
      format_label: 'CSV files (.csv)',
      allows_camera: false,
    };
  }

  // 5. Ebooks
  if (id.startsWith('epub-') || id === 'epub') {
    return { allowed_exts: ['.epub'], accept_attr: '.epub,application/epub+zip', format_label: 'EPUB eBooks (.epub)', allows_camera: false };
  }
  if (id.startsWith('mobi-') || id === 'mobi') {
    return { allowed_exts: ['.mobi'], accept_attr: '.mobi,application/x-mobipocket-ebook', format_label: 'MOBI eBooks (.mobi)', allows_camera: false };
  }
  if (id.startsWith('azw3-') || id === 'azw3') {
    return { allowed_exts: ['.azw3'], accept_attr: '.azw3', format_label: 'AZW3 eBooks (.azw3)', allows_camera: false };
  }
  if (id.startsWith('fb2-') || id === 'fb2') {
    return { allowed_exts: ['.fb2'], accept_attr: '.fb2', format_label: 'FB2 eBooks (.fb2)', allows_camera: false };
  }
  if (id.startsWith('rtf-') || id === 'rtf') {
    return { allowed_exts: ['.rtf'], accept_attr: '.rtf,application/rtf,text/rtf', format_label: 'RTF documents (.rtf)', allows_camera: false };
  }

  // 6. Archives
  if (id.startsWith('archive-create-') || id.startsWith('archive-folder-') || id === 'archive-merge') {
    return { allowed_exts: ['*'], accept_attr: '*/*', format_label: 'Any files', allows_camera: false };
  }
  if (id === 'archive-extract-zip' || id === 'arc-zip-to-7z' || id === 'arc-zip-to-tar' || id === 'arc-zip-to-tar-gz' || id === 'arc-zip-to-rar') {
    return { allowed_exts: ['.zip'], accept_attr: '.zip,application/zip', format_label: 'ZIP archives (.zip)', allows_camera: false };
  }
  if (id === 'archive-extract-rar' || id === 'arc-rar-to-zip' || id === 'arc-rar-to-7z' || id === 'arc-rar-to-tar' || id === 'arc-rar-to-tar-gz') {
    return { allowed_exts: ['.rar'], accept_attr: '.rar,application/x-rar-compressed', format_label: 'RAR archives (.rar)', allows_camera: false };
  }
  if (id === 'archive-extract-7z' || id === 'arc-7z-to-zip' || id === 'arc-7z-to-tar' || id === 'arc-7z-to-tar-gz' || id === 'arc-7z-to-rar') {
    return { allowed_exts: ['.7z'], accept_attr: '.7z,application/x-7z-compressed', format_label: '7Z archives (.7z)', allows_camera: false };
  }
  if (id === 'archive-extract-tar' || id === 'arc-tar-to-zip' || id === 'arc-tar-to-7z' || id === 'arc-tar-to-gz' || id === 'arc-tar-to-rar') {
    return { allowed_exts: ['.tar'], accept_attr: '.tar,application/x-tar', format_label: 'TAR archives (.tar)', allows_camera: false };
  }
  if (id === 'archive-extract-tar-gz' || id === 'arc-tar-gz-to-zip' || id === 'arc-tar-gz-to-7z' || id === 'arc-tar-gz-to-tar' || id === 'arc-tar-gz-to-rar') {
    return { allowed_exts: ['.tar.gz', '.tgz'], accept_attr: '.tar.gz,.tgz,application/gzip', format_label: 'TAR.GZ archives (.tar.gz, .tgz)', allows_camera: false };
  }
  if (id.startsWith('archive-protect') || id.startsWith('archive-unlock') || id.startsWith('archive-duplicate') || id.startsWith('archive-inspector')) {
    return {
      allowed_exts: ['.zip', '.7z', '.rar', '.tar', '.tar.gz', '.tgz', '.tar.bz2', '.tbz2', '.tar.xz', '.txz', '.gz', '.bz2', '.xz', '.wim', '.iso', '.cab'],
      accept_attr: '.zip,.7z,.rar,.tar,.tar.gz,.tgz,.tar.bz2,.tar.xz,.gz,.bz2,.xz,.wim,.iso,.cab',
      format_label: 'Archive files (.zip, .7z, .rar, .tar...)',
      allows_camera: false,
    };
  }

  // Fallback
  return {
    allowed_exts: ['*'],
    accept_attr: '*/*',
    format_label: 'files',
    allows_camera: false,
  };
}

/**
 * Returns a human-readable format label for the subtitle, e.g. "PDFs", "images", "EPUB files".
 * Derived purely from the tool id so no extra data is needed on the tool object.
 */
function _mobileFormatLabel(tool) {
  if (!tool) return 'files';
  const id = String(tool.id || '');

  // Multi-file PDF tools
  if (id === 'merge' || id === 'images-pdf' || id === 'add-pages') {
    if (id === 'merge') return 'PDFs';
    if (id === 'add-pages') return 'PDFs';
    return 'images';
  }

  // PDF family (single PDF in)
  if (id.startsWith('pdf-') || id.match(/^(split|compress|encrypt|watermark|edit-pdf|extract-images|pdf-to-)/) ||
      /^(split|compress|encrypt|watermark)$/.test(id)) return 'a PDF';
  if (id.endsWith('-pdf') && !id.startsWith('archive')) return 'a PDF';

  // Image categories
  if (id === 'image_compressor') return 'images';
  if (id === 'slice-cutter') return 'an image';
  if (id.match(/^(jpg|jpeg)(-|$)/) || id === 'jpg') return 'a JPG';
  if (id.match(/^png(-|$)/) || id === 'png') return 'a PNG';
  if (id.match(/^webp(-|$)/) || id === 'webp') return 'a WebP';
  if (id === 'svg' || id.startsWith('svg-')) return 'an SVG';
  if (id === 'gif' || id.startsWith('gif-')) return 'a GIF';
  if (id === 'bmp' || id.startsWith('bmp-')) return 'a BMP';
  if (id === 'tiff' || id.startsWith('tiff-')) return 'a TIFF';
  if (id === 'heic' || id.startsWith('heic-')) return 'a HEIC';
  if (/^(jpg-|jpeg-|png-|webp-|gif-|bmp-|tiff-)/.test(id)) return 'an image';

  // Ebook input formats
  if (id.startsWith('epub-')) return 'an EPUB';
  if (id.startsWith('mobi-')) return 'a MOBI';
  if (id.startsWith('azw3-')) return 'an AZW3';
  if (id.startsWith('fb2-')) return 'an FB2';
  if (id.startsWith('rtf-') && !id.startsWith('archive')) return 'an RTF';

  // Document input formats
  if (id.startsWith('docx-') || id === 'docx') return 'a DOCX';
  if (id.startsWith('xlsx-') || id === 'xlsx') return 'an XLSX';
  if (id.startsWith('pptx-') || id === 'pptx') return 'a PPTX';
  if (id.startsWith('csv-') || id === 'csv') return 'a CSV';
  if (id.startsWith('odt-') || id === 'odt') return 'an ODT';
  if (id.startsWith('txt-') || id === 'txt') return 'a TXT';

  // Archive create tools (accept any files/folder)
  if (id.startsWith('archive-folder-')) return 'a folder';
  if (id.startsWith('archive-create-') || id.startsWith('archive-merge')) return 'files';

  // Archive extract / convert / utility — identify the container format
  if (id.includes('zip')) return 'a ZIP';
  if (id.includes('7z')) return 'a 7Z';
  if (id.includes('rar')) return 'a RAR';
  if (id.includes('tar-gz') || id.includes('tar.gz')) return 'a TAR.GZ';
  if (id.includes('tar-bz2')) return 'a TAR.BZ2';
  if (id.includes('tar-xz')) return 'a TAR.XZ';
  if (id.includes('tar')) return 'a TAR';
  if (id.includes('gz')) return 'a GZ';
  if (id.includes('bz2')) return 'a BZ2';
  if (id.includes('xz')) return 'an XZ';
  if (id.includes('iso')) return 'an ISO';
  if (id.includes('cab')) return 'a CAB';
  if (id.includes('wim')) return 'a WIM';
  if (id.includes('dmg')) return 'a DMG';
  if (id.startsWith('archive-')) return 'an archive';

  return 'files';
}


function _withAlpha(hex, alpha) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function _accentTargets() {
  return [document.getElementById('drop-zone'), document.querySelector('.hero-card')].filter(Boolean);
}

function _applyToolAccent(toolColor) {
  for (const el of _accentTargets()) {
    el.style.setProperty('--tool-accent', toolColor);
    el.style.setProperty('--tool-accent-soft', _withAlpha(toolColor, 0.10));
    el.style.setProperty('--tool-accent-mid', _withAlpha(toolColor, 0.20));
    el.style.setProperty('--tool-accent-border', _withAlpha(toolColor, 0.35));
    el.style.setProperty('--tool-accent-glow', _withAlpha(toolColor, 0.15));
  }
}

function _clearToolAccent() {
  for (const el of _accentTargets()) {
    el.style.removeProperty('--tool-accent');
    el.style.removeProperty('--tool-accent-soft');
    el.style.removeProperty('--tool-accent-mid');
    el.style.removeProperty('--tool-accent-border');
    el.style.removeProperty('--tool-accent-glow');
  }
}

/**
 * Hide the QR pairing panel and restore the normal drop zone while the
 * phone session stays alive (polling continues).
 */
function _revealDropZoneWhilePaired(mode = 'connected') {
  const zone = document.getElementById('drop-zone');
  if (!zone) return;
  zone.querySelector('.dz-phone-panel')?.remove();
  zone.classList.remove('dz-has-phone-transfer');
  zone.classList.add('dz-phone-paired');
  _ensureConnectedBadge(mode);
}

/**
 * True while a phone session is live and the dropzone is in paired mode.
 */
export function isPhonePaired() {
  return Boolean(_activeSessionId && document.getElementById('drop-zone')?.classList.contains('dz-phone-paired'));
}

/**
 * Shown when the user tries to pick/paste/drop files on PC while the phone is connected.
 */
export function notifyPhoneSelectRequired() {
  const tool = getActiveTool();
  const toolName = tool?.label || tool?.name || _activeToolLabel || 'This tool';
  const formatLabel = _mobileFormatLabel(tool);
  pushNotification({
    type: 'info',
    message: `${toolName} is connected with your Phone, Please Select ${formatLabel} from your phone`,
  });
}

function _ensureConnectedBadge(mode = 'connected') {
  const header = document.querySelector('.hero-card-header');
  if (!header) return;

  let host = header.querySelector('.hero-header-right');
  if (!host) {
    host = document.createElement('div');
    host.className = 'hero-header-right';
    header.appendChild(host);
  }

  // Keep the tool badge (.hero-hint) anchored at the right end of .hero-header-right
  // so adding phone status + disconnect controls never displaces it into the middle.
  const heroHint = header.querySelector('.hero-hint');
  if (heroHint && heroHint.parentElement !== host) {
    host.appendChild(heroHint);
  }

  document.getElementById('drop-zone')?.querySelector('#dz-phone-live-badge')?.remove();
  document.getElementById('drop-zone')?.querySelector('#dz-phone-disconnect-btn')?.remove();

  let badge = document.getElementById('dz-phone-live-badge');
  let disconnectBtn = document.getElementById('dz-phone-disconnect-btn');
  if (!badge || !disconnectBtn) {
    badge?.remove();
    disconnectBtn?.remove();

    const controlsHtml = `
      <div class="dz-phone-live-badge" id="dz-phone-live-badge" role="status" aria-live="polite">
        <span class="dz-phone-status-dot"></span>
        <span class="dz-phone-live-label">Connected with Phone</span>
      </div>
      <button type="button" class="dz-phone-disconnect-btn dz-phone-live-disconnect" id="dz-phone-disconnect-btn" title="Disconnect phone" aria-label="Disconnect phone">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <line x1="18" y1="6" x2="6" y2="18"></line>
          <line x1="6" y1="6" x2="18" y2="18"></line>
        </svg>
        <span>Disconnect</span>
      </button>
    `;
    if (heroHint && heroHint.parentElement === host) {
      heroHint.insertAdjacentHTML('beforebegin', controlsHtml);
    } else {
      host.insertAdjacentHTML('beforeend', controlsHtml);
    }
    badge = document.getElementById('dz-phone-live-badge');
    disconnectBtn = document.getElementById('dz-phone-disconnect-btn');
    badge?.addEventListener('click', (e) => e.stopPropagation());
    disconnectBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeMobileTransferModal();
    });
  }
  if (heroHint && heroHint.parentElement === host) {
    host.appendChild(heroHint);
  }

  const tool = getActiveTool();
  badge.hidden = tool?.id === 'long-screen-shot';
  if (tool?.color) _applyToolAccent(tool.color);

  badge.classList.remove('is-uploading', 'is-waiting');
  const label = badge.querySelector('.dz-phone-live-label');
  if (mode === 'uploading' || mode === 'receiving') {
    badge.classList.add('is-uploading');
    if (label) label.textContent = 'Receiving Files from Phone';
  } else if (mode === 'waiting') {
    badge.classList.add('is-waiting');
    if (label) label.textContent = 'Waiting for Phone';
  } else {
    if (label) label.textContent = 'Connected with Phone';
  }
}

/**
 * Removes the in-dropzone panel and reverts dropzone to normal state.
 */
export function closeMobileTransferModal({ silent = false, notice, detail } = {}) {
  const zone = document.getElementById('drop-zone');
  const wasConnected = _connectedNotified;
  const hadSession = Boolean(_activeSessionId);
  const toolLabel = _activeToolLabel;
  const suppress = _suppressDisconnectNotice;

  if (zone) {
    zone.querySelector('.dz-phone-panel')?.remove();
    zone.classList.remove('dz-has-phone-transfer');
    zone.classList.remove('dz-phone-paired');
  }
  document.getElementById('dz-phone-live-badge')?.remove();
  document.getElementById('dz-phone-disconnect-btn')?.remove();
  const header = document.querySelector('.hero-card-header');
  const host = header?.querySelector('.hero-header-right');
  if (host) {
    const heroHint = host.querySelector('.hero-hint');
    if (heroHint) header.appendChild(heroHint);
    if (!host.children.length) host.remove();
  }
  _clearToolAccent();

  if (_pollTimer) {
    clearInterval(_pollTimer);
    _pollTimer = null;
  }
  _stopNetworkQrRotation();

  if (!silent && !suppress) {
    if (notice) {
      pushNotification({
        type: 'warning',
        message: notice,
        detail: detail || '',
      });
    } else if (wasConnected && hadSession) {
      pushNotification({
        type: 'warning',
        message: `Phone Disconnected with ${toolLabel || 'Tool'}`,
        detail: 'Transfer session ended',
      });
    }
  }

  if (hadSession) {
    const backendUrl = window.TOOLCEO_BACKEND_URL || 'http://127.0.0.1:8765';
    fetch(`${backendUrl}/api/mobile/session/${_activeSessionId}`, { method: 'DELETE' }).catch(() => {});
  }

  _activeSessionId = null;
  _activeMobileUrl = null;
  _networkQrUrls = [];
  _networkQrIndex = 0;
  _connectedNotified = false;
  _activeToolLabel = null;
  _pairedToolId = null;
  _suppressDisconnectNotice = false;
  _ingestingFiles = false;
  _ingestedFileKeys.clear();

  // Unbind the phone mirror so stale sessions can't receive job links
  unbindMirrorSession();
}

function _handleDesktopOffline() {
  if (!_activeSessionId) return;
  closeMobileTransferModal({
    notice: `Phone Disconnected — ${_activeToolLabel || getActiveTool()?.label || 'Current Tool'}`,
    detail: 'You are offline. The transfer session has ended. Reconnect to continue.',
  });
}

function _handleAppClosing() {
  const sessionId = _activeSessionId;
  if (!sessionId) {
    window.toolceo?.acknowledgeAppClose?.();
    return;
  }

  const backendUrl = window.TOOLCEO_BACKEND_URL || 'http://127.0.0.1:8765';
  fetch(`${backendUrl}/api/mobile/session/${sessionId}`, {
    method: 'DELETE',
    keepalive: true,
  }).catch(() => {}).finally(() => {
    window.toolceo?.acknowledgeAppClose?.();
  });
}

if (typeof window !== 'undefined') {
  window.addEventListener('offline', _handleDesktopOffline);
  window.toolceo?.onAppClosing?.(_handleAppClosing);
}

function _endSessionFromPhone() {
  if (!_activeSessionId) return;
  if (_pollTimer) {
    clearInterval(_pollTimer);
    _pollTimer = null;
  }
  const tool = getActiveTool();
  pushNotification({
    type: 'warning',
    message: 'Phone Disconnected',
    detail: tool ? `${tool.label || 'Tool'} transfer session ended` : 'Transfer session ended',
  });
  _suppressDisconnectNotice = true;
  closeMobileTransferModal();
}

/**
 * Polls backend session status until completion or cancellation.
 */
function _startPolling(backendUrl, sessionId) {
  if (_pollTimer) clearInterval(_pollTimer);

  _pollTimer = setInterval(async () => {
    if (!_activeSessionId || _activeSessionId !== sessionId) {
      clearInterval(_pollTimer);
      return;
    }

    try {
      const res = await fetch(`${backendUrl}/api/mobile/session/${sessionId}/status`);
      if (!res.ok) return;

      const data = await res.json();
      if (!_activeSessionId || _activeSessionId !== sessionId) return;

      // The phone can close or download the mirrored result. Notify the
      // desktop result panel so both views disappear together.
      if (data.pending_job_clear && data.job_clear_source !== 'desktop') {
        fetch(`${backendUrl}/api/mobile/session/${sessionId}/job_dismiss_ack`, { method: 'POST' }).catch(() => {});
        document.dispatchEvent(new CustomEvent('mobile-job-dismissed', {
          detail: { sessionId },
        }));
      }

      // Handle pending clear from mobile
      if (data.pending_clear) {
        fetch(`${backendUrl}/api/mobile/session/${sessionId}/clear_ack`, { method: 'POST' }).catch(() => {});
        const clearBtn = document.querySelector(
          '#jpg-queue-clear, #png-queue-clear, #webp-queue-clear, #svg-queue-clear, ' +
          '#imgpdf-queue-clear, #dz-imgpdf-toolbar-clear, .jpg-queue-clear-btn, .dz-queue-clear-btn'
        );
        if (clearBtn) {
          // Phone-initiated clear: do not bounce it back to the phone.
          setDesktopClearNotifySuppressed(true);
          try {
            clearBtn.click();
          } finally {
            setDesktopClearNotifySuppressed(false);
          }
        } else {
          const zone = document.getElementById('drop-zone');
          if (zone) {
            import('./dropzone.js').then(({ resetZoneContent, _updateDropZoneForTool }) => {
              resetZoneContent(zone);
              const t = getActiveTool();
              if (t && _updateDropZoneForTool) _updateDropZoneForTool(t);
            }).catch(() => {});
          }
        }
      }

      // Handle pending reorder from mobile — re-ingest files in new order
      if (data.pending_reorder && Array.isArray(data.pending_reorder)) {
        fetch(`${backendUrl}/api/mobile/session/${sessionId}/reorder_ack`, { method: 'POST' }).catch(() => {});
        if (!_ingestingFiles) {
          _ingestingFiles = true;
          try {
            // Re-fetch all files in the new order from the backend
            const statusRes = await fetch(`${backendUrl}/api/mobile/session/${sessionId}/status`);
            if (statusRes.ok) {
              const freshData = await statusRes.json();
              const allFiles = freshData.all_files || [];
              if (allFiles.length > 0) {
                // Re-ingest all files in their new order (desktop tool will replace its queue)
                await _processTransferredFiles(backendUrl, sessionId, allFiles, true);
              }
            }
          } catch (_) {}
          finally { _ingestingFiles = false; }
        }
      }

      // Handle pending remove from mobile — remove one specific file from desktop queue
      if (data.pending_remove) {
        const removedFilename = data.pending_remove;
        fetch(`${backendUrl}/api/mobile/session/${sessionId}/remove_ack`, { method: 'POST' }).catch(() => {});
        _removeFileFromDesktopQueue(removedFilename);
      }

      // Handle pending execution from mobile
      if (data.pending_execution && !_executingFromPhone) {
        _executingFromPhone = true;
        const exec = data.pending_execution;
        try {
          if (exec.output_filename) {
            const fnInp = document.querySelector(
              '#jpg-queue-filename, #png-queue-filename, #webp-queue-filename, ' +
              '#svg-queue-filename, #imgpdf-queue-filename, [id$="-queue-filename"], ' +
              'input.jpg-queue-filename, input[placeholder*="filename"]'
            );
            if (fnInp) {
              fnInp.value = exec.output_filename;
              fnInp.dispatchEvent(new Event('input', { bubbles: true }));
            }
          }

          if (exec.mode) {
            const modeBtn = document.querySelector(
              `.jpg-pdf-mode-btn[data-mode="${exec.mode}"], [data-mode="${exec.mode}"]`
            );
            if (modeBtn && !modeBtn.classList.contains('jpg-pdf-mode-btn--active')) {
              modeBtn.click();
            }
          }

          const convertBtn = document.querySelector(
            '#jpg-queue-convert, #png-queue-convert, #webp-queue-convert, #svg-queue-convert, ' +
            '#imgpdf-convert-btn, #imgcmp-convert-btn, [id$="-queue-convert"], [id$="-convert-btn"], ' +
            '[id$="-action-btn"], .jpg-queue-convert-btn, .imgpdf-convert-btn, .imgcmp-convert-btn, ' +
            '#dz-compress-btn, #dz-split-btn, #dz-encrypt-btn, #dz-merge-btn, #archive-convert-btn, ' +
            '#archive-create-btn, .dz-action-btn'
          );
          if (convertBtn) {
            convertBtn.click();
          }

          await fetch(`${backendUrl}/api/mobile/session/${sessionId}/execute_ack`, { method: 'POST' });
        } catch (eErr) {
          console.warn('[mobile-transfer] Remote execution failed:', eErr);
        } finally {
          setTimeout(() => { _executingFromPhone = false; }, 2000);
        }
      }

      if (data.status === 'completed' && data.files && data.files.length > 0) {
        if (_ingestingFiles) return;
        const uningested = (data.files || []).filter(
          (f) => !_ingestedFileKeys.has(`${sessionId}_${f.name}_${f.size}`)
        );
        if (uningested.length === 0) {
          return;
        }
        _ingestingFiles = true;
        _ensureConnectedBadge('receiving');
        showPhoneReceiveProgress(100, _mobileFormatLabel(getActiveTool()));
        try {
          await _processTransferredFiles(backendUrl, sessionId, data.files);
        } finally {
          _ingestingFiles = false;
        }
      } else if (data.status === 'uploading') {
        _revealDropZoneWhilePaired('uploading');
        showPhoneReceiveProgress(data.transfer_progress || 0, _mobileFormatLabel(getActiveTool()));
      } else if (data.status === 'connected' || data.picking) {
        _stopNetworkQrRotation();
        clearPhoneReceiveProgress();
        _revealDropZoneWhilePaired('connected');
        if (!_connectedNotified) {
          _connectedNotified = true;
          const tool = getActiveTool();
          pushNotification({
            type: 'success',
            message: `Phone Connected Successfully with ${tool ? (tool.label || 'this tool') : 'this tool'}`,
            detail: 'Ready to receive files — select them on your phone',
          });
        }
      } else if (data.status === 'cancelled') {
        _phoneDisconnectCandidateAt = 0;
        if (data.disconnect_reason === 'offline') {
          closeMobileTransferModal({
            notice: `Phone Disconnected — ${_activeToolLabel || getActiveTool()?.label || 'Current Tool'}`,
            detail: 'The phone is offline. The transfer session has ended.',
          });
          return;
        }
        _endSessionFromPhone();
      } else if (data.status === 'phone_disconnected') {
        // A multi-file upload can briefly report a stale phone disconnect
        // while the desktop is fetching files. Never tear down an active
        // ingestion, and give a file-bearing session time to recover.
        const hasTransferWork = Boolean(
          _ingestingFiles || data.picking || data.status === 'uploading' ||
          Number(data.files_count || 0) > 0 || (data.all_files && data.all_files.length > 0)
        );
        if (hasTransferWork) {
          _phoneDisconnectCandidateAt = 0;
          _revealDropZoneWhilePaired('uploading');
          return;
        }
        if (!_phoneDisconnectCandidateAt) _phoneDisconnectCandidateAt = Date.now();
        if (Date.now() - _phoneDisconnectCandidateAt < 10000) return;
        _phoneDisconnectCandidateAt = 0;
        _endSessionFromPhone();
      } else if (data.status === 'connected') {
        _phoneDisconnectCandidateAt = 0;
      }
    } catch (err) {
      console.warn('[mobile-transfer] Poll failed:', err.message);
    }
  }, 1000);
}

/**
 * Fetches the uploaded files from backend and passes them into dropzone file handler.
 * If `replace` is true, clears existing desktop queue first before ingesting.
 */
async function _processTransferredFiles(backendUrl, sessionId, fileList, replace = false) {
  try {
    const fileObjects = [];

    for (let i = 0; i < fileList.length; i++) {
      const fInfo = fileList[i];
      const fileUrl = `${backendUrl}${fInfo.url}`;
      
      const fileRes = await fetch(fileUrl);
      const blob = await fileRes.blob();

      // The upload can finish before the desktop has copied every file out
      // of the session. Keep the shared receiving indicator honest during
      // this final ingestion phase as well.
      showPhoneReceiveProgress(
        Math.round(((i + 1) / fileList.length) * 100),
        _mobileFormatLabel(getActiveTool()),
      );
      
      const fileObj = new File([blob], fInfo.name, { type: fInfo.type || blob.type });
      
      // If running inside Electron, also preserve the native disk path
      if (fInfo.path) {
        Object.defineProperty(fileObj, 'path', {
          value: fInfo.path,
          writable: false,
          configurable: true,
        });
      }

      fileObjects.push(fileObj);
    }

    // If replace mode (reorder), clear existing desktop queue first
    if (replace) {
      const clearBtn = document.querySelector(
        '#jpg-queue-clear, #png-queue-clear, #webp-queue-clear, #svg-queue-clear, ' +
        '#imgpdf-queue-clear, #dz-imgpdf-toolbar-clear, .jpg-queue-clear-btn, .dz-queue-clear-btn, ' +
        '#dz-merge-toolbar-clear'
      );
      if (clearBtn) {
        // Reorder reload is driven by the phone — the phone must keep its
        // files, so suppress the desktop->phone clear mirror here.
        setDesktopClearNotifySuppressed(true);
        try {
          clearBtn.click();
        } finally {
          setDesktopClearNotifySuppressed(false);
        }
        // Small delay for the clear to take effect before re-loading
        await new Promise((r) => setTimeout(r, 80));
      }
      pushNotification({
        type: 'info',
        message: 'File Order Updated',
        detail: `Files reloaded in new order (${fileObjects.length} file${fileObjects.length !== 1 ? 's' : ''}).`,
      });
    } else {
      pushNotification({
        type: 'success',
        message: 'Files Received',
        detail: `${fileObjects.length} file${fileObjects.length === 1 ? '' : 's'} received and ready in your workspace.`,
      });
    }

    // Mark all received files as ingested to guard against race conditions
    fileList.forEach((f) => _ingestedFileKeys.add(`${sessionId}_${f.name}_${f.size}`));

    // Immediately acknowledge to the backend so status transitions to connected
    if (!replace) {
      try {
        await fetch(`${backendUrl}/api/mobile/session/${sessionId}/ack`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ count: fileList.length }),
        });
      } catch (ackErr) {
        console.warn('[mobile-transfer] Ack failed:', ackErr.message);
      }
    }

    // Clean up the phone receive overlay before handing off to the active tool
    clearPhoneReceiveProgress();

    // Await full loading in the destination tool (PDF page grid, editor, viewer, etc.)
    await handleExternalFiles(fileObjects);

    if (_activeSessionId === sessionId) {
      const zone = document.getElementById('drop-zone');
      zone?.classList.add('dz-phone-paired');
      _revealDropZoneWhilePaired('connected');
    }

    // Ensure Rotate Pages or Extractor viewer aligns perfectly with the ToolCEO header bottom line
    const currentTool = getActiveTool();
    if (currentTool?.id === 'rotate' || document.getElementById('rotate-viewer')?.classList.contains('rotate-viewer--visible')) {
      import('../tools/documents/pdf_tools/rotate/rotate.js').then(({ ensureRotateViewerAligned }) => {
        if (ensureRotateViewerAligned) ensureRotateViewerAligned({ smooth: true });
      }).catch(() => {});
    }
    if (currentTool?.id === 'extractor' || document.getElementById('extractor-viewer')?.classList.contains('extractor-viewer--visible')) {
      import('../tools/documents/pdf_tools/extractor/extractor.js').then(({ ensureExtractorViewerAligned }) => {
        if (ensureExtractorViewerAligned) ensureExtractorViewerAligned({ smooth: true });
      }).catch(() => {});
    }
    if (currentTool?.id === 'editor' || document.getElementById('editor-viewer')?.classList.contains('extractor-viewer--visible')) {
      import('../tools/documents/pdf_tools/editor/editor.js').then(({ ensureEditorViewerAligned }) => {
        if (ensureEditorViewerAligned) ensureEditorViewerAligned({ smooth: true });
      }).catch(() => {});
    }

  } catch (err) {
    console.error('[mobile-transfer] File ingestion failed:', err);
    pushNotification({
      type: 'error',
      message: 'Transfer Ingestion Failed',
      detail: err.message,
    });
  }
}

function _requestedNameFromTarget(el) {
  if (!el) return null;
  return (
    el.querySelector('.fmt-label')?.textContent?.trim()
    || el.querySelector('.header-search-item-title')?.textContent?.trim()
    || el.querySelector('.tool-name')?.textContent?.trim()
    || el.querySelector('.bg-job-name')?.textContent?.trim()
    || el.dataset.nav
    || el.dataset.label
    || null
  );
}

/**
 * Finds and clicks the remove button on the desktop file card matching
 * the given filename, so a file removed on mobile is also removed on desktop.
 * Works for JPG/PNG/WebP/ImagePDF strips AND the PDF Merger strip.
 */
function _removeFileFromDesktopQueue(filename) {
  const removeInfo = typeof filename === 'string' ? { name: filename } : (filename || {});
  const targetName = removeInfo.name || removeInfo.filename;
  if (!targetName) return;

  // Try to find a card by its displayed name or title attribute across all strip types
  const allCards = document.querySelectorAll(
    '.dz-jpg-card, .dz-merge-card, .dz-png-card, .dz-webp-card, .dz-svg-card, ' +
    '[class*="dz-"][class*="-card"], .dz-pdf-thumb-wrap, [class*="-thumb-wrap"]'
  );

  let matched = false;
  allCards.forEach((card) => {
    const nameEl = card.querySelector(
      '.dz-jpg-card-name, .dz-merge-card-name, .dz-png-card-name, [class*="card-name"], ' +
      '.dz-pdf-thumb-name, [class*="-thumb-name"]'
    );
    const titleAttr = nameEl?.getAttribute('title') || '';
    const displayText = nameEl?.textContent?.trim() || '';

    const matches =
      titleAttr === targetName ||
      displayText === targetName ||
      targetName.startsWith(displayText.replace('…', ''));

    if (matches) {
      const removeBtn = card.querySelector(
        '.dz-jpg-card-remove, .dz-merge-card-remove, [class*="card-remove"], ' +
        '.dz-pdf-thumb-remove, [class*="-thumb-remove"]'
      );
      if (removeBtn) {
        // Phone already removed this file locally — don't mirror it back.
        setDesktopClearNotifySuppressed(true);
        try {
          removeBtn.click();
        } finally {
          setDesktopClearNotifySuppressed(false);
        }
        matched = true;
      }
    }
  });

  // Never fall back to clearing the whole queue. A transiently unavailable
  // card must leave every other transferred file untouched.
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    if (!_isPhoneLive()) return;
    if (e.target.closest('.card-fav-btn, .dz-phone-live-disconnect, [data-bg-close], [data-bg-save]')) return;

    // Only intercept clicks that actually load a tool: real format cards,
    // header search results and background-job cards. Sidebar nav items,
    // dashboard category cards (.tool-card), family entry cards
    // (.fmt-card--*-entry) and view-all links just navigate, so let them through.
    const card = e.target.closest('.fmt-card, .header-search-item, .bg-job-card');
    if (!card) return;
    if ([...card.classList].some((c) => c.endsWith('-entry'))) return;

    const nextId = card.dataset.id || card.dataset.toolId || null;
    const currentId = getActiveTool()?.id || _pairedToolId;
    if (nextId && currentId && String(nextId) === String(currentId)) return;
    if (card.classList.contains('fmt-card') && card.classList.contains('selected')) return;

    e.preventDefault();
    e.stopImmediatePropagation();
    _notifyDisconnectBeforeLoad(_requestedNameFromTarget(card));
  }, true);
}
