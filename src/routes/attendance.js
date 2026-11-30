import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { requireRole } from '../middleware/auth.js';
import { Attendance } from '../models/Attendance.js';
import { User } from '../models/User.js';
import { checkinCodeFor, isValidCheckinCode } from '../utils/checkinCode.js';
import { HttpError, assertObjectId, badRequest, conflict, notFound, number } from '../utils/http.js';
import { dateKey, isDateKey } from '../utils/dates.js';

const router = Router();

/**
 * GET /api/attendance?date=YYYY-MM-DD&employee=<id>&limit=30
 * Admin: everyone (filterable). Staff: only their own records.
 */
router.get('/', async (req, res) => {
  const filter = {};
  if (req.query.date) {
    if (!isDateKey(req.query.date)) throw badRequest('date must be YYYY-MM-DD');
    filter.date = req.query.date;
  }
  if (req.user.role === 'admin') {
    if (req.query.employee) {
      assertObjectId(req.query.employee, 'employee');
      filter.employee = req.query.employee;
    }
  } else {
    filter.employee = req.user.id;
  }
  const limit = Math.min(Number(req.query.limit) || 30, 200);
  const records = await Attendance.find(filter)
    .sort({ date: -1, checkIn: -1 })
    .limit(limit)
    .populate('employee', 'name username department');
  res.json({ records, today: dateKey() });
});

/** GET /api/attendance/today — the signed-in staff member's record for today (or null). */
router.get('/today', async (req, res) => {
  const record = await Attendance.findOne({ employee: req.user.id, date: dateKey() });
  res.json({ record, today: dateKey() });
});

/**
 * GET /api/attendance/codes  (admin)
 * Today's 4-digit check-in code for every active staff member. Staff call the admin to get theirs.
 */
router.get('/codes', requireRole('admin'), async (_req, res) => {
  const today = dateKey();
  const staff = await User.find({ role: 'staff', active: true }).sort({ name: 1 }).select('name username department');
  res.json({
    date: today,
    codes: staff.map((user) => ({ employeeId: user.id, name: user.name, username: user.username, code: checkinCodeFor(user.id, today) })),
  });
});

// Max 5 wrong codes per staff member per 15 minutes (correct codes don't count).
const codeAttemptLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `checkin:${req.user.id}`,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many wrong codes. Wait 15 minutes, then call your admin for today’s code.' },
});

/** POST /api/attendance/check-in  { code: "1234" } — today's code from the admin is required. */
router.post('/check-in', requireRole('staff'), codeAttemptLimiter, async (req, res) => {
  const date = dateKey();
  const code = String(req.body?.code ?? '').trim();
  if (!/^\d{4}$/.test(code)) throw badRequest('Enter the 4-digit check-in code from your admin');
  if (!isValidCheckinCode(req.user.id, code, date)) {
    throw new HttpError(403, 'That code is not correct. Call your admin for today’s code.');
  }
  try {
    const record = await Attendance.create({ employee: req.user.id, date, checkIn: new Date(), codeVerified: true });
    res.status(201).json({ record });
  } catch (error) {
    if (error?.code === 11000) throw conflict('You have already checked in today');
    throw error;
  }
});

/** POST /api/attendance/check-out */
router.post('/check-out', requireRole('staff'), async (req, res) => {
  const record = await Attendance.findOneAndUpdate(
    { employee: req.user.id, date: dateKey(), checkOut: null },
    { checkOut: new Date() },
    { returnDocument: 'after' },
  );
  if (!record) throw conflict('No open shift to check out from today');
  res.json({ record });
});

const MAX_KM = 9_999_999;

/**
 * POST /api/attendance/km  (staff)  { startKm?, endKm? }
 * Vehicle odometer readings for today's shift. Send either or both; they can be corrected during the day.
 */
router.post('/km', requireRole('staff'), async (req, res) => {
  const startKm = number(req.body, 'startKm', { min: 0 });
  const endKm = number(req.body, 'endKm', { min: 0 });
  if (startKm === undefined && endKm === undefined) throw badRequest('Enter the start or end km reading');
  if ((startKm ?? 0) > MAX_KM || (endKm ?? 0) > MAX_KM) throw badRequest('That km reading is too large');

  const record = await Attendance.findOne({ employee: req.user.id, date: dateKey() });
  if (!record) throw notFound('Check in first, then add your km reading');

  const nextStart = startKm ?? record.startKm;
  const nextEnd = endKm ?? record.endKm;
  if (endKm !== undefined && nextStart == null) throw badRequest('Add the start km reading first');
  if (nextStart != null && nextEnd != null && nextEnd < nextStart) {
    throw badRequest(`End km must be at least the start reading (${nextStart})`);
  }
  if (startKm !== undefined) record.startKm = startKm;
  if (endKm !== undefined) record.endKm = endKm;
  await record.save();
  res.json({ record });
});

export default router;
