import { STANDARD_ALLERGENS } from '../../data/allergens.js';
import { getCustomFields, cleanDishNameForFavorite } from '../lib/dish.js';
import {
  getDishAllergens,
  evaluateDishAllergies,
  getDietConflictText,
  parseAllergensNamesMap
} from '../lib/allergens.js';
import { trapFocus } from '../lib/a11y.js';
import { escapeHtml } from '../lib/html.js';

/**
 * Synchronizes the `inert` and `aria-hidden` attributes on `#app-container`
 * and body scroll lock whenever any modal overlay opens or closes.
 */
export function syncAppInertState() {
  if (typeof document === 'undefined') return;
  const appContainer = document.getElementById('app-container');
  const trayContainer = document.getElementById('tray-bar-container');

  const modalIds = [
    'onboarding',
    'allergens-modal',
    'app-menu-modal',
    'archive-view',
    'update-modal',
    'allergen-prompt-overlay',
    'changelog-modal'
  ];

  const anyModalOpen = modalIds.some((id) => {
    const el = document.getElementById(id);
    return Boolean(el && !el.classList?.contains('hidden'));
  });

  if (appContainer) {
    appContainer.inert = anyModalOpen;
    if (anyModalOpen) {
      appContainer.setAttribute('aria-hidden', 'true');
    } else {
      appContainer.removeAttribute('aria-hidden');
    }
  }

  if (trayContainer) {
    trayContainer.inert = anyModalOpen;
  }

  document.body.style.overflow = anyModalOpen ? 'hidden' : '';
}

/**
 * Opens the Hamburger Menu modal (`#app-menu-modal`).
 *
 * @param {object} modalState
 */
export function showAppMenu(modalState) {
  const modal = document.getElementById('app-menu-modal');
  if (!modal) return;
  modal.classList.remove('hidden');
  syncAppInertState();
  if (modalState.cleanupAppMenuTrap) modalState.cleanupAppMenuTrap();
  modalState.cleanupAppMenuTrap = trapFocus(modal);
}

/**
 * Closes the Hamburger Menu modal (`#app-menu-modal`).
 *
 * @param {object} modalState
 * @param {boolean} [restoreTriggerFocus=true]
 */
export function hideAppMenu(modalState, restoreTriggerFocus = true) {
  const modal = document.getElementById('app-menu-modal');
  if (!modal) return;
  modal.classList.add('hidden');
  if (modalState.cleanupAppMenuTrap) {
    modalState.cleanupAppMenuTrap();
    modalState.cleanupAppMenuTrap = null;
  }
  syncAppInertState();
  if (restoreTriggerFocus) {
    document.getElementById('menu-btn')?.focus();
  }
}

/**
 * Opens the Allergens detail modal for a given dish key (`id::cleanName`) or dish ID.
 *
 * @param {string} dishKeyOrId
 * @param {object} state
 * @param {object} modalState
 */
export function showAllergens(dishKeyOrId, state, modalState) {
  const modal = document.getElementById('allergens-modal');
  const listEl = document.getElementById('allergens-modal-list');
  const titleEl = document.getElementById('allergens-modal-title');
  const disclaimerEl = document.getElementById('allergens-modal-disclaimer');
  if (!modal || !listEl || !state.menuData) return;

  let targetDish = null;
  const activeDay = state.menuData.find((d) => d.date === state.activeDate);
  const daysToSearch = activeDay ? [activeDay, ...state.menuData] : state.menuData;

  for (const day of daysToSearch) {
    if (!day.dishes) continue;
    const found = day.dishes.find((d) => {
      const compositeKey = `${d.id}::${cleanDishNameForFavorite(d)}`;
      return compositeKey === String(dishKeyOrId) || String(d.id) === String(dishKeyOrId);
    });
    if (found) {
      targetDish = found;
      break;
    }
  }

  if (!targetDish) return;

  const t = state.translations[state.lang];
  if (titleEl) titleEl.textContent = t.allergensModalTitle;
  if (disclaimerEl) disclaimerEl.textContent = t.onboardingAllergenWarning;

  const codes = getDishAllergens(targetDish);
  const customFields = getCustomFields(targetDish);
  const customNamesMap = parseAllergensNamesMap(customFields['allergens_names'] || '', state.lang);

  const { dietConflict } = evaluateDishAllergies(targetDish);
  const conflictHTML = dietConflict
    ? `<p class="warn-box my-2">${escapeHtml(getDietConflictText(dietConflict, t))}</p>`
    : '';

  const rowsHTML = codes
    .map((code) => {
      const lowerCode = code.toLowerCase();
      const dictEntry = STANDARD_ALLERGENS[lowerCode];
      let desc = '';
      if (dictEntry) {
        desc = dictEntry[state.lang] || dictEntry.de;
      } else if (customNamesMap[lowerCode]) {
        desc = customNamesMap[lowerCode];
      } else {
        desc = state.lang === 'de' ? `Allergen / Zusatzstoff (${code})` : `Allergen / Additive (${code})`;
      }

      return `
        <div class="flex gap-3 py-2 text-[15px] leading-snug">
          <dt class="w-10 shrink-0 font-medium">${escapeHtml(code)}</dt>
          <dd class="min-w-0 break-words">${escapeHtml(desc)}</dd>
        </div>
      `;
    })
    .join('');
  listEl.innerHTML = `${conflictHTML}<dl class="divide-y divide-line dark:divide-nightline">${rowsHTML}</dl>`;

  modal.classList.remove('hidden');
  syncAppInertState();
  if (modalState.cleanupAllergensTrap) modalState.cleanupAllergensTrap();
  modalState.cleanupAllergensTrap = trapFocus(modal);
}

/**
 * Closes the Allergens detail modal (`#allergens-modal`).
 *
 * @param {object} modalState
 */
export function closeAllergensModal(modalState) {
  const modal = document.getElementById('allergens-modal');
  if (!modal) return;
  modal.classList.add('hidden');
  if (modalState.cleanupAllergensTrap) {
    modalState.cleanupAllergensTrap();
    modalState.cleanupAllergensTrap = null;
  }
  syncAppInertState();
  if (modalState.lastAllergensTriggerEl && typeof modalState.lastAllergensTriggerEl.focus === 'function') {
    modalState.lastAllergensTriggerEl.focus();
    modalState.lastAllergensTriggerEl = null;
  }
}
