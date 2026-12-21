import { trapFocus } from '../lib/a11y.js';
import { escapeHtml } from '../lib/html.js';
import { logger } from '../lib/logger.js';
import { getIconHTML } from './icons.js';
import { showToast } from './toast.js';
import { syncAppInertState } from './modals.js';

let isRefreshingSW = false;
let updateTriggeredByUser = false;

/**
 * Registers `sw.js`, manages update checks, and binds `controllerchange`.
 *
 * @param {object} state
 * @param {object} modalState
 */
export function registerSW(state, modalState) {
  if (!('serviceWorker' in navigator)) return;

  const wasControlled = Boolean(navigator.serviceWorker.controller);

  const startRegistration = () => {
    navigator.serviceWorker
      .register('sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        logger.debug('SW registered:', reg);

        setInterval(() => {
          reg.update();
        }, 60 * 1000);

        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            reg.update();
          }
        });

        if (reg.waiting && navigator.serviceWorker.controller) {
          showUpdateDialog(reg, state, modalState);
        }

        reg.addEventListener('updatefound', () => {
          const newWorker = reg.installing;
          if (!newWorker) return;
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              showUpdateDialog(reg, state, modalState);
            }
          });
        });
      })
      .catch((err) => logger.warn('SW Error:', err));

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (wasControlled && updateTriggeredByUser && !isRefreshingSW) {
        isRefreshingSW = true;
        sessionStorage.setItem('kstw_just_updated', '1');
        reloadWithCacheBust();
      }
    });
  };

  if (typeof document !== 'undefined' && document.readyState === 'complete') {
    startRegistration();
  } else {
    window.addEventListener('load', startRegistration);
  }
}

/**
 * Reloads the page with a `_v` cache-busting query parameter.
 */
export function reloadWithCacheBust() {
  const url = new URL(window.location.href);
  url.searchParams.set('_v', Date.now().toString());
  window.location.replace(url.toString());
}

/**
 * Displays the Service Worker update prompt dialog (`#update-modal`) with focus trap and Escape support.
 *
 * @param {ServiceWorkerRegistration} registration
 * @param {object} state
 * @param {object} modalState
 */
export function showUpdateDialog(registration, state, modalState) {
  if (document.getElementById('update-modal')) return;

  const t = state.translations[state.lang];
  const modal = document.createElement('div');
  modal.id = 'update-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'update-modal-title');
  modal.className = 'dialog-overlay animate-fade-in';
  modal.innerHTML = `
    <div class="dialog-panel p-4">
      <h2 id="update-modal-title" class="dialog-title">${escapeHtml(t.updateTitle)}</h2>
      <p class="mt-2 text-[15px] leading-snug">${escapeHtml(t.updateDesc)}</p>
      <div class="mt-4 flex flex-wrap gap-2">
        <button type="button" id="update-now-btn" class="btn btn-primary">${escapeHtml(t.updateNowBtn)}</button>
        <button type="button" id="update-later-btn" class="btn btn-secondary">${escapeHtml(t.updateLaterBtn)}</button>
      </div>
    </div>
  `;

  document.body.appendChild(modal);
  syncAppInertState();
  const cleanupTrap = trapFocus(modal);
  modalState.cleanupUpdateModal = () => {
    cleanupTrap();
    modal.remove();
    modalState.cleanupUpdateModal = null;
    syncAppInertState();
  };

  document.getElementById('update-later-btn')?.addEventListener('click', () => {
    if (modalState.cleanupUpdateModal) modalState.cleanupUpdateModal();
  });

  document.getElementById('update-now-btn')?.addEventListener('click', () => {
    updateTriggeredByUser = true;
    const btn = document.getElementById('update-now-btn');
    if (btn) {
      btn.textContent = t.updatingBtn;
      btn.disabled = true;
    }

    if (registration.waiting) {
      registration.waiting.postMessage({ action: 'skipWaiting' });
      setTimeout(() => {
        if (!isRefreshingSW) {
          isRefreshingSW = true;
          sessionStorage.setItem('kstw_just_updated', '1');
          reloadWithCacheBust();
        }
      }, 1500);
    } else {
      sessionStorage.setItem('kstw_just_updated', '1');
      reloadWithCacheBust();
    }
  });
}

/**
 * Checks if the app just reloaded from a Service Worker update and shows a confirmation toast.
 *
 * @param {object} state
 */
export function checkUpdatedToast(state) {
  const url = new URL(window.location.href);
  if (url.searchParams.has('_v')) {
    url.searchParams.delete('_v');
    window.history.replaceState({}, '', url.pathname + url.search + url.hash);
  }

  if (sessionStorage.getItem('kstw_just_updated') === '1') {
    sessionStorage.removeItem('kstw_just_updated');
    const t = state.translations[state.lang];
    showToast(t.updatedToast, 'check_circle', { closeLabel: t.closeBtn });
  }
}

/**
 * Initializes the mobile pull-to-refresh gesture on `#app-container`.
 * Exported as an explicit initializer (no top-level side effects on import).
 *
 * @param {() => Promise<void>} onPullRefresh
 * @param {object} state
 */
