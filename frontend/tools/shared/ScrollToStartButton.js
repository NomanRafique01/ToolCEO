/**
 * frontend/tools/shared/ScrollToStartButton.js
 *
 * Reusable viewport-fixed "scroll to start" button component.
 * It appears after scrolling pauses beyond the dynamic row threshold and
 * returns the active scroll container to its stored opening position.
 */

import { smoothScrollTo } from '../../scripts/smoothScroll.js';

let activeInstance = null;

export class ScrollToStartButton {
  constructor(gridContainer, options = {}) {
    activeInstance?.destroy();
    activeInstance = this;

    this.gridContainer = gridContainer;
    this.accentColor = options.accentColor || '#E8924A';
    this.preferredScrollContainer = options.scrollContainer || null;
    this.rowsBeforeShowing = options.rowsBeforeShowing ?? 3;
    this.topGap = options.topGap ?? 12;
    this.debounceMs = options.debounceMs || 180;

    this.initialScrollTop = null;
    this.lastScrollTop = null;
    this.lastScrollDirection = null;
    this.isVisible = false;
    this.isEnabled = true;
    this.isDestroyed = false;
    this.isScrolling = false;
    this.scrollTimeout = null;
    this.returnTimeout = null;
    this.rafId = null;
    this.posRafId = null;

    this.button = null;
    this.scrollContainer = null;
    this.boundHandleScroll = this._handleScroll.bind(this);
    this.boundHandleClick = this._handleClick.bind(this);
    this.boundHandleResize = this._handleResize.bind(this);
    this.boundHandleGridResize = this._handleGridResize.bind(this);
    this.gridResizeObserver = null;

    this._init();
  }

  _init() {
    this.scrollContainer = this.preferredScrollContainer || this._findScrollContainer();

    this.button = document.createElement('button');
    this.button.className = 'scroll-to-start-btn';
    this.button.type = 'button';
    this.button.setAttribute('aria-label', 'Scroll to start');
    this.button.setAttribute('title', 'Back to start');
    this.button.style.setProperty('--scroll-btn-color', this.accentColor);
    this.button.innerHTML = `
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="m18 15-6-6-6 6"/>
      </svg>`;

    this.initialScrollTop = this.scrollContainer ? this.scrollContainer.scrollTop : 0;
    this.lastScrollTop = this.initialScrollTop;

    // Portal to the document root so fixed positioning is never scoped to
    // the grid's scroll, overflow, or transform context.
    if (this.gridContainer) {
      (document.body || document.documentElement).appendChild(this.button);
      this._updateViewportPosition();
      if (typeof ResizeObserver === 'function') {
        this.gridResizeObserver = new ResizeObserver(this.boundHandleGridResize);
        this.gridResizeObserver.observe(this.gridContainer);
      }
    }

    if (this.scrollContainer) {
      this.scrollContainer.addEventListener('scroll', this.boundHandleScroll, { passive: true });
    }
    window.addEventListener('resize', this.boundHandleResize, { passive: true });
    this.button.addEventListener('click', this.boundHandleClick);
  }

  _findScrollContainer() {
    if (this.gridContainer && this._isScrollable(this.gridContainer)) {
      return this.gridContainer;
    }

    let parent = this.gridContainer?.parentElement;
    while (parent && parent !== document.body) {
      if (this._isScrollable(parent)) return parent;
      parent = parent.parentElement;
    }

    return document.getElementById('main-content') || document.documentElement;
  }

  _isScrollable(element) {
    if (!element) return false;
    const style = window.getComputedStyle(element);
    return (style.overflowY === 'scroll' || style.overflowY === 'auto')
      && element.scrollHeight > element.clientHeight;
  }

  _updateViewportPosition() {
    if (!this.button || this.posRafId) return;

    this.posRafId = requestAnimationFrame(() => {
      this.posRafId = null;
      if (!this.button || this.isDestroyed) return;

      const topbarEl = document.getElementById('topbar');
      const headerBottom = topbarEl
        ? topbarEl.getBoundingClientRect().bottom
        : (parseFloat(window.getComputedStyle(document.documentElement).getPropertyValue('--header-height')) || 0);
      const gridRect = this.gridContainer?.getBoundingClientRect();
      const gridCenter = gridRect?.width ? gridRect.left + (gridRect.width / 2) : null;

      this.button.style.setProperty('--scroll-btn-top', `${headerBottom + this.topGap}px`);
      if (gridCenter !== null) {
        this.button.style.setProperty('--scroll-btn-left', `${gridCenter}px`);
      }
    });
  }

