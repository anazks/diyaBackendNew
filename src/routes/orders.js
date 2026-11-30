import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { config } from '../config.js';
import { requireRole } from '../middleware/auth.js';
import { Order } from '../models/Order.js';
import { Shop } from '../models/Shop.js';
import { Tyre } from '../models/Tyre.js';
import { HttpError, assertObjectId, badRequest, conflict, notFound, text } from '../utils/http.js';
import { dateKey, isDateKey } from '../utils/dates.js';

const router = Router();

const POPULATE_STAFF = { path: 'acceptedBy', select: 'name username department' };

/* ---------- Photo uploads ---------- */

const photoDir = path.resolve(config.uploadDir, 'orders');
fs.mkdirSync(photoDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: photoDir,
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
      cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: 8 * 1024 * 1024, files: 10 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new HttpError(400, 'Only image files can be uploaded'));
  },
});

/* ---------- Helpers ---------- */

/**
 * Validate requested lines and build items with a price snapshot from the database.
 * Prices always come from the server, never from the client.
 */
async function buildItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) throw badRequest('Add at least one tyre');
  const merged = new Map();
  for (const line of rawItems) {
    const tyreId = line?.tyreId;
    const quantity = Number(line?.quantity);
    assertObjectId(tyreId, 'tyreId');
    if (!Number.isInteger(quantity) || quantity < 1) throw badRequest('Each tyre needs a whole-number quantity of at least 1');
    merged.set(tyreId, (merged.get(tyreId) || 0) + quantity);
  }
  const tyres = await Tyre.find({ _id: { $in: [...merged.keys()] } });
  if (tyres.length !== merged.size) throw badRequest('One or more selected tyres no longer exist');

  return tyres.map((tyre) => {
    const quantity = merged.get(tyre.id);
    return {
      tyre: tyre._id,
      manufacturer: tyre.manufacturer,
      size: tyre.size,
      rate: tyre.rate,
      quantity,
      amount: tyre.rate * quantity,
      stockAtRequest: tyre.stock,
    };
  });
}

function autoTitle(items) {
  const [first, ...rest] = items;
  const base = `${first.quantity} × ${first.manufacturer} ${first.size}`;
  return rest.length ? `${base} + ${rest.length} more` : base;
}

/* ---------- Routes ---------- */

/**
 * GET /api/orders?status=open&date=YYYY-MM-DD&shop=<id>&scope=mine|available
 * Admin: all orders. Staff: open requests plus the ones they accepted.
 * `date` filters by the day the order was accepted (daily tracking).
 */
router.get('/', async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  if (req.query.shop) {
    assertObjectId(req.query.shop, 'shop');
    filter.shop = req.query.shop;
  }
  if (req.query.date) {
    if (!isDateKey(req.query.date)) throw badRequest('date must be YYYY-MM-DD');
    filter.acceptedDate = req.query.date;
  }

  if (req.user.role !== 'admin') {
    if (req.query.scope === 'mine') filter.acceptedBy = req.user._id;
    else if (req.query.scope === 'available') filter.status = 'open';
    else filter.$or = [{ status: 'open' }, { acceptedBy: req.user._id }];
  }

  // acceptedDate is computed, not stored: translate it into a date-range match on acceptedAt.
  if (filter.acceptedDate) {
    const day = filter.acceptedDate;
    delete filter.acceptedDate;
    const orders = await Order.find({ ...filter, acceptedAt: { $ne: null } })
      .sort({ acceptedAt: -1 })
      .populate(POPULATE_STAFF);
    return res.json({ orders: orders.filter((order) => dateKey(order.acceptedAt) === day) });
  }

  const limit = Math.min(Number(req.query.limit) || 100, 500);
  const orders = await Order.find(filter).sort({ createdAt: -1 }).limit(limit).populate(POPULATE_STAFF);
  res.json({ orders });
});

router.get('/:id', async (req, res) => {
  assertObjectId(req.params.id);
  const order = await Order.findById(req.params.id).populate(POPULATE_STAFF);
  if (!order) throw notFound('Order not found');
  const canSee = req.user.role === 'admin' || order.status === 'open' || order.acceptedBy?.id === req.user.id;
  if (!canSee) throw new HttpError(403, 'You do not have access to this order');
  res.json({ order });
});

function readLocation(body, message) {
  const latitude = Number(body.latitude);
  const longitude = Number(body.longitude);
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
    throw badRequest(message);
  }
  return { latitude, longitude };
}

/**
 * POST /api/orders — save a new tyre request
 * { shopId, items: [{ tyreId, quantity }], title?, details? }
 * Admin: creates an open request for staff to accept.
 * Staff: takes an order at the shop — also needs { latitude, longitude }; the order
 * is assigned to them straight away (status "accepted").
 */
