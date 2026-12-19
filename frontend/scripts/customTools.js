/**
 * customTools.js
 * Registry and renderer for the Custom Tools category.
 */

import { setBreadcrumb } from './navigation.js';
import { setActiveTool } from './toolstate.js';
import { isFavourite } from './favourites.js';
import { smoothScrollTo } from './smoothScroll.js';
import { getLockedModuleId } from './modulelock.js';

let _navigateToModule = null;
let _lastActivateNav = null;
export function setNavigateToModule(fn) { _navigateToModule = fn; }

const CUSTOM_COLOR = '#9CA3AF';
const CUSTOM_BG = 'rgba(156,163,175,0.14)';

export const SLICE_CUTTER_TOOL = {
  id: 'slice-cutter',
  label: 'Slice Cutter',
  family: 'custom',
  color: '#C49A6C',
  bg: 'rgba(196,154,108,0.14)',
  mainText: 'Drop an image to start slicing',
  subText: 'or click to browse',
  tag: 'Custom',
  icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
    <rect x="2" y="2" width="12" height="12" rx="1.4" stroke="currentColor" stroke-width="1.3"/>
    <line x1="6.5" y1="2" x2="6.5" y2="14" stroke="currentColor" stroke-width="1.1" stroke-dasharray="2 1.5"/>
    <line x1="2" y1="8" x2="14" y2="8" stroke="currentColor" stroke-width="1.1" stroke-dasharray="2 1.5"/>
  </svg>`,
  desc: 'Precision slice & cut utility',
  ext: null,
};

export const LONG_SCREEN_SHOT_TOOL = {
  id: 'long-screen-shot',
  label: 'Long Screen Shot',
  family: 'custom',
  color: CUSTOM_COLOR,
  bg: CUSTOM_BG,
  mainText: 'Start Long Screen Shot',
  subText: 'Capture the screen, then scroll to continue',
  tag: 'Custom',
  icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
    <rect x="2" y="1.5" width="12" height="9" rx="1.4" stroke="currentColor" stroke-width="1.3"/>
    <path d="M5 14.5h6M8 10.5v4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
    <path d="M8 3.5v4M6.5 6l1.5 1.5L9.5 6" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,
  desc: 'Capture a full scrolling screen',
  ext: null,
  captureMode: 'desktop',
};

export const DOWNLOADER_TOOL = {
  id: 'downloader',
  label: 'Downloader',
  family: 'custom',
  color: '#38BDF8',
  bg: 'rgba(56, 189, 248, 0.15)',
  mainText: 'Paste a video or audio link',
  subText: 'YouTube, Instagram, TikTok & 1,000+ sites',
  tag: 'Custom',
  icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
    <path d="M8 2v8M5 7.5 8 10.5l3-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M2.5 11.5v1.5a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-1.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
  </svg>`,
  desc: 'Download videos & audio at full speed from any site',
  ext: null,
};

const CUSTOM_TOOLS = [SLICE_CUTTER_TOOL, LONG_SCREEN_SHOT_TOOL, DOWNLOADER_TOOL];

export function getAllCustomTools() {
  return CUSTOM_TOOLS;
}

function _cardHTML(tool) {
  const fav = isFavourite(tool.id);
  const starTitle = fav ? 'Remove from Favourites' : 'Add to Favourites';
  const lockedMod = getLockedModuleId(tool.id);
  const lockClass = lockedMod ? ' fmt-card--locked' : '';
  const lockAttr = lockedMod ? ` data-locked-module="${lockedMod}"` : '';
  return `
    <div class="fmt-card${lockClass}" data-id="${tool.id}" data-family="${tool.family}"${lockAttr}
         style="--fmt-color:${tool.color};--fmt-bg:${tool.bg}"
         tabindex="0" role="button" aria-label="${tool.label} — ${tool.desc}">
      <div class="fmt-card-top">
        <div class="fmt-icon-box">${tool.icon}</div>
        <span class="fmt-arrow">›</span>
      </div>
      <div class="fmt-label">${tool.label}</div>
      <div class="fmt-desc">${tool.desc}</div>
      <div class="fmt-tag" style="color:${tool.color};font-family:var(--font-mono);font-size:var(--fs-subtitle);margin-top:6px;">Custom</div>
      <button class="card-fav-btn${fav ? ' is-favourite' : ''}" type="button" title="${starTitle}" aria-label="${starTitle}" data-fav-id="${tool.id}">${fav ? '★' : '☆'}</button>
    </div>`;
}

export function renderCustomTools(container, activateNav) {
  if (typeof activateNav === 'function') _lastActivateNav = activateNav;
  const navFn = activateNav || _lastActivateNav || (() => {});
  setBreadcrumb(['Dashboard', 'Custom Tools']);

  container.innerHTML = `
    <div class="explore-header">
      <button class="fmt-back-btn" title="Back to all tools">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M10 3L5 8l5 5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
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
    <div class="fmt-grid">${CUSTOM_TOOLS.map(_cardHTML).join('')}</div>
  `;

  container.querySelector('.fmt-back-btn').addEventListener('click', () => navFn('Dashboard'));

  container.querySelectorAll('.fmt-card[data-id]').forEach((card) => {
    const tool = CUSTOM_TOOLS.find((item) => item.id === card.dataset.id);
    if (!tool) return;

    const activate = () => {
      if (card.classList.contains('fmt-card--locked')) {
        if (typeof _navigateToModule === 'function') {
          _navigateToModule(card.dataset.lockedModule || 'downloader', tool.label);
        }
        return;
      }
      container.querySelectorAll('.fmt-card').forEach((item) => item.classList.remove('selected'));
      card.classList.add('selected');
      setActiveTool(tool);
      const mainContent = document.getElementById('main-content');
      if (mainContent) smoothScrollTo(mainContent, 0, 220);
    };

    card.addEventListener('click', (event) => {
      if (event.target.closest('.card-fav-btn')) return;
      activate();
    });
    card.addEventListener('keydown', (event) => {
      if (event.target.closest('.card-fav-btn')) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        activate();
      }
    });
  });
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