export function initPullToRefresh(onPullRefresh, state) {
  if (typeof document === 'undefined') return;
  let startY = 0;
  let pulling = false;
  const threshold = 90;

  const indicator = document.createElement('div');
  indicator.id = 'ptr-indicator';
  indicator.setAttribute('aria-hidden', 'true');
  indicator.className =
    'fixed left-1/2 top-0 z-50 flex items-center gap-2 rounded-b-lg bg-anthracite px-4 py-2 text-[14px] text-white transition-transform duration-150';
  indicator.style.transform = 'translate(-50%, -100%)';
  indicator.innerHTML = `${getIconHTML('refresh', 'text-[16px]')}<span id="ptr-indicator-text"></span>`;
  document.body.appendChild(indicator);

  window.addEventListener(
    'touchstart',
    (e) => {
      if (window.scrollY <= 0 && e.touches.length === 1) {
        startY = e.touches[0].clientY;
        pulling = true;
        const label = document.getElementById('ptr-indicator-text');
        if (label) label.textContent = state.translations[state.lang].updatingBtn;
      }
    },
    { passive: true }
  );

  window.addEventListener(
    'touchmove',
    (e) => {
      if (!pulling) return;
      const diff = e.touches[0].clientY - startY;
      if (diff > 30 && window.scrollY <= 0) {
        const progress = Math.min(diff / threshold, 1);
        indicator.style.transform = `translate(-50%, ${(progress - 1) * 100}%)`;
      }
    },
    { passive: true }
  );

  window.addEventListener(
    'touchend',
    async (e) => {
      if (!pulling) return;
      pulling = false;
      const diff = (e.changedTouches[0]?.clientY || 0) - startY;
      if (diff >= threshold && window.scrollY <= 0) {
        indicator.style.transform = 'translate(-50%, 0)';
        try {
          if ('serviceWorker' in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            if (reg) await reg.update();
          }
          if (typeof onPullRefresh === 'function') {
            await onPullRefresh();
          }
        } finally {
          setTimeout(() => {
            indicator.style.transform = 'translate(-50%, -100%)';
          }, 500);
        }
      } else {
        indicator.style.transform = 'translate(-50%, -100%)';
      }
    },
    { passive: true }
  );
}

export const CHANGELOG_VERSION = 'v77';

/**
 * Displays the "What's New?" Changelog modal (`#changelog-modal`) upon first start of a major release.
 *
 * @param {object} state
 * @param {object} modalState
 */
export function showChangelogModal(state, modalState) {
  if (typeof document === 'undefined') return;
  if (document.getElementById('changelog-modal')) return;

  const t = state.translations[state.lang] || state.translations.de;
  const modal = document.createElement('div');
  modal.id = 'changelog-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'changelog-modal-title');
  modal.className = 'dialog-overlay animate-fade-in';

  const features = [
    [t.changelogFeat1Title, t.changelogFeat1Desc],
    [t.changelogFeat2Title, t.changelogFeat2Desc],
    [t.changelogFeat3Title, t.changelogFeat3Desc],
    [t.changelogFeat4Title, t.changelogFeat4Desc]
  ];

  modal.innerHTML = `
    <div class="dialog-panel">
      <div class="dialog-head">
        <h2 id="changelog-modal-title" class="dialog-title">${escapeHtml(t.changelogTitle)}</h2>
        <button type="button" id="changelog-x-btn" aria-label="${escapeHtml(t.closeBtn)}" class="icon-btn">${getIconHTML('close')}</button>
      </div>
      <div class="flex-1 overflow-y-auto px-4 py-3">
        ${features
          .map(
            ([title, desc]) => `
          <h3 class="mt-3 text-[16px] font-medium first:mt-0">${escapeHtml(title)}</h3>
          <p class="mt-0.5 text-[15px] leading-snug">${escapeHtml(desc)}</p>`
          )
          .join('')}
      </div>
      <div class="border-t border-line p-4 dark:border-nightline">
        <button type="button" id="changelog-close-btn" class="btn btn-primary w-full">${escapeHtml(t.changelogCloseBtn)}</button>
      </div>
    </div>
  `;

  document.body.appendChild(modal);
  syncAppInertState();
  const cleanupTrap = trapFocus(modal);

  const dismiss = () => {
    localStorage.setItem('kstw_changelog_seen', CHANGELOG_VERSION);
    if (modalState.cleanupChangelogModal) {
      modalState.cleanupChangelogModal();
    }
  };

  modalState.cleanupChangelogModal = () => {
    cleanupTrap();
    modal.remove();
    modalState.cleanupChangelogModal = null;
    syncAppInertState();
  };

  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      dismiss();
    }
  });

  document.getElementById('changelog-x-btn')?.addEventListener('click', dismiss);
  document.getElementById('changelog-close-btn')?.addEventListener('click', dismiss);
}

/**
 * Checks if the changelog for the current release has been seen.
 * If not, displays the changelog modal after a short delay (post splash screen).
 *
 * @param {object} state
 * @param {object} modalState
 */
export function checkChangelogPrompt(state, modalState) {
  if (state.isFirstVisit) return;
  if (localStorage.getItem('kstw_changelog_seen') === CHANGELOG_VERSION) return;
  if (document.getElementById('changelog-modal')) return;

  setTimeout(() => {
    if (state.isFirstVisit) return;
    if (localStorage.getItem('kstw_changelog_seen') === CHANGELOG_VERSION) return;
    if (document.getElementById('changelog-modal')) return;
    showChangelogModal(state, modalState);
  }, 600);
}

