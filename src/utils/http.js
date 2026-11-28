import mongoose from 'mongoose';

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const badRequest = (message, details) => new HttpError(400, message, details);
export const notFound = (message = 'Not found') => new HttpError(404, message);
export const conflict = (message) => new HttpError(409, message);

export function assertObjectId(id, label = 'id') {
  if (!mongoose.isValidObjectId(id)) throw badRequest(`Invalid ${label}`);
}

// Build a case-insensitive "contains" regex from user input safely.
export function searchRegex(query) {
  const escaped = String(query).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(escaped, 'i');
}

/** Returns the trimmed string, or throws if required and empty. */
export function text(body, field, { required = false, max = 500 } = {}) {
  const raw = body[field];
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    if (required) throw badRequest(`${field} is required`);
    return undefined;
  }
  const value = String(raw).trim();
  if (value.length > max) throw badRequest(`${field} must be at most ${max} characters`);
  return value;
}

export function number(body, field, { required = false, min = 0, integer = false } = {}) {
  const raw = body[field];
  if (raw === undefined || raw === null || raw === '') {
    if (required) throw badRequest(`${field} is required`);
    return undefined;
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || (integer && !Number.isInteger(value))) {
    throw badRequest(`${field} must be ${integer ? 'a whole number' : 'a number'} of at least ${min}`);
  }
  return value;
}

export function phone(body, field, { required = false } = {}) {
  const value = text(body, field, { required, max: 25 });
  if (value === undefined) return undefined;
  const digits = value.replace(/\D/g, '');
  if (!/^\+?[\d\s()-]+$/.test(value) || digits.length < 7 || digits.length > 15) {
    throw badRequest(`${field} must be a valid phone number (7 to 15 digits)`);
  }
  return value;
}

/** Remove undefined keys so PATCH only updates fields that were sent. */
export function compact(object) {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined));
}
