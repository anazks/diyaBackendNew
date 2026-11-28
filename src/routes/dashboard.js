import { Router } from 'express';
import { requireRole } from '../middleware/auth.js';
import { Attendance } from '../models/Attendance.js';
import { Order } from '../models/Order.js';
import { Shop } from '../models/Shop.js';
import { Tyre } from '../models/Tyre.js';
import { User } from '../models/User.js';
import { dateKey } from '../utils/dates.js';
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

export default router;
