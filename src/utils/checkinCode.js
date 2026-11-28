import crypto from 'node:crypto';
import { config } from '../config.js';
import { dateKey } from './dates.js';

/**
 * Daily 4-digit check-in code for one staff member.
 *
 * Derived from a server secret + the user's id + the date, so it:
 *  - is different for every staff member,
 *  - changes automatically every day (in APP_TIMEZONE),
 *  - needs no storage or scheduled job, and cannot be guessed without the secret.
 */
export function checkinCodeFor(userId, day = dateKey()) {
  const digest = crypto.createHmac('sha256', config.checkinCodeSecret).update(`checkin:${userId}:${day}`).digest();
  return String(digest.readUInt32BE(0) % 10000).padStart(4, '0');
}

export function isValidCheckinCode(userId, code, day = dateKey()) {
  if (typeof code !== 'string' || !/^\d{4}$/.test(code)) return false;
  const expected = Buffer.from(checkinCodeFor(userId, day));
  return crypto.timingSafeEqual(expected, Buffer.from(code));
}
