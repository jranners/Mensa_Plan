import { escapeHtml } from '../lib/html.js';
import { getIconHTML } from './icons.js';

/**
 * Displays an accessible status toast notification at the bottom of the viewport.
 * Uses role="status" and aria-live="polite" and appends to document.body to avoid
 * clipping inside #app-container's overflow-hidden.
 *
 * @param {string} message
 * @param {string} [iconName='check_circle']
 * @param {{ durationMs?: number, closeLabel?: string }} [options={}]
 */
export function showToast(message, iconName = 'check_circle', options = {}) {
  if (typeof document === 'undefined') return;
  const { durationMs = 4000, closeLabel = 'Schließen' } = options;

  const existing = document.getElementById('app-toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.id = 'app-toast';
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');
  // Über dem Tablett, falls es sichtbar ist
  const positionClass = document.getElementById('tray-bar') ? 'bottom-24' : 'bottom-4';
  toast.className = `fixed ${positionClass} inset-x-0 z-[70] mx-auto flex w-max max-w-[calc(100vw-2rem)] items-center gap-2 rounded-lg bg-anthracite py-1 pl-4 pr-1 text-[14px] leading-snug text-white opacity-0 transition-opacity duration-150 dark:border dark:border-nightline dark:bg-nightraised`;

  toast.innerHTML = `
    ${getIconHTML(iconName, 'shrink-0 text-[18px] text-sun')}
    <span class="min-w-0 break-words py-1.5">${escapeHtml(message)}</span>
    <button type="button" id="close-toast-btn" aria-label="${escapeHtml(closeLabel)}" class="icon-btn text-white hover:bg-white/10">${getIconHTML('close')}</button>
  `;

  document.body.appendChild(toast);

  const dismiss = () => {
    toast.classList.add('opacity-0');
    setTimeout(() => toast.remove(), 150);
  };

  toast.querySelector('#close-toast-btn')?.addEventListener('click', dismiss);

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      toast.classList.remove('opacity-0');
    });
  });

  if (durationMs > 0) {
    setTimeout(() => {
      if (toast.isConnected) dismiss();
    }, durationMs);
  }
}

/**
 * Copies text to clipboard with fallback and displays a localized confirmation toast.
 *
 * @param {string} text
 * @param {object} state
 * @param {string} [customToastMsg]
 */
export async function copyTextToClipboard(text, state, customToastMsg = '') {
  const t = state.translations[state.lang];
  const msg = customToastMsg || t.shareToast;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      throw new Error('Clipboard API unavailable');
    }
    showToast(msg, 'check_circle', { closeLabel: t.closeBtn });
  } catch {
    const textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.style.position = 'fixed';
    textArea.style.opacity = '0';
    document.body.appendChild(textArea);
    textArea.select();
    try {
      document.execCommand('copy');
      showToast(msg, 'check_circle', { closeLabel: t.closeBtn });
    } catch {
      // Ignore fallback error
    }
    document.body.removeChild(textArea);
  }
}
