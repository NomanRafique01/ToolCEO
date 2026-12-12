/**
 * frontend/tools/shared/ScrollToStartButton.js
 *
 * Reusable floating "scroll to start" button component.
 * Appears when user scrolls away from initial position, hides on scroll completion.
 */

export class ScrollToStartButton {
  constructor(gridContainer, options = {}) {
    this.gridContainer = gridContainer;
    this.accentColor = options.accentColor || '#E8924A';
    this.threshold = options.threshold || 150; // pixels scrolled before showing
    this.debounceMs = options.debounceMs || 150;
    
    this.initialScrollTop = null;
    this.isVisible = false;
    this.scrollTimeout = null;
    this.isScrolling = false;
    this.rafId = null;
    
    this.button = null;
    this.scrollContainer = null;
    this.boundHandleScroll = this._handleScroll.bind(this);
    this.boundHandleClick = this._handleClick.bind(this);
    
    this._init();
  }

  _init() {
    // Find the actual scroll container (main-content or parent with overflow)
    this.scrollContainer = this._findScrollContainer();
    
    // Create the button element
    this.button = document.createElement('button');
    this.button.className = 'scroll-to-start-btn';
    this.button.type = 'button';
    this.button.setAttribute('aria-label', 'Scroll to start');
    this.button.setAttribute('title', 'Back to start');
    this.button.style.setProperty('--scroll-btn-color', this.accentColor);
    
    // Upward chevron icon
    this.button.innerHTML = `
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="m18 15-6-6-6 6"/>
      </svg>`;
    
    // Store initial scroll position
    this.initialScrollTop = this.scrollContainer ? this.scrollContainer.scrollTop : 0;
    
    // Append to grid container for relative positioning within grid
    if (this.gridContainer) {
      // Ensure grid has position relative for absolute child
      const position = window.getComputedStyle(this.gridContainer).position;
      if (position === 'static') {
        this.gridContainer.style.position = 'relative';
      }
      
      // Insert as first child so it floats above grid content
      this.gridContainer.insertBefore(this.button, this.gridContainer.firstChild);
    }
    
    // Attach listeners
    if (this.scrollContainer) {
      this.scrollContainer.addEventListener('scroll', this.boundHandleScroll, { passive: true });
    }
    this.button.addEventListener('click', this.boundHandleClick);
  }

  _findScrollContainer() {
    // Check if grid itself scrolls
    if (this.gridContainer && this._isScrollable(this.gridContainer)) {
      return this.gridContainer;
    }
    
    // Check parent elements
    let parent = this.gridContainer?.parentElement;
    while (parent && parent !== document.body) {
      if (this._isScrollable(parent)) {
        return parent;
      }
      parent = parent.parentElement;
    }
    
    // Fall back to main-content or document element
    return document.getElementById('main-content') || document.documentElement;
  }

  _isScrollable(element) {
    if (!element) return false;
    const style = window.getComputedStyle(element);
    const overflowY = style.overflowY;
    return (overflowY === 'scroll' || overflowY === 'auto') && element.scrollHeight > element.clientHeight;
  }

  _handleScroll() {
    // Hide button while actively scrolling (smooth scroll performance)
    if (!this.isScrolling) {
      this.isScrolling = true;
      this._hideButton();
    }
    
    // Clear existing timeout
    if (this.scrollTimeout) {
      clearTimeout(this.scrollTimeout);
    }
    
    // Debounce: show button after scroll stops
    this.scrollTimeout = setTimeout(() => {
      this.isScrolling = false;
      this._checkScrollPosition();
    }, this.debounceMs);
  }

  _checkScrollPosition() {
    if (!this.scrollContainer) return;
    
    const currentScroll = this.scrollContainer.scrollTop;
    const scrolledAway = Math.abs(currentScroll - this.initialScrollTop) > this.threshold;
    
    if (scrolledAway && !this.isScrolling) {
      this._showButton();
    } else {
      this._hideButton();
    }
  }

  _showButton() {
    if (this.isVisible || !this.button) return;
    this.isVisible = true;
    
    // Use RAF for smooth animation
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(() => {
      this.button.classList.add('is-visible');
    });
  }

  _hideButton() {
    if (!this.isVisible || !this.button) return;
    this.isVisible = false;
    
    // Use RAF for smooth animation
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(() => {
      this.button.classList.remove('is-visible');
    });
  }

  _handleClick() {
    if (!this.scrollContainer) return;
    
    // Smooth scroll back to initial position
    this.scrollContainer.scrollTo({
      top: this.initialScrollTop,
      behavior: 'smooth'
    });
    
    // Hide button immediately on click
    this._hideButton();
    
    // Keep button hidden after scroll animation completes
    setTimeout(() => {
      if (this.scrollContainer && Math.abs(this.scrollContainer.scrollTop - this.initialScrollTop) < 10) {
        this._hideButton();
      }
    }, 600); // Allow time for smooth scroll animation
  }

  /**
   * Update the accent color dynamically
   */
  setAccentColor(color) {
    this.accentColor = color;
    if (this.button) {
      this.button.style.setProperty('--scroll-btn-color', color);
    }
  }

  /**
   * Reset initial scroll position (call when content reloads)
   */
  resetInitialPosition() {
    if (this.scrollContainer) {
      this.initialScrollTop = this.scrollContainer.scrollTop || 0;
      this._hideButton();
    }
  }

  /**
   * Clean up listeners and remove button
   */
  destroy() {
    if (this.scrollTimeout) {
      clearTimeout(this.scrollTimeout);
      this.scrollTimeout = null;
    }
    
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    
    if (this.scrollContainer && this.boundHandleScroll) {
      this.scrollContainer.removeEventListener('scroll', this.boundHandleScroll);
    }
    
    if (this.button) {
      this.button.removeEventListener('click', this.boundHandleClick);
      this.button.remove();
      this.button = null;
    }
    
    this.gridContainer = null;
    this.scrollContainer = null;
    this.isVisible = false;
  }
}
