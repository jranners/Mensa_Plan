import { CANTEENS } from '../../data/canteens.js';
import { ALLERGEN_GROUPS } from '../lib/allergens.js';
import { normalizeCanteenOrder } from '../lib/canteen-match.js';
import { EXCLUDABLE_MEATS } from '../lib/diet.js';
import { createSettingsDraft, setTariff, EXCLUDED_MEATS_KEY } from '../lib/storage.js';
import { applyTheme, getThemePreference, setThemePreference } from '../lib/theme.js';
import { trapFocus } from '../lib/a11y.js';
import { escapeHtml } from '../lib/html.js';
import { getIconHTML } from './icons.js';
import { showToast } from './toast.js';
import { syncAppInertState } from './modals.js';

const MEAT_LABEL_KEYS = { S: 'speciesPork', R: 'speciesBeef', G: 'speciesPoultry', F: 'speciesFish' };

// Attribut, an dem sich ein Knopf nach dem Neuaufbau wiederfinden lässt
const FOCUS_ATTRIBUTES = {
  'select-lang': 'data-lang',
  'onboarding-diet': 'data-diet',
  'onboarding-tariff': 'data-tariff',
  'onboarding-theme': 'data-theme'
};

let deferredInstallPrompt = null;
let installMode = null; // null | 'prompt' | 'ios'

function getDraftLang(state) {
  const draft = state.settingsDraft || state;
  return draft.lang || draft.language || state.lang || 'de';
}

function getDraftTranslations(state) {
  return state.translations[getDraftLang(state)] || state.translations.de;
}

function getFocusSelector(container) {
  const el = document.activeElement;
  if (!el || !container || !container.contains(el)) return null;

  const action = el.getAttribute('data-action');
  if (FOCUS_ATTRIBUTES[action]) {
    const attr = FOCUS_ATTRIBUTES[action];
    return `[data-action="${action}"][${attr}="${el.getAttribute(attr)}"]`;
  }
  if (action === 'move-canteen-order') {
    return `[data-action="${action}"][data-canteen-key="${el.getAttribute('data-canteen-key')}"][data-dir="${el.getAttribute('data-dir')}"]`;
  }
  for (const cls of ['canteen-cb', 'meat-cb', 'allergen-cb']) {
    if (el.classList.contains(cls)) return `.${cls}[value="${el.value}"]`;
  }
  return null;
}

/**
 * Auswahl mit genau einer aktiven Möglichkeit als Reihe schlichter Pillen.
 */
function renderChoice(containerId, action, attr, options, activeKey) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = options
    .map(
      ([key, label]) =>
        `<button type="button" data-action="${action}" ${attr}="${key}" aria-pressed="${key === activeKey ? 'true' : 'false'}" class="chip">${escapeHtml(label)}</button>`
    )
    .join('');
}

function renderCheckboxRow(cls, value, isChecked, label) {
  return `
    <label class="form-row min-w-0 flex-1 cursor-pointer">
      <input type="checkbox" value="${escapeHtml(value)}" ${isChecked ? 'checked' : ''} class="${cls} custom-checkbox"/>
      <span class="min-w-0 break-words">${escapeHtml(label)}</span>
    </label>
  `;
}

/**
 * Eine Liste aller Mensen: gewählte oben in Anzeigereihenfolge und verschiebbar, dann die übrigen.
 */
function renderCanteenList(selected, t) {
  const container = document.getElementById('canteen-checkbox-list');
  if (!container) return;

  const moveButton = (key, isUp, isDisabled) => `
    <button type="button" data-action="move-canteen-order" data-canteen-key="${escapeHtml(key)}" data-dir="${isUp ? 'up' : 'down'}" aria-label="${escapeHtml(isUp ? t.moveUpAria : t.moveDownAria)}: ${escapeHtml(CANTEENS[key].name)}" ${isDisabled ? 'disabled' : ''} class="icon-btn disabled:opacity-30">
      ${getIconHTML(isUp ? 'arrow_upward' : 'arrow_downward')}
    </button>
  `;

  const rest = Object.keys(CANTEENS).filter((key) => !selected.includes(key));
  const rows = [...selected, ...rest].map((key) => {
    const isChecked = selected.includes(key);
    // Verschoben wird nur innerhalb der Mensen bzw. innerhalb der Bistros
    const group = isChecked ? selected.filter((k) => CANTEENS[k].type === CANTEENS[key].type) : [];
    const idx = group.indexOf(key);
    const moveButtons =
      group.length > 1
        ? `<span class="flex shrink-0">${moveButton(key, true, idx === 0)}${moveButton(key, false, idx === group.length - 1)}</span>`
        : '';
    return `<div class="flex items-center justify-between gap-2">${renderCheckboxRow('canteen-cb', key, isChecked, CANTEENS[key].name)}${moveButtons}</div>`;
  });
  container.innerHTML = `<div class="divide-y divide-line dark:divide-nightline">${rows.join('')}</div>`;
}

