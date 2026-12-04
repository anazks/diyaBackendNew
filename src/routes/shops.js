import { Router } from 'express';
import { requireRole } from '../middleware/auth.js';
import { Order } from '../models/Order.js';
import { Shop } from '../models/Shop.js';
import { HttpError, assertObjectId, compact, conflict, notFound, phone, searchRegex, text } from '../utils/http.js';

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

/** Admins can change any shop; staff only the shops they added. */
async function findEditableShop(req) {
  assertObjectId(req.params.id);
  const shop = await Shop.findById(req.params.id);
  if (!shop) throw notFound('Shop not found');
  if (req.user.role !== 'admin' && shop.createdBy?.toString() !== req.user.id) {
    throw new HttpError(403, 'You can only change shops you added');
  }
  return shop;
}

/** PATCH /api/shops/:id  (admin, or the staff member who added it) — any of the POST fields. */
router.patch('/:id', requireRole('admin', 'staff'), async (req, res) => {
  const shop = await findEditableShop(req);
  const previousName = shop.name;
  shop.set(readShop(req.body, { partial: true }));
  try {
    await shop.save();
  } catch (error) {
    if (error?.code === 11000) throw conflict(`${shop.name} in ${shop.area} is already saved`);
    throw error;
  }
  // Orders keep a copy of the shop name; keep it in step with a rename.
  if (shop.name !== previousName) {
    await Order.updateMany({ shop: shop._id }, { $set: { shopName: shop.name } });
  }
  res.json({ shop });
});

/** DELETE /api/shops/:id  (admin, or the staff member who added it) — blocked while it has open orders. */
router.delete('/:id', requireRole('admin', 'staff'), async (req, res) => {
  const shop = await findEditableShop(req);
  if (await Order.exists({ shop: shop._id, status: { $ne: 'completed' } })) {
    throw conflict('This shop has active orders. Complete or delete them before deleting the shop.');
  }
  await shop.deleteOne();
  res.json({ ok: true });
});

export default router;
