/**
 * customTools.js
 * Renders the Custom Tools category into the explore-section container.
 * Called by navigation.js when the user clicks "Custom Tools".
 */

import { setBreadcrumb } from './navigation.js';
import { setActiveTool } from './toolstate.js';
import { isFavourite }   from './favourites.js';

let _navigateToModule = null;
let _lastActivateNav  = null;
export function setNavigateToModule(fn) { _navigateToModule = fn; }

// ── Tool definitions ──────────────────────────────────────────────────────────
// Add new custom tools here. Each entry matches the shape expected by
// dropzone.js / toolstate.js so the full drop-zone morph UX works.

export const SLICE_CUTTER_TOOL = {
  id:       'slice-cutter',
  label:    'Slice Cutter',
  family:   'custom',
  color:    '#C49A6C',
  bg:       'rgba(196,154,108,0.14)',
  mainText: 'Drop an image to start slicing',
  subText:  'or click to browse',
  tag:      'Custom',
  icon: `<svg width="26" height="26" viewBox="0 0 22 22" fill="none">
    <line x1="4" y1="4" x2="18" y2="18" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M4 4 L7 10 L4 16" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
    <line x1="8" y1="11" x2="18" y2="11" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-dasharray="2 2"/>
  </svg>`,
  desc:     'Precision slice & cut utility',
  ext:      null,
};

const CUSTOM_TOOLS = [SLICE_CUTTER_TOOL];

export function getAllCustomTools() {
  return CUSTOM_TOOLS;
}

export function renderCustomTools(container, activateNav) {
  if (typeof activateNav === 'function') _lastActivateNav = activateNav;
  const navFn = activateNav || _lastActivateNav || (() => {});
  setBreadcrumb(['Dashboard', 'Custom Tools']);
  const fav = isFavourite('slice-cutter');
  const starCls = fav ? ' is-favourite' : '';
  const starCh = fav ? '★' : '☆';
  const starTitle = fav ? 'Remove from Favourites' : 'Add to Favourites';
  container.innerHTML = `
    <div class="explore-header">
      <button class="fmt-back-btn" title="Back to all tools">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M10 3L5 8l5 5" stroke="currentColor" stroke-width="1.6"
            stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
      <div class="fmt-category-icon" style="background:rgba(196,154,108,0.15);color:#C49A6C">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <line x1="2" y1="4" x2="14" y2="4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
          <circle cx="5" cy="4" r="1.5" fill="#0d1b18" stroke="currentColor" stroke-width="1.2"/>
          <line x1="2" y1="8" x2="14" y2="8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
          <circle cx="11" cy="8" r="1.5" fill="#0d1b18" stroke="currentColor" stroke-width="1.2"/>
          <line x1="2" y1="12" x2="14" y2="12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
          <circle cx="7" cy="12" r="1.5" fill="#0d1b18" stroke="currentColor" stroke-width="1.2"/>
        </svg>
      </div>
      <span class="explore-title">Custom Tools</span>
    </div>

    <div class="fmt-grid">
      <div class="fmt-card"
           data-id="slice-cutter"
           data-family="custom"
           style="--fmt-color:#C49A6C;--fmt-bg:rgba(196,154,108,0.14)"
           tabindex="0"
           role="button"
           aria-label="Slice Cutter — Precision slice &amp; cut utility">
        <div class="fmt-card-top">
          <div class="fmt-icon-box">
            <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
              <line x1="4" y1="4" x2="18" y2="18" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
              <path d="M4 4 L7 10 L4 16" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
              <line x1="8" y1="11" x2="18" y2="11" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-dasharray="2 2"/>
            </svg>
          </div>
          <span class="fmt-arrow">›</span>
        </div>
        <div class="fmt-label">Slice Cutter</div>
        <div class="fmt-desc">Precision slice &amp; cut utility</div>
        <div class="fmt-tag" style="color:#C49A6C;font-family:var(--font-mono);font-size:var(--fs-subtitle);margin-top:6px;">Custom</div>
        <button class="card-fav-btn${starCls}" type="button" title="${starTitle}" aria-label="${starTitle}" data-fav-id="slice-cutter">${starCh}</button>
      </div>
    </div>
  `;

  // Back button → restore the Explore Tools grid
  container.querySelector('.fmt-back-btn').addEventListener('click', () => {
    navFn('Dashboard');
  });

  // Card click → activate tool (which morphs the drop-zone via toolstate)
  const card = container.querySelector('.fmt-card[data-id="slice-cutter"]');
  if (card) {
    const activate = () => {
      container.querySelectorAll('.fmt-card').forEach((c) => c.classList.remove('selected'));
      card.classList.add('selected');
      setActiveTool(SLICE_CUTTER_TOOL);

      // Scroll main-content to top so the user sees the drop-zone immediately
      const mainContent = document.getElementById('main-content');
      if (mainContent) mainContent.scrollTo({ top: 0, behavior: 'smooth' });
    };
    card.addEventListener('click', (e) => {
      if (e.target.closest('.card-fav-btn')) return;
      activate();
    });
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); }
    });
  }
}

export function restoreCustomToolsCard(selectedToolId = 'slice-cutter') {
  const container = document.getElementById('explore-section');
  if (!container) return;
  renderCustomTools(container, _lastActivateNav);
  if (selectedToolId) {
    const card = container.querySelector(`.fmt-card[data-id="${selectedToolId}"]`);
    if (card) card.classList.add('selected');
  }
}

export function initCustomTools() {}
