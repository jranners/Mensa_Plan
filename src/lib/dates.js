/**
 * Date and timezone utilities for KStW Mensaplan.
 * Standardizes Europe/Berlin timezone handling and date calculations.
 */
import { classifyDish } from './dish.js';

const berlinDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

const berlinTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Berlin',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false
});

/**
 * Returns today's ISO date string (YYYY-MM-DD) in Europe/Berlin timezone.
 *
 * @param {Date} [date=new Date()]
 * @returns {string} e.g. "2026-10-05"
 */
export function getBerlinTodayDate(date = new Date()) {
  return berlinDateFormatter.format(date);
}

/**
 * Returns the current hour as a decimal number in Europe/Berlin timezone (e.g. 12.5 for 12:30).
 *
 * @param {Date} [now=new Date()]
 * @returns {number}
 */
export function getBerlinHourDecimal(now = new Date()) {
  const parts = berlinTimeFormatter.formatToParts(now);
  let hours = 0;
  let minutes = 0;
  for (const p of parts) {
    if (p.type === 'hour') {
      hours = parseInt(p.value, 10);
      if (hours === 24) hours = 0;
    } else if (p.type === 'minute') {
      minutes = parseInt(p.value, 10);
    }
  }
  return hours + minutes / 60;
}

/**
 * Parses a YYYY-MM-DD ISO string into year, month, and day integers.
 * Returns null if format is invalid.
 *
 * @param {string} isoStr
 * @returns {{ year: number, month: number, day: number } | null}
 */
export function parseIsoParts(isoStr) {
  if (!isoStr || typeof isoStr !== 'string') return null;
  const match = isoStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return {
    year: parseInt(match[1], 10),
    month: parseInt(match[2], 10),
    day: parseInt(match[3], 10)
  };
}

/**
 * Returns the day of the week (0 = Sunday, 1 = Monday, ..., 6 = Saturday)
 * for a given YYYY-MM-DD string without timezone-shift artifacts.
 *
 * @param {string} isoStr
 * @returns {number}
 */
export function getDayOfWeekFromIso(isoStr) {
  const parts = parseIsoParts(isoStr);
  if (!parts) return 0;
  // Use noon to stay far away from daylight saving transition hours
  const dt = new Date(parts.year, parts.month - 1, parts.day, 12, 0, 0);
  return dt.getDay();
}

/**
 * Calculates start and end ISO date strings for week menu fetching.
 * Always anchors to Monday of current week (or previous Monday on Sundays)
 * and spans 14 days (up to Sunday of the next week).
 *
 * @param {Date} [now=new Date()]
 * @returns {{ startDate: string, endDate: string }}
 */
export function getFetchDateRange(now = new Date()) {
  const berlinTodayIso = getBerlinTodayDate(now);
  const parts = parseIsoParts(berlinTodayIso);
  const d = new Date(parts.year, parts.month - 1, parts.day, 12, 0, 0);
  const dayOfWeek = d.getDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
  const daysSinceMonday = dayOfWeek === 0 ? 6 : (dayOfWeek - 1);

  const monday = new Date(parts.year, parts.month - 1, parts.day - daysSinceMonday, 12, 0, 0);
  const fetchStart = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 3, 12, 0, 0);
  const sundayTwoWeeksLater = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 13, 12, 0, 0);

  const startDate = getBerlinTodayDate(fetchStart);
  const endDate = getBerlinTodayDate(sundayTwoWeeksLater);
  return {
    startDate,
    endDate,
    startIso: startDate,
    endIso: endDate
  };
}

/**
 * Filters menu data to only show valid weekday days, allowing at most
 * 1 past open day (e.g. yesterday or previous Friday if today is Monday)
 * plus all current and future open days. Tage, an denen in ganz Köln nur
 * Beilagen eingetragen sind (z. B. Pommes am 1. Januar), sind keine Öffnungstage.
 *
 * @param {Array<object>} days - Array of day objects with dishes
 * @param {string} todayIso - Current Berlin date in ISO format
 * @returns {Array<object>}
 */
export function getAllowedMenuDates(days, todayIso) {
  if (!Array.isArray(days) || !todayIso) return [];
  const validWeekdayDays = days.filter((d) => {
    if (!d || !d.date || !Array.isArray(d.dishes) || d.dishes.length === 0) return false;
    if (d.dishes.every((dish) => dish?.name_de && classifyDish(dish) === 'side')) return false;
    const dow = getDayOfWeekFromIso(d.date);
    return dow !== 0 && dow !== 6;
  });
  validWeekdayDays.sort((a, b) => a.date.localeCompare(b.date));
  const pastDays = validWeekdayDays.filter((d) => d.date < todayIso);
  const currentAndFutureDays = validWeekdayDays.filter((d) => d.date >= todayIso);
  const lastPastDay = pastDays.length > 0 ? [pastDays[pastDays.length - 1]] : [];
  return [...lastPastDay, ...currentAndFutureDays];
}

/**
 * Formats an ISO date string for display in the horizontal date picker.
 * e.g. "Heute" / "Today", "Gestern" / "Yesterday", "Mo 5", "Di 6".
 *
 * @param {string} isoDate
 * @param {string} todayIso
 * @param {string} [lang="de"]
 * @returns {{ dayName: string, dayNum: string, label: string, isToday: boolean, isYesterday: boolean }}
 */
