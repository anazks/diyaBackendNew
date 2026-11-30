import { Router } from 'express';
import { requireRole } from '../middleware/auth.js';
import { Order } from '../models/Order.js';
import { Shop } from '../models/Shop.js';
import { assertObjectId, compact, conflict, notFound, phone, searchRegex, text } from '../utils/http.js';

const router = Router();

function readShop(body, { partial = false } = {}) {
  const required = !partial;
  return compact({
    name: text(body, 'name', { required, max: 150 }),
    area: text(body, 'area', { required, max: 120 }),
    address: text(body, 'address', { required, max: 500 }),
    ownerName: text(body, 'ownerName', { required, max: 120 }),
    mobile: phone(body, 'mobile', { required }),
    // Optional; send "" to clear it.
    altMobile: body.altMobile === '' ? '' : phone(body, 'altMobile'),
  });
}

/** GET /api/shops?q=search — searches name, area, address, owner and phone numbers. */
router.get('/', async (req, res) => {
  const filter = {};
  if (req.query.q) {
    const regex = searchRegex(req.query.q);
    filter.$or = ['name', 'area', 'address', 'ownerName', 'mobile', 'altMobile'].map((field) => ({ [field]: regex }));
  }
  const shops = await Shop.find(filter).sort({ name: 1 }).collation({ locale: 'en', strength: 2 });

  // Order count per shop, for the Shops screen.
  const counts = await Order.aggregate([
    { $match: { shop: { $in: shops.map((shop) => shop._id) } } },
    { $group: { _id: '$shop', count: { $sum: 1 } } },
  ]);
  const countById = new Map(counts.map((row) => [row._id.toString(), row.count]));
  res.json({ shops: shops.map((shop) => ({ ...shop.toJSON(), orderCount: countById.get(shop.id) || 0 })) });
});

router.get('/:id', async (req, res) => {
  assertObjectId(req.params.id);
  const shop = await Shop.findById(req.params.id);
  if (!shop) throw notFound('Shop not found');
  res.json({ shop });
});

/** POST /api/shops  (admin or staff)  { name, area, address, ownerName, mobile, altMobile? } */
router.post('/', requireRole('admin', 'staff'), async (req, res) => {
  const data = readShop(req.body);
  try {
    const shop = await Shop.create({ ...data, createdBy: req.user.id });
    res.status(201).json({ shop });
  } catch (error) {
    if (error?.code === 11000) throw conflict(`${data.name} in ${data.area} is already saved`);
    throw error;
  }
});

router.patch('/:id', requireRole('admin'), async (req, res) => {
  assertObjectId(req.params.id);
  const shop = await Shop.findByIdAndUpdate(req.params.id, readShop(req.body, { partial: true }), {
    returnDocument: 'after',
    runValidators: true,
  });
  if (!shop) throw notFound('Shop not found');
  res.json({ shop });
});

router.delete('/:id', requireRole('admin'), async (req, res) => {
  assertObjectId(req.params.id);
  if (await Order.exists({ shop: req.params.id, status: { $ne: 'completed' } })) {
    throw conflict('This shop has active requests. Complete them before deleting the shop.');
  }
  const shop = await Shop.findByIdAndDelete(req.params.id);
  if (!shop) throw notFound('Shop not found');
  res.json({ ok: true });
});

export default router;
