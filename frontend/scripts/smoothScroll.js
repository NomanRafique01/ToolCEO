/**
 * smoothScroll.js
 * High-performance, interruptible, GPU-friendly scroll helper.
 * Replaces native `scrollTo({ behavior: 'smooth' })` which has a sluggish
 * ease-in-out curve and stutters during concurrent DOM/style updates.
 */

const _activeAnimations = new WeakMap();

/**
 * Smoothly scrolls `container` to `targetTop` using `requestAnimationFrame`
 * with an immediate-start ease-out-quart curve.
 * Automatically cancels any in-flight scroll on the same container and
 * yields immediately if the user manually scrolls (wheel / touch / pointer).
 *
 * @param {HTMLElement|null} container
 * @param {number} targetTop
 * @param {number} [durationMs=220]
 */
export function smoothScrollTo(container, targetTop, durationMs = 220) {
  if (!container) return;

  // Cancel any existing animation on this container
  const prev = _activeAnimations.get(container);
  if (prev) {
    prev.cancel();
  }

  const maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
  const clampedTarget = Math.min(Math.max(0, Number(targetTop) || 0), maxTop);
  const startTop = container.scrollTop;
  const delta = clampedTarget - startTop;

  if (Math.abs(delta) < 1) {
    container.scrollTop = clampedTarget;
    return;
  }

  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  if (reducedMotion || durationMs <= 0) {
    container.scrollTop = clampedTarget;
    return;
  }

  let rafId = 0;
  let cancelled = false;
  const startTime = performance.now();

  const cleanup = () => {
    container.removeEventListener('wheel', onUserInput);
    container.removeEventListener('touchstart', onUserInput);
    container.removeEventListener('pointerdown', onUserInput);
  };

  const cancel = () => {
    if (cancelled) return;
    cancelled = true;
    if (rafId) cancelAnimationFrame(rafId);
    cleanup();
    if (_activeAnimations.get(container)?.cancel === cancel) {
      _activeAnimations.delete(container);
    }
  };

  const onUserInput = () => cancel();

  container.addEventListener('wheel', onUserInput, { passive: true, once: true });
  container.addEventListener('touchstart', onUserInput, { passive: true, once: true });
  container.addEventListener('pointerdown', onUserInput, { passive: true, once: true });

  _activeAnimations.set(container, { cancel });

  const step = (now) => {
    if (cancelled) return;
    const elapsed = now - startTime;
    const t = Math.min(1, elapsed / durationMs);
    // Ease-out quartic: instant initial velocity, silky deceleration
    const eased = 1 - Math.pow(1 - t, 4);
    container.scrollTop = startTop + delta * eased;

    if (t < 1) {
      rafId = requestAnimationFrame(step);
    } else {
      container.scrollTop = clampedTarget;
      cleanup();
      if (_activeAnimations.get(container)?.cancel === cancel) {
        _activeAnimations.delete(container);
      }
    }
  };

  rafId = requestAnimationFrame(step);
}
