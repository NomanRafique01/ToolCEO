/**
 * exitConfirmDesktop.js
 *
 * Renders the top-of-screen exit-confirmation card when ToolCEO is minimized
 * and the user tries to close it from the taskbar.
 */

function _esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _readInitialFromQuery() {
  const params = new URLSearchParams(window.location.search);
  return {
    accentColor: params.get('accentColor') || '#00C4A7',
    badge:       params.get('badge')       || 'Confirm',
    title:       params.get('title')       || 'Quit ToolCEO?',
    status:      params.get('status')      || 'Are you sure you want to close the application?',
    quitLabel:   params.get('quitLabel')   || 'Quit Anyway',
    canSave:     params.get('canSave')     === '1',
  };
}

function _sendDecision(decision) {
  window.toolceo?.sendDesktopExitDecision?.(decision).catch?.(() => {});
}

function _render(data) {
  const shell = document.getElementById('ecf-desktop-shell');
  if (!shell) return;

  const saveBtnHtml = data.canSave
    ? `<button type="button" class="exit-confirm-save" id="exit-confirm-save">Save Output</button>`
    : '';

  shell.innerHTML = `
    <div class="exit-confirm-card" role="dialog" aria-modal="true" aria-labelledby="exit-confirm-title" style="--ecf-accent: ${_esc(data.accentColor)}">
      <div class="exit-confirm-header">
        <div class="exit-confirm-badge">
          <span class="exit-confirm-badge-dot" aria-hidden="true"></span>
          <span>${_esc(data.badge)}</span>
        </div>
        <h2 class="exit-confirm-title" id="exit-confirm-title">${_esc(data.title)}</h2>
        <p class="exit-confirm-status">${_esc(data.status)}</p>
      </div>
      <div class="exit-confirm-actions">
        <button type="button" class="exit-confirm-cancel" id="exit-confirm-cancel">Cancel</button>
        ${saveBtnHtml}
        <button type="button" class="exit-confirm-quit" id="exit-confirm-quit">${_esc(data.quitLabel)}</button>
      </div>
    </div>`;

  const cancelBtn = shell.querySelector('#exit-confirm-cancel');
  const saveBtn   = shell.querySelector('#exit-confirm-save');
  const quitBtn   = shell.querySelector('#exit-confirm-quit');

  cancelBtn?.addEventListener('click', () => _sendDecision('cancel'));
  saveBtn?.addEventListener('click',   () => _sendDecision('save'));
  quitBtn?.addEventListener('click',   () => _sendDecision('quit'));

  cancelBtn?.focus();
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    e.preventDefault();
    _sendDecision('cancel');
    return;
  }
  if (e.key !== 'Tab') return;
  const focusables = document.querySelectorAll('button, input, [tabindex]');
  if (!focusables.length) return;
  const first = focusables[0];
  const last  = focusables[focusables.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
});

_render(_readInitialFromQuery());

if (window.toolceo?.onDesktopExitUpdate) {
  window.toolceo.onDesktopExitUpdate((payload) => {
    if (payload) _render(payload);
  });
}