function renderMeatList(draft, t) {
  const container = document.getElementById('meat-exclude-container');
  if (!container) return;
  if (draft.diet !== 'all') {
    container.innerHTML = '';
    return;
  }
  const excluded = draft.excludedMeats || [];
  container.innerHTML = `
    <p id="meat-exclude-title" class="text-[15px]">${escapeHtml(t.excludedMeatsTitle)}</p>
    <div role="group" aria-labelledby="meat-exclude-title" class="grid grid-cols-2 gap-x-3 sm:grid-cols-4">
      ${EXCLUDABLE_MEATS.map((code) => renderCheckboxRow('meat-cb', code, excluded.includes(code), t[MEAT_LABEL_KEYS[code]])).join('')}
    </div>
  `;
}

function renderAllergenList(draft, t, lang) {
  const selected = draft.allergies || [];
  const summary = document.getElementById('allergen-summary-text');
  if (summary) {
    summary.textContent =
      selected.length === 0
        ? t.allergenNoneSelected
        : t.allergenSelectedCount.replace('{count}', String(selected.length));
  }
  const arrow = document.getElementById('onboarding-allergen-arrow');
  if (arrow) arrow.innerHTML = getIconHTML('expand_more');

  const list = document.getElementById('allergen-checkbox-list');
  if (!list) return;
  list.innerHTML = `
    <div class="grid grid-cols-1 gap-x-3 sm:grid-cols-2">
      ${Object.entries(ALLERGEN_GROUPS)
        .map(([key, group]) => renderCheckboxRow('allergen-cb', key, selected.includes(key), group[lang]))
        .join('')}
    </div>
  `;
}

/**
 * Baut alle Bedienelemente in `#onboarding` aus dem Entwurf (state.settingsDraft) auf
 * und erhält dabei den Fokus.
 *
 * @param {object} state
 * @param {() => void} onApplyLanguage
 */
export function initOnboardingUI(state, onApplyLanguage) {
  const onboardingEl = document.getElementById('onboarding');
  const focusSelector = getFocusSelector(onboardingEl);

  const draft = state.settingsDraft || state;
  draft.selectedCanteens = normalizeCanteenOrder(draft.selectedCanteens || [], CANTEENS);
  const lang = getDraftLang(state);
  const t = getDraftTranslations(state);

  renderCanteenList(draft.selectedCanteens, t);
  renderChoice('diet-selector', 'onboarding-diet', 'data-diet', [
    ['all', t.dietAll],
    ['vegetarian', t.vegetarian],
    ['vegan', t.vegan]
  ], draft.diet);
  renderMeatList(draft, t);
  renderAllergenList(draft, t, lang);
  renderChoice('tariff-selector', 'onboarding-tariff', 'data-tariff', [
    ['student', t.tariffStudent],
    ['employee', t.tariffEmployee],
    ['guest', t.tariffGuest],
    ['external', t.tariffExternal]
  ], draft.tariff || 'student');
  renderChoice('lang-selector', 'select-lang', 'data-lang', [
    ['de', 'Deutsch'],
    ['en', 'English']
  ], lang);
  renderChoice('theme-selector', 'onboarding-theme', 'data-theme', [
    ['light', t.themeLight],
    ['dark', t.themeDark],
    ['system', t.themeSystem]
  ], draft.theme || getThemePreference());

  // Beim ersten Start gibt es noch nichts zurückzusetzen
  document.getElementById('reset-app-section')?.parentElement?.classList.toggle('hidden', Boolean(state.isFirstVisit));
  renderResetButton(state);
  renderInstallSection(state);

  if (typeof onApplyLanguage === 'function') {
    onApplyLanguage();
  }

  if (focusSelector && onboardingEl) {
    let target = onboardingEl.querySelector(focusSelector);
    if (target?.disabled) {
      // Oben oder unten angekommen: auf den Gegenknopf derselben Mensa wechseln
      target = onboardingEl.querySelector(
        `[data-action="move-canteen-order"][data-canteen-key="${target.getAttribute('data-canteen-key')}"]:not([disabled])`
      );
    }
    target?.focus({ preventScroll: true });
  }
}

/**
 * Renders the Reset Settings button inside `#reset-app-section`.
 *
 * @param {object} state
 */