  _handleResize() {
    this._updateViewportPosition();
    if (!this.isScrolling) this._checkScrollPosition();
  }

  _handleGridResize() {
    this._updateViewportPosition();
    if (!this.isScrolling) this._checkScrollPosition();
  }

  _measureRowHeight() {
    const firstGridItem = this.gridContainer?.firstElementChild;
    if (!firstGridItem) return 0;

    const itemHeight = firstGridItem.getBoundingClientRect().height || firstGridItem.offsetHeight;
    const gridStyle = window.getComputedStyle(this.gridContainer);
    const rowGap = parseFloat(gridStyle.rowGap) || 0;
    return itemHeight + rowGap;
  }

  _getScrollThreshold() {
    const rowHeight = this._measureRowHeight();
    return rowHeight > 0 ? rowHeight * this.rowsBeforeShowing : Infinity;
  }

  _handleScroll() {
    if (!this.isEnabled) return;

    const currentScroll = this.scrollContainer?.scrollTop ?? 0;
    if (this.lastScrollTop !== null && currentScroll !== this.lastScrollTop) {
      this.lastScrollDirection = currentScroll > this.lastScrollTop ? 'down' : 'up';
    }
    this.lastScrollTop = currentScroll;

    // Keep scroll handling passive and cheap: hide once, then only debounce.
    if (!this.isScrolling) {
      this.isScrolling = true;
      this._hideButton();
    }

    if (this.scrollTimeout) clearTimeout(this.scrollTimeout);
    this.scrollTimeout = setTimeout(() => {
      this.scrollTimeout = null;
      this.isScrolling = false;
      this._checkScrollPosition();
    }, this.debounceMs);
  }

  _checkScrollPosition() {
    if (!this.isEnabled || !this.scrollContainer || this.initialScrollTop === null || this.isScrolling) return;

    const currentScroll = this.scrollContainer.scrollTop;
    const pastRowThreshold = currentScroll - this.initialScrollTop >= this._getScrollThreshold();
    if (pastRowThreshold) this._showButton();
    else this._hideButton();
  }

  _showButton() {
    if (!this.isEnabled || this.isVisible || !this.button) return;
    this.isVisible = true;

    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
    this.posRafId = null;
      this.button?.classList.add('is-visible');
    });
  }

  _hideButton() {
    if (!this.isVisible || !this.button) return;
    this.isVisible = false;

    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
    this.posRafId = null;
      this.button?.classList.remove('is-visible');
    });
  }

  _handleClick() {
    if (!this.scrollContainer) return;

    smoothScrollTo(this.scrollContainer, this.initialScrollTop, 220);
    this._hideButton();

    if (this.returnTimeout) clearTimeout(this.returnTimeout);
    this.returnTimeout = setTimeout(() => {
      this.returnTimeout = null;
      this._checkScrollPosition();
    }, this.debounceMs + 260);
  }

  setAccentColor(color) {
    this.accentColor = color;
    this.button?.style.setProperty('--scroll-btn-color', color);
  }

  setEnabled(enabled) {
    this.isEnabled = Boolean(enabled);
    if (!this.isEnabled) {
      if (this.scrollTimeout) clearTimeout(this.scrollTimeout);
      this.scrollTimeout = null;
      this.isScrolling = false;
      this._hideButton();
    }
  }

  resetInitialPosition() {
    this.setInitialPosition(this.scrollContainer?.scrollTop || 0);
  }

  setInitialPosition(scrollTop) {
    if (!this.scrollContainer) return;

    this.initialScrollTop = Math.max(0, Number(scrollTop) || 0);
    this.lastScrollTop = this.scrollContainer.scrollTop || 0;
    this.lastScrollDirection = null;
    this._hideButton();
    this._updateViewportPosition();
  }

  destroy() {
    if (this.isDestroyed) return;

    if (this.scrollTimeout) clearTimeout(this.scrollTimeout);
    if (this.returnTimeout) clearTimeout(this.returnTimeout);
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if (this.posRafId) cancelAnimationFrame(this.posRafId);

    this.scrollContainer?.removeEventListener('scroll', this.boundHandleScroll);
    window.removeEventListener('resize', this.boundHandleResize);
    this.gridResizeObserver?.disconnect();
    this.button?.removeEventListener('click', this.boundHandleClick);
    this.button?.remove();

    this.gridContainer = null;
    this.scrollContainer = null;
    this.button = null;
    this.isEnabled = false;
    this.scrollTimeout = null;
    this.returnTimeout = null;
    this.rafId = null;
    this.posRafId = null;
    this.isVisible = false;
    this.isDestroyed = true;
    if (activeInstance === this) activeInstance = null;
  }
}
