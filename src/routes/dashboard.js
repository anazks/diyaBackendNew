import { Router } from 'express';
import { requireRole } from '../middleware/auth.js';
import { Attendance, distanceOf } from '../models/Attendance.js';
import { Order } from '../models/Order.js';
import { Shop } from '../models/Shop.js';
import { Tyre } from '../models/Tyre.js';
import { User } from '../models/User.js';
import { dateKey } from '../utils/dates.js';
import { badRequest } from '../utils/http.js';
import { LOW_STOCK_THRESHOLD } from './tyres.js';

const router = Router();

/** GET /api/dashboard/summary  (admin) — numbers for the Overview screen. */
router.get('/summary', requireRole('admin'), async (_req, res) => {
  const today = dateKey();
  const since = new Date(Date.now() - 36 * 60 * 60 * 1000); // wide window, then filtered by local day

  const [staff, workingNow, shops, statusCounts, recentAccepted, lowStock] = await Promise.all([
    User.countDocuments({ role: 'staff', active: true }),
    Attendance.countDocuments({ date: today, checkOut: null }),
    Shop.countDocuments(),
    Order.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Order.find({ acceptedAt: { $gte: since } }).select('acceptedAt status'),
    Tyre.countDocuments({ stock: { $lte: LOW_STOCK_THRESHOLD } }),
  ]);

  const byStatus = Object.fromEntries(statusCounts.map((row) => [row._id, row.count]));
  const acceptedToday = recentAccepted.filter((order) => dateKey(order.acceptedAt) === today);

  res.json({
    today,
    staff,
    workingNow,
    shops,
    orders: {
      open: byStatus.open || 0,
      accepted: byStatus.accepted || 0,
      completed: byStatus.completed || 0,
      takenToday: acceptedToday.length,
      completedToday: acceptedToday.filter((order) => order.status === 'completed').length,
    },
    lowStockTyres: lowStock,
  });
});

const HOUR_MS = 60 * 60 * 1000;
const round1 = (value) => Math.round(value * 10) / 10;

/**
 * GET /api/dashboard/staff-performance?month=YYYY-MM  (admin)
 * Per staff member for one month (in APP_TIMEZONE):
 *  - orders: orders they accepted or took that month (by acceptedAt), completed, amount
 *  - hours: total worked hours (check-in → check-out; today's open shift counts up to now)
 *  - workingDays: days they checked in
 *  - km: vehicle km driven (end − start odometer readings)
 *  - dailyOrders / dailyHours / dailyWorked / dailyKm: one value per day of the month, for charts
 */
router.get('/staff-performance', requireRole('admin'), async (req, res) => {
  const today = dateKey();
  const month = req.query.month || today.slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw badRequest('month must be YYYY-MM');

  const [year, monthNumber] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const dayIndex = (key) => Number(key.slice(8, 10)) - 1;

  // Wide UTC window (±1 day) so every timezone is covered, then filtered by local day.
  const from = new Date(Date.UTC(year, monthNumber - 1, 1) - 24 * HOUR_MS);
  const to = new Date(Date.UTC(year, monthNumber, 1) + 24 * HOUR_MS);

  const [staff, records, orders] = await Promise.all([
    User.find({ role: 'staff' }).sort({ name: 1 }).select('name username department active'),
    Attendance.find({ date: { $regex: `^${month}-` } }).select('employee date checkIn checkOut startKm endKm'),
    Order.find({ acceptedBy: { $ne: null }, acceptedAt: { $gte: from, $lt: to } })
      .select('acceptedBy acceptedAt status totalAmount createdBy'),
  ]);

  const rows = new Map(staff.map((user) => [user.id, {
    id: user.id,
    name: user.name,
    username: user.username,
    department: user.department,
    active: user.active,
    orders: 0,
    ordersTaken: 0,
    completed: 0,
    amount: 0,
    hours: 0,
    workingDays: 0,
    missedCheckouts: 0,
    dailyOrders: Array(daysInMonth).fill(0),
    dailyHours: Array(daysInMonth).fill(0),
    dailyWorked: Array(daysInMonth).fill(0), // 1 on days they checked in
    km: 0,
    dailyKm: Array(daysInMonth).fill(0),
  }]));

  const now = Date.now();
  for (const record of records) {
    const row = rows.get(record.employee.toString());
    if (!row) continue;
    row.workingDays += 1;
    row.dailyWorked[dayIndex(record.date)] = 1;
    const km = distanceOf(record);
    row.km += km;
    row.dailyKm[dayIndex(record.date)] += km;
    let end = record.checkOut?.getTime();
    if (!end) {
      if (record.date === today) end = now; // shift still running
      else row.missedCheckouts += 1; // forgot to check out: no hours counted
    }
    const hours = end ? Math.max(0, end - record.checkIn.getTime()) / HOUR_MS : 0;
    row.hours += hours;
    row.dailyHours[dayIndex(record.date)] += hours;
  }

  for (const order of orders) {
    const day = dateKey(order.acceptedAt);
    if (!day.startsWith(`${month}-`)) continue;
    const row = rows.get(order.acceptedBy.toString());
    if (!row) continue;
    row.orders += 1;
    if (order.createdBy?.toString() === row.id) row.ordersTaken += 1;
    if (order.status === 'completed') row.completed += 1;
    row.amount += order.totalAmount || 0;
    row.dailyOrders[dayIndex(day)] += 1;
  }

  // Active staff always; deactivated staff only if they did something this month.
  const result = [...rows.values()]
    .filter((row) => row.active || row.orders || row.workingDays)
    .map((row) => ({
      ...row,
      hours: round1(row.hours),
      dailyHours: row.dailyHours.map(round1),
    }));

  res.json({
    month,
    today,
    daysInMonth,
    staff: result,
    totals: {
      orders: result.reduce((sum, row) => sum + row.orders, 0),
      completed: result.reduce((sum, row) => sum + row.completed, 0),
      amount: result.reduce((sum, row) => sum + row.amount, 0),
      hours: round1(result.reduce((sum, row) => sum + row.hours, 0)),
      workingDays: result.reduce((sum, row) => sum + row.workingDays, 0),
      km: result.reduce((sum, row) => sum + row.km, 0),
    },
  });
});

export default router;