export function renderResetButton(state) {
  const section = document.getElementById('reset-app-section');
  if (!section) return;
  const t = getDraftTranslations(state);
  section.innerHTML = `<button type="button" data-action="reset-app-prompt" class="btn btn-secondary">${escapeHtml(t.resetAppBtn)}</button>`;
}

/**
 * Renders the Reset Settings confirmation inside `#reset-app-section`.
 *
 * @param {object} state
 */
export function renderResetConfirm(state) {
  const section = document.getElementById('reset-app-section');
  if (!section) return;
  const t = getDraftTranslations(state);
  section.innerHTML = `
    <p class="text-[15px] leading-snug">${escapeHtml(t.resetAppConfirmText)}</p>
    <div class="mt-3 flex flex-wrap gap-2">
      <button type="button" data-action="reset-app-confirm" class="btn btn-danger">${escapeHtml(t.resetAppConfirmBtn)}</button>
      <button type="button" data-action="reset-app-cancel" class="btn btn-secondary">${escapeHtml(t.resetAppCancelBtn)}</button>
    </div>
  `;
}

/**
 * Opens the Onboarding / Settings modal (`#onboarding`).
 *
 * @param {boolean} isInitial
 * @param {object} state
 * @param {object} modalState
 * @param {() => void} onApplyLanguage
 */
export function showOnboarding(isInitial, state, modalState, onApplyLanguage) {
  const el = document.getElementById('onboarding');
  if (!el) return;

  state.settingsDraft = createSettingsDraft(state);
  initOnboardingUI(state, onApplyLanguage);

  document.getElementById('close-onboarding-btn')?.classList.toggle('hidden', isInitial);
  el.classList.remove('hidden');
  document.getElementById('onboarding-content-area')?.scrollTo?.(0, 0);
  syncAppInertState();

  if (modalState.cleanupOnboardingTrap) modalState.cleanupOnboardingTrap();
  modalState.cleanupOnboardingTrap = trapFocus(el);
}

/**
 * Cancels the Onboarding / Settings modal without saving draft changes.
 *
 * @param {object} state
 * @param {object} modalState
 * @param {() => void} onApplyLanguage
 */
export function cancelOnboarding(state, modalState, onApplyLanguage) {
  const el = document.getElementById('onboarding');
  if (!el) return;
  state.settingsDraft = null;
  // Die Darstellung wird schon beim Auswählen angezeigt, daher hier zurücknehmen
  applyTheme(getThemePreference());
  if (typeof onApplyLanguage === 'function') onApplyLanguage();
  el.classList.add('hidden');
  if (modalState.cleanupOnboardingTrap) {
    modalState.cleanupOnboardingTrap();
    modalState.cleanupOnboardingTrap = null;
  }
  syncAppInertState();
  document.getElementById('menu-btn')?.focus();
}

/**
 * Validates and commits the user's Settings draft from `#onboarding` to `state` and `localStorage`.
 *
 * @param {object} state
 * @param {object} modalState
 * @param {() => void} onSettingsSaved
 */
export function hideOnboarding(state, modalState, onSettingsSaved) {
  const el = document.getElementById('onboarding');
  if (!el) return;

  const t = getDraftTranslations(state);
  const draft = state.settingsDraft || createSettingsDraft(state);

  if (draft.selectedCanteens.length === 0) {
    showToast(t.minOneCanteenError, 'warning', { closeLabel: t.closeBtn });
    return;
  }

  state.lang = getDraftLang(state);
  state.selectedCanteens = normalizeCanteenOrder(draft.selectedCanteens, CANTEENS);
  state.diet = draft.diet;
  state.allergies = [...draft.allergies];
  state.excludedMeats = [...draft.excludedMeats];
  state.tariff = draft.tariff || 'student';
  state.settingsDraft = null;
  state.isFirstVisit = false;

  localStorage.setItem('kstw_lang', state.lang);
  localStorage.setItem('kstw_canteens', JSON.stringify(state.selectedCanteens));
  localStorage.setItem('kstw_diet', state.diet);
  localStorage.setItem('kstw_allergies', JSON.stringify(state.allergies));
  localStorage.setItem(EXCLUDED_MEATS_KEY, JSON.stringify(state.excludedMeats));
  setTariff(state.tariff);
  setThemePreference(draft.theme);
  applyTheme(draft.theme);

  el.classList.add('hidden');
  if (modalState.cleanupOnboardingTrap) {
    modalState.cleanupOnboardingTrap();
    modalState.cleanupOnboardingTrap = null;
  }
  syncAppInertState();
  document.getElementById('menu-btn')?.focus();

  if (typeof onSettingsSaved === 'function') {
    onSettingsSaved();
  }
}

