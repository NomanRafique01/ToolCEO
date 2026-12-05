/**
 * notifyBanner.js
 * Controller for the frameless ToolCEO Desktop Notification Banner.
 */

const TYPE_ICONS = {
  success: `<svg viewBox="0 0 16 16" fill="none"><path d="M3.5 8.5L6.5 11.5L12.5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  warning: `<svg viewBox="0 0 16 16" fill="none"><path d="M8 3.2V8.6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="8" cy="11.8" r="1.1" fill="currentColor"/></svg>`,
  error: `<svg viewBox="0 0 16 16" fill="none"><line x1="4.5" y1="4.5" x2="11.5" y2="11.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><line x1="11.5" y1="4.5" x2="4.5" y2="11.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
  info: `<svg viewBox="0 0 16 16" fill="none"><path d="M8 7.2V11.8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="8" cy="4.4" r="1.1" fill="currentColor"/></svg>`,
};

const shellEl = document.getElementById('dnb-shell');
const cardEl = document.getElementById('dnb-card');
const titleEl = document.getElementById('dnb-title');
const bodyEl = document.getElementById('dnb-body');
const badgeEl = document.getElementById('dnb-status-badge');
const closeBtn = document.getElementById('dnb-close');
const progressBarEl = document.getElementById('dnb-progress-bar');

let dismissTimer = null;
let remainingMs = 5000;
let timerStartedAt = 0;
let isPaused = false;

function inferType(title = '', body = '', explicitType = '') {
  if (explicitType && TYPE_ICONS[explicitType]) return explicitType;
  const text = `${title} ${body}`.toLowerCase();
  if (/installed|unlocked|ready to use|completed|saved|restored|downloaded/.test(text)) {
    return 'success';
  }
  if (/fail|error|lost|no internet|not ready|could not/.test(text)) {
    return 'error';
  }
  if (/required|paused|warning|please install/.test(text)) {
    return 'warning';
  }
  return 'info';
}

function closeBanner() {
  clearTimeout(dismissTimer);
  dismissTimer = null;
  shellEl.classList.add('is-closing');
  setTimeout(() => {
    window.toolceo?.closeNotifyBanner?.();
  }, 190);
}

function startTimer(durationMs) {
  clearTimeout(dismissTimer);
  remainingMs = Math.max(2000, Number(durationMs) || 5000);
  timerStartedAt = Date.now();
  isPaused = false;

  progressBarEl.style.transition = 'none';
  progressBarEl.style.transform = 'scaleX(1)';
  void progressBarEl.offsetWidth;
  progressBarEl.style.transition = `transform ${remainingMs}ms linear`;
  progressBarEl.style.transform = 'scaleX(0)';

  dismissTimer = setTimeout(closeBanner, remainingMs);
}

function pauseTimer() {
  if (isPaused || !dismissTimer) return;
  isPaused = true;
  clearTimeout(dismissTimer);
  dismissTimer = null;

  const elapsed = Date.now() - timerStartedAt;
  const total = Math.max(remainingMs, 1);
  const fraction = Math.max(0, Math.min(1, 1 - elapsed / total));
  remainingMs = Math.max(400, remainingMs - elapsed);

  progressBarEl.style.transition = 'none';
  progressBarEl.style.transform = `scaleX(${fraction})`;
}

function resumeTimer() {
  if (!isPaused) return;
  isPaused = false;
  timerStartedAt = Date.now();

  void progressBarEl.offsetWidth;
  progressBarEl.style.transition = `transform ${remainingMs}ms linear`;
  progressBarEl.style.transform = 'scaleX(0)';

  dismissTimer = setTimeout(closeBanner, remainingMs);
}

function renderNotice({ title, body, type, duration }) {
  const resolvedType = inferType(title, body, type);
  cardEl.dataset.type = resolvedType;
  titleEl.textContent = title || 'ToolCEO';
  bodyEl.textContent = body || '';
  badgeEl.innerHTML = TYPE_ICONS[resolvedType] || TYPE_ICONS.info;

  shellEl.classList.remove('is-closing');
  startTimer(duration);
}

closeBtn.addEventListener('click', closeBanner);
cardEl.addEventListener('pointerenter', pauseTimer);
cardEl.addEventListener('pointerleave', resumeTimer);

window.toolceo?.onNotifyBannerUpdate?.((payload) => {
  if (payload) renderNotice(payload);
});

const params = new URLSearchParams(window.location.search);
renderNotice({
  title: params.get('title') || 'ToolCEO',
  body: params.get('body') || '',
  type: params.get('type') || '',
  duration: params.get('duration') ? Number(params.get('duration')) : 5000,
});
