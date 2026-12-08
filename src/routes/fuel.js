import { Router } from 'express';
import { config } from '../config.js';
import { requireRole } from '../middleware/auth.js';
import { Attendance, distanceOf } from '../models/Attendance.js';
import { FuelClaim } from '../models/FuelClaim.js';
import { User } from '../models/User.js';
import { assertObjectId, badRequest, conflict, notFound, number } from '../utils/http.js';
import { addDays, dateKey, isDateKey, weekStartOf } from '../utils/dates.js';

const router = Router();

const litresFor = (km) => Math.floor(km / config.kmPerLitre);

/** Claims open on the Saturday of the week (and stay open afterwards). */
const canSettleWeek = (weekStart) => dateKey() >= addDays(weekStart, 5);

function readWeekStart(value) {
  const key = value || dateKey();
  if (!isDateKey(key)) throw badRequest('week must be YYYY-MM-DD');
  return weekStartOf(key);
}

/** Km per employee for the week starting `weekStart`, plus days whose end reading is missing. */
async function weekDistances(weekStart, employeeFilter = {}) {
  const records = await Attendance.find({
    ...employeeFilter,
    date: { $gte: weekStart, $lte: addDays(weekStart, 6) },
  }).select('employee date startKm endKm startKmPhoto endKmPhoto vehicleType fuelType');
  const byEmployee = new Map();
  for (const record of records) {
    const id = record.employee.toString();
    const row = byEmployee.get(id) || { km: 0, days: 0, missingEnd: 0, daily: [] };
    const km = distanceOf(record);
    row.daily.push({
      date: record.date,
      startKm: record.startKm,
      endKm: record.endKm,
      startKmPhoto: record.startKmPhoto?.url ?? null,
      endKmPhoto: record.endKmPhoto?.url ?? null,
      km,
      vehicleType: record.vehicleType,
      fuelType: record.fuelType,
    });
    row.km += km;
    if (km > 0) row.days += 1;
    else if (record.startKm != null && record.endKm == null) row.missingEnd += 1;
    byEmployee.set(id, row);
  }
  return byEmployee;
}

/**
 * GET /api/fuel/week?week=YYYY-MM-DD  (admin)
 * Every staff member's km, eligible litres and claim for the week containing that date.
 */
router.get('/week', requireRole('admin'), async (req, res) => {
  const weekStart = readWeekStart(req.query.week);
  const [staff, distances, claims] = await Promise.all([
    User.find({ role: 'staff' }).sort({ name: 1 }).select('name username department active vehicle'),
    weekDistances(weekStart),
    FuelClaim.find({ weekStart }),
  ]);
  const claimByEmployee = new Map(claims.map((claim) => [claim.employee.toString(), claim]));
  const rows = staff
    .map((user) => {
      const distance = distances.get(user.id) || { km: 0, days: 0, missingEnd: 0, daily: [] };
      distance.daily.sort((a, b) => a.date.localeCompare(b.date));
      return {
        id: user.id,
        name: user.name,
        department: user.department,
        active: user.active,
        vehicle: user.vehicle ?? null,
        ...distance,
        litres: litresFor(distance.km),
        claim: claimByEmployee.get(user.id) || null,
      };
    })
    .filter((row) => row.active || row.km || row.claim);

  // All staff together, Monday to Sunday: { date, km, staff } where staff = people who drove that day.
  const days = Array.from({ length: 7 }, (_, index) => ({ date: addDays(weekStart, index), km: 0, staff: 0 }));
  for (const row of rows) {
    for (const day of row.daily) {
      const total = days.find((item) => item.date === day.date);
      if (!total) continue;
      total.km += day.km;
      if (day.km > 0) total.staff += 1;
    }
  }

  res.json({
    weekStart,
    weekEnd: addDays(weekStart, 6),
    today: dateKey(),
    kmPerLitre: config.kmPerLitre,
    canSettle: canSettleWeek(weekStart),
    totalKm: rows.reduce((sum, row) => sum + row.km, 0),
    days,
    staff: rows,
  });
});

/**
 * POST /api/fuel/claims  (admin)  { employeeId, week, pricePerLitre? }
 * Settle one staff member's petrol allowance for a week. Km and litres are worked out on the server.
 */
router.post('/claims', requireRole('admin'), async (req, res) => {
  assertObjectId(req.body.employeeId, 'employeeId');
  const weekStart = readWeekStart(req.body.week);
  if (!canSettleWeek(weekStart)) throw badRequest('Fuel claims for this week open on Saturday');
  const employee = await User.findOne({ _id: req.body.employeeId, role: 'staff' });
  if (!employee) throw notFound('Staff member not found');

  const distance = (await weekDistances(weekStart, { employee: employee._id })).get(employee.id);
  const km = distance?.km || 0;
  const litres = litresFor(km);
  if (litres < 1) {
    throw badRequest(`${employee.name} drove ${km} km this week; ${config.kmPerLitre} km are needed for 1 litre`);
  }

  const pricePerLitre = number(req.body, 'pricePerLitre', { min: 0 }) ?? null;
  try {
    const claim = await FuelClaim.create({
      employee: employee._id,
      weekStart,
      weekEnd: addDays(weekStart, 6),
      km,
      kmPerLitre: config.kmPerLitre,
      litres,
      pricePerLitre,
      amount: pricePerLitre == null ? null : Math.round(pricePerLitre * litres * 100) / 100,
      settledBy: req.user._id,
    });
    res.status(201).json({ claim });
  } catch (error) {
    if (error?.code === 11000) throw conflict(`${employee.name}'s fuel for this week is already settled`);
    throw error;
  }
});

/** DELETE /api/fuel/claims/:id  (admin) — undo a settlement made by mistake. */
router.delete('/claims/:id', requireRole('admin'), async (req, res) => {
  assertObjectId(req.params.id);
  const claim = await FuelClaim.findByIdAndDelete(req.params.id);
  if (!claim) throw notFound('Fuel claim not found');
  res.json({ ok: true });
});

/**
 * GET /api/fuel/mine?weeks=6  (staff)
 * The signed-in staff member's km, litres earned and claim status, newest week first.
 */
router.get('/mine', requireRole('staff'), async (req, res) => {
  const count = Math.min(Math.max(Number(req.query.weeks) || 6, 1), 26);
  const currentWeek = weekStartOf(dateKey());
  const oldestWeek = addDays(currentWeek, -7 * (count - 1));
  const [records, claims] = await Promise.all([
    Attendance.find({ employee: req.user.id, date: { $gte: oldestWeek } }).select('date startKm endKm'),
    FuelClaim.find({ employee: req.user.id, weekStart: { $gte: oldestWeek } }),
  ]);
  const claimByWeek = new Map(claims.map((claim) => [claim.weekStart, claim]));
  const weeks = Array.from({ length: count }, (_, index) => {
    const weekStart = addDays(currentWeek, -7 * index);
    const weekEnd = addDays(weekStart, 6);
    const km = records
      .filter((record) => record.date >= weekStart && record.date <= weekEnd)
      .reduce((sum, record) => sum + distanceOf(record), 0);
    return {
      weekStart,
      weekEnd,
      km,
      litres: litresFor(km),
      canClaim: canSettleWeek(weekStart),
      claim: claimByWeek.get(weekStart) || null,
    };
  });
  res.json({ kmPerLitre: config.kmPerLitre, today: dateKey(), weeks });
});

export default router;