router.post('/', requireRole('admin', 'staff'), async (req, res) => {
  const isStaff = req.user.role === 'staff';
  const location = isStaff ? readLocation(req.body, 'A valid GPS location (latitude, longitude) is required to take an order') : null;
  assertObjectId(req.body.shopId, 'shopId');
  const shop = await Shop.findById(req.body.shopId);
  if (!shop) throw badRequest('Select a valid shop');

  const builtItems = await buildItems(req.body.items);
  const warnings = builtItems
    .filter((item) => item.quantity > item.stockAtRequest)
    .map((item) => `Only ${item.stockAtRequest} of ${item.manufacturer} ${item.size} in stock`);
  const items = builtItems.map(({ stockAtRequest: _ignored, ...item }) => item);

  const now = new Date();
  const takenBy = isStaff
    ? { status: 'accepted', acceptedBy: req.user._id, acceptedAt: now, acceptedLocation: { ...location, capturedAt: now } }
    : {};

  const order = await Order.create({
    title: text(req.body, 'title', { max: 200 }) || autoTitle(items),
    details: text(req.body, 'details', { max: 2000 }) || '',
    shop: shop._id,
    shopName: shop.name,
    shopArea: shop.area,
    shopOwner: shop.ownerName,
    shopMobile: shop.mobile,
    locationLabel: `${shop.address}, ${shop.area}`,
    items,
    totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0),
    totalAmount: items.reduce((sum, item) => sum + item.amount, 0),
    createdBy: req.user._id,
    date: dateKey(),
    ...takenBy,
  });
  await order.populate(POPULATE_STAFF);
  res.status(201).json({ order, warnings });
});

/**
 * POST /api/orders/:id/accept  (staff)  { latitude, longitude }
 * Atomic: only one staff member can take an open request.
 */
router.post('/:id/accept', requireRole('staff'), async (req, res) => {
  assertObjectId(req.params.id);
  const { latitude, longitude } = readLocation(req.body, 'A valid GPS location (latitude, longitude) is required to accept a request');
  const now = new Date();
  const order = await Order.findOneAndUpdate(
    { _id: req.params.id, status: 'open' },
    {
      status: 'accepted',
      acceptedBy: req.user._id,
      acceptedAt: now,
      acceptedLocation: { latitude, longitude, capturedAt: now },
    },
    { returnDocument: 'after' },
  ).populate(POPULATE_STAFF);
  if (!order) {
    if (!(await Order.exists({ _id: req.params.id }))) throw notFound('Order not found');
    throw conflict('This request has already been taken');
  }
  res.json({ order });
});

/** POST /api/orders/:id/complete  (staff who accepted it) */
router.post('/:id/complete', requireRole('staff'), async (req, res) => {
  assertObjectId(req.params.id);
  const order = await Order.findOneAndUpdate(
    { _id: req.params.id, status: 'accepted', acceptedBy: req.user._id },
    { status: 'completed', completedAt: new Date() },
    { returnDocument: 'after' },
  ).populate(POPULATE_STAFF);
  if (!order) throw conflict('Only the staff member who accepted this request can complete it');
  res.json({ order });
});

/** POST /api/orders/:id/photos  (staff who accepted it) — multipart field "photos" (up to 10 images) */
router.post('/:id/photos', requireRole('staff'), upload.array('photos', 10), async (req, res) => {
  assertObjectId(req.params.id);
  const files = req.files || [];
  if (!files.length) throw badRequest('Attach at least one image in the "photos" field');
  const urls = files.map((file) => `/uploads/orders/${file.filename}`);

  const order = await Order.findOneAndUpdate(
    { _id: req.params.id, acceptedBy: req.user._id },
    { $push: { photos: { $each: urls } } },
    { returnDocument: 'after' },
  ).populate(POPULATE_STAFF);
  if (!order) {
    await Promise.all(files.map((file) => fs.promises.unlink(file.path).catch(() => {})));
    throw new HttpError(403, 'You can only add photos to requests you accepted');
  }
  res.json({ order });
});

/**
 * DELETE /api/orders/:id
 * Admin: any order.
 * Staff: only orders they took themselves, and only before they are completed
 * (a completed order is the delivery record).
 */
router.delete('/:id', requireRole('admin', 'staff'), async (req, res) => {
  assertObjectId(req.params.id);
  const filter = { _id: req.params.id };
  if (req.user.role !== 'admin') {
    filter.createdBy = req.user._id;
    filter.status = { $ne: 'completed' };
  }
  const order = await Order.findOneAndDelete(filter);
  if (!order) {
    if (!(await Order.exists({ _id: req.params.id }))) throw notFound('Order not found');
    throw new HttpError(403, 'You can only delete orders you took that are not completed yet');
  }
  // Remove the order's photo files from disk.
  await Promise.all(
    (order.photos || []).map((url) => fs.promises.unlink(path.join(photoDir, path.basename(url))).catch(() => {})),
  );
  res.json({ ok: true });
});

export default router;
