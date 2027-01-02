/**
 * confirmModal.js
 *
 * Shared ToolCEO confirmation dialog matching the notification modal template,
 * parameterized by each tool's accentColor (--confirm-accent).
 */

function _esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const DEFAULT_ICON = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none">
  <path d="M8 2L14.5 13H1.5L8 2Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
  <line x1="8" y1="6.5" x2="8" y2="9.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
  <circle cx="8" cy="11.5" r="0.7" fill="currentColor"/>
</svg>`;

export function showConfirmModal({
  title = 'Confirm',
  message = '',
  detail = '',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  accentColor = '#00E5C0',
  icon = DEFAULT_ICON,
} = {}) {
  return new Promise((resolve) => {
    const existing = document.getElementById('tc-confirm-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'tc-confirm-overlay';
    overlay.className = 'tc-confirm-overlay';
    overlay.style.setProperty('--confirm-accent', accentColor);
    overlay.innerHTML = `
      <div class="tc-confirm-modal" role="dialog" aria-modal="true" aria-label="${_esc(title)}">
        <div class="tc-confirm-header">
          <span class="tc-confirm-title">
            ${icon}
            ${_esc(title)}
          </span>
          <button type="button" class="tc-confirm-close" title="Close">&times;</button>
        </div>
        <div class="tc-confirm-body">
          <p class="tc-confirm-msg">${_esc(message)}</p>
          ${detail ? `<p class="tc-confirm-detail">${_esc(detail)}</p>` : ''}
        </div>
        <div class="tc-confirm-footer">
          <button type="button" class="tc-confirm-btn tc-confirm-btn--cancel">${_esc(cancelLabel)}</button>
          <button type="button" class="tc-confirm-btn tc-confirm-btn--ok">${_esc(confirmLabel)}</button>
        </div>
      </div>
    `;

    const close = (result) => {
      document.removeEventListener('keydown', onKeyDown, true);
      overlay.remove();
      resolve(result);
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close(false);
      } else if (e.key === 'Enter') {
        e.stopPropagation();
        close(true);
      }
    };

    overlay.querySelector('.tc-confirm-close').addEventListener('click', () => close(false));
    overlay.querySelector('.tc-confirm-btn--cancel').addEventListener('click', () => close(false));
    overlay.querySelector('.tc-confirm-btn--ok').addEventListener('click', () => close(true));
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close(false);
    });

    document.addEventListener('keydown', onKeyDown, true);
    document.body.appendChild(overlay);
    overlay.querySelector('.tc-confirm-btn--ok').focus();
  });
}