export function formatDateSelector(isoDate, todayIso, lang = 'de') {
  const parts = parseIsoParts(isoDate);
  if (!parts) return { dayName: String(isoDate || ''), dayNum: '', label: String(isoDate || ''), isToday: false, isYesterday: false };

  const dt = new Date(parts.year, parts.month - 1, parts.day, 12, 0, 0);
  const dayNames = {
    de: ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'],
    en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  };
  const dayStr = (dayNames[lang] || dayNames.de)[dt.getDay()];
  const isToday = isoDate === todayIso;

  let yesterdayIso = '';
  const todayParts = parseIsoParts(todayIso);
  if (todayParts) {
    const yDate = new Date(todayParts.year, todayParts.month - 1, todayParts.day - 1, 12, 0, 0);
    yesterdayIso = getBerlinTodayDate(yDate);
  }
  const isYesterday = !isToday && isoDate === yesterdayIso;

  let dayName = dayStr;
  if (isToday) {
    dayName = lang === 'de' ? 'Heute' : 'Today';
  } else if (isYesterday) {
    dayName = lang === 'de' ? 'Gestern' : 'Yesterday';
  }

  const dayNum = String(parts.day);
  const label = isToday || isYesterday ? dayName : `${dayName} ${dayNum}`;

  return {
    dayName,
    dayNum,
    label,
    isToday,
    isYesterday
  };
}

/**
 * Formats an ISO date string for display in the date header card.
 * e.g. "Montag, 5. Oktober" (DE) or "Monday, October 5" (EN).
 *
 * @param {string} isoDate
 * @param {string} [lang="de"]
 * @returns {string}
 */
export function formatDateHeader(isoDate, lang = 'de') {
  const parts = parseIsoParts(isoDate);
  if (!parts) return isoDate;
  const dt = new Date(parts.year, parts.month - 1, parts.day, 12, 0, 0);
  const options = { weekday: 'long', day: 'numeric', month: 'long' };
  return dt.toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-US', options);
}

/**
 * Centralized selection of active date.
 * Prioritizes:
 * 1. Previously selected active date if still present and valid
 * 2. Today's date if it has dishes
 * 3. Next upcoming date >= today that has dishes
 * 4. First future date >= today
 * 5. Fallback: today's date (auch wenn nur vergangene Tage vorliegen, z. B. in den Ferien)
 *
 * @param {object} params
 * @param {string[]} params.datesWithMeals - Array of date strings that have available dishes
 * @param {string[]} [params.allAvailableDates=[]] - Array of all date strings in the menu
 * @param {string} params.todayIso - Today's ISO date string
 * @param {string} [params.previousActiveDate] - Previously active date to preserve if still valid
 * @returns {string} Selected active date ISO string
 */
export function pickActiveDate({
  datesWithMeals = [],
  allAvailableDates = [],
  todayIso,
  previousActiveDate
}) {
  const effectiveToday = todayIso || getBerlinTodayDate();

  // 1. Preserve previous date if still in current menu data
  if (previousActiveDate && allAvailableDates.includes(previousActiveDate)) {
    return previousActiveDate;
  }

  // 2. Today if it has available meals
  if (datesWithMeals.includes(effectiveToday)) {
    return effectiveToday;
  }

  // 3. Next upcoming date >= today with meals
  const sortedMealDates = [...datesWithMeals].sort((a, b) => a.localeCompare(b));
  const nextMealDate = sortedMealDates.find(d => d >= effectiveToday);
  if (nextMealDate) {
    return nextMealDate;
  }

  // 4. Any future date >= today
  const sortedAllDates = [...allAvailableDates].sort((a, b) => a.localeCompare(b));
  const nextAnyDate = sortedAllDates.find(d => d >= effectiveToday);
  if (nextAnyDate) {
    return nextAnyDate;
  }

  // 5. Nur vergangene Tage oder gar keine: heute, nie ein vergangener Tag
  return effectiveToday;
}

/**
 * Tag, den die App zeigt: der bisherige, solange er wählbar ist, sonst heute oder der nächste Öffnungstag.
 *
 * @param {Array<{ date: string }>|null} menuData
 * @param {string} todayIso
 * @param {string|null} [previousActiveDate=null]
 * @returns {string}
 */
export function getHomeDate(menuData, todayIso, previousActiveDate = null) {
  const dates = getAllowedMenuDates(menuData, todayIso).map((d) => d.date);
  return pickActiveDate({ datesWithMeals: dates, allAvailableDates: dates, todayIso, previousActiveDate });
}

/**
 * Formats a start and end ISO date into a localized range string,
 * e.g. "05.10. – 16.10.2026".
 *
 * @param {string} startIso
 * @param {string} endIso
 * @returns {string}
 */
export function formatDateRange(startIso, endIso) {
  if (!startIso) return '';
  if (!endIso || startIso === endIso) {
    const p = parseIsoParts(startIso);
    if (!p) return startIso;
    return `${String(p.day).padStart(2, '0')}.${String(p.month).padStart(2, '0')}.${p.year}`;
  }
  const p1 = parseIsoParts(startIso);
  const p2 = parseIsoParts(endIso);
  if (!p1 || !p2) return `${startIso} – ${endIso}`;

  const d1 = String(p1.day).padStart(2, '0');
  const m1 = String(p1.month).padStart(2, '0');
  const d2 = String(p2.day).padStart(2, '0');
  const m2 = String(p2.month).padStart(2, '0');

  if (p1.year === p2.year) {
    return `${d1}.${m1}. – ${d2}.${m2}.${p2.year}`;
  }
  return `${d1}.${m1}.${p1.year} – ${d2}.${m2}.${p2.year}`;
}