/**
 * Checks whether to display the one-time Allergen Feature Promo modal (`#allergen-prompt-overlay`).
 * Includes full dialog ARIA semantics, focus trap, and Escape dismissal.
 *
 * @param {object} state
 * @param {object} modalState
 * @param {() => void} onOpenAllergenSettings
 */
export function checkAllergenPrompt(state, modalState, onOpenAllergenSettings) {
  if (state.isFirstVisit) return;
  if (localStorage.getItem('kstw_allergen_prompt_v1')) return;
  if (document.getElementById('changelog-modal')) return;

  if (state.allergies && state.allergies.length > 0) {
    localStorage.setItem('kstw_allergen_prompt_v1', 'true');
    return;
  }

  setTimeout(() => {
    if (document.getElementById('changelog-modal')) return;
    const t = state.translations[state.lang];
    const promptOverlay = document.createElement('div');
    promptOverlay.id = 'allergen-prompt-overlay';
    promptOverlay.setAttribute('role', 'dialog');
    promptOverlay.setAttribute('aria-modal', 'true');
    promptOverlay.setAttribute('aria-labelledby', 'allergen-prompt-title');
    promptOverlay.className = 'dialog-overlay animate-fade-in';

    promptOverlay.innerHTML = `
      <div class="dialog-panel p-4">
        <h2 id="allergen-prompt-title" class="dialog-title">${escapeHtml(t.allergenPromptTitle)}</h2>
        <p class="mt-2 text-[15px] leading-snug">${escapeHtml(t.allergenPromptDesc)}</p>
        <div class="mt-4 flex flex-wrap gap-2">
          <button type="button" id="prompt-yes-btn" class="btn btn-primary">${escapeHtml(t.allergenPromptYes)}</button>
          <button type="button" id="prompt-no-btn" class="btn btn-secondary">${escapeHtml(t.allergenPromptNo)}</button>
        </div>
      </div>
    `;

    document.body.appendChild(promptOverlay);
    syncAppInertState();
    const cleanupPromptTrap = trapFocus(promptOverlay);
    modalState.cleanupAllergenPrompt = () => {
      cleanupPromptTrap();
      promptOverlay.remove();
      modalState.cleanupAllergenPrompt = null;
      syncAppInertState();
    };

    document.getElementById('prompt-yes-btn')?.addEventListener('click', () => {
      localStorage.setItem('kstw_allergen_prompt_v1', 'true');
      if (modalState.cleanupAllergenPrompt) modalState.cleanupAllergenPrompt();
      if (typeof onOpenAllergenSettings === 'function') {
        onOpenAllergenSettings();
      }
    });

    document.getElementById('prompt-no-btn')?.addEventListener('click', () => {
      localStorage.setItem('kstw_allergen_prompt_v1', 'true');
      if (modalState.cleanupAllergenPrompt) modalState.cleanupAllergenPrompt();
    });
  }, 1500);
}

function renderInstallSection(state) {
  const section = document.getElementById('install-promo-card');
  const actions = document.getElementById('install-actions');
  if (!section || !actions) return;

  section.classList.toggle('hidden', !installMode);
  if (!installMode) return;

  const t = getDraftTranslations(state);
  if (installMode === 'ios') {
    // iosStep1/2 enthalten eigene <strong>-Auszeichnung aus translations.js
    actions.innerHTML = `
      <p class="flex items-center gap-2 text-[15px]">${getIconHTML('ios_share', 'shrink-0 text-[20px]')}<span>${t.iosStep1}</span></p>
      <p class="mt-2 flex items-center gap-2 text-[15px]">${getIconHTML('add_box', 'shrink-0 text-[20px]')}<span>${t.iosStep2}</span></p>
    `;
    return;
  }

  actions.innerHTML = `<button type="button" id="pwa-install-btn" class="btn btn-dark">${escapeHtml(t.installBtn)}</button>`;
  document.getElementById('pwa-install-btn')?.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    // Der Browser erlaubt jede Abfrage nur einmal
    deferredInstallPrompt = null;
    installMode = null;
    renderInstallSection(state);
  });
}

/**
 * Zeigt den Abschnitt "App installieren" in den Einstellungen, sofern der Browser es anbietet.
 *
 * @param {object} state
 */
export function initInstallPrompt(state) {
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;
  if (isStandalone) return;

  if (/iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream) {
    installMode = 'ios';
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    installMode = 'prompt';
    renderInstallSection(state);
  });

  renderInstallSection(state);
}
