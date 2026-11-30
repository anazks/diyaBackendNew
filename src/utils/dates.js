import { config } from '../config.js';

const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: config.timezone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** YYYY-MM-DD for the given instant in the app's timezone. */
export function dateKey(date = new Date()) {
  return formatter.format(date);
}

export function isDateKey(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** Shift a YYYY-MM-DD key by whole days. */
export function addDays(key, days) {
  const date = new Date(`${key}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Monday of the week containing the given YYYY-MM-DD key (weeks run Monday–Sunday). */
export function weekStartOf(key) {
  const weekday = (new Date(`${key}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
  return addDays(key, -weekday);
}
