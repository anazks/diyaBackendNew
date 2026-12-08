import { Router } from 'express';
import { Collection, NOTE_VALUES, PAYMENT_MODES } from '../models/Collection.js';
import { Shop } from '../models/Shop.js';
import { HttpError, assertObjectId, badRequest, notFound, number, text } from '../utils/http.js';
import { addDays, dateKey, isDateKey } from '../utils/dates.js';

const router = Router();

const MAX_AMOUNT = 100_000_000;
const MAX_NOTE_COUNT = 100_000;
const roundMoney = (value) => Math.round(value * 100) / 100;

/** [{ value, count }] for a cash collection, ignoring zero counts. Throws on anything else. */
function readNotes(raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw badRequest('notes must be a list of { value, count }');
  const seen = new Set();
  const notes = [];
  for (const item of raw) {
    const value = Number(item?.value);
    const count = Number(item?.count ?? 0);
    if (!NOTE_VALUES.includes(value)) throw badRequest(`Note value must be one of ${NOTE_VALUES.join(', ')}`);
    if (!Number.isInteger(count) || count < 0 || count > MAX_NOTE_COUNT) throw badRequest(`Count of ₹${value} notes must be a whole number`);
    if (seen.has(value)) throw badRequest(`₹${value} is listed twice`);
    seen.add(value);
    if (count > 0) notes.push({ value, count });
  }
  return notes.sort((a, b) => b.value - a.value);
}

/** Totals for a list of collections: overall, by mode, and how many of each note. */
function summarize(collections) {
  const noteCounts = new Map(NOTE_VALUES.map((value) => [value, 0]));
  let cash = 0;
  let online = 0;
  for (const item of collections) {
    if (item.mode === 'cash') cash += item.amount;
    else online += item.amount;
    for (const note of item.notes || []) noteCounts.set(note.value, (noteCounts.get(note.value) || 0) + note.count);
  }
  return {
    count: collections.length,
    total: roundMoney(cash + online),
    cash: roundMoney(cash),
    online: roundMoney(online),
    notes: [...noteCounts].map(([value, count]) => ({ value, count })).sort((a, b) => b.value - a.value),
  };
}

/**
 * GET /api/collections?from=YYYY-MM-DD&to=YYYY-MM-DD&employee=<id>&shop=<id>
 * Admin: everyone (filterable). Staff: only what they collected. Defaults to today.
 * Returns { collections, summary, from, to, today }.
 */
router.get('/', async (req, res) => {
  const today = dateKey();
  const from = req.query.from || today;
  const to = req.query.to || from;
  if (!isDateKey(from) || !isDateKey(to)) throw badRequest('from and to must be YYYY-MM-DD');
  if (to < from) throw badRequest('to must be on or after from');
  if (to > addDays(from, 366)) throw badRequest('Pick a range of at most one year');

  const filter = { date: { $gte: from, $lte: to } };
  if (req.user.role === 'admin') {
    if (req.query.employee) {
      assertObjectId(req.query.employee, 'employee');
      filter.collectedBy = req.query.employee;
    }
  } else {
    filter.collectedBy = req.user.id;
  }
  if (req.query.shop) {
    assertObjectId(req.query.shop, 'shop');
    filter.shop = req.query.shop;
  }

  const collections = await Collection.find(filter)
    .sort({ date: -1, createdAt: -1 })
    .limit(1000)
    .populate(POPULATE);
  res.json({ collections, summary: summarize(collections), from, to, today });
});

/**
 * Read and check a collection from the request body (used by create and edit).
 * Body: { shopId, date, amount, mode: "cash" | "online", notes?, reference?, remarks? }
 * notes (cash only): [{ value: 500, count: 2 }, …] — must add up to `amount`.
 */
async function readCollection(body) {
  assertObjectId(body.shopId, 'shopId');
  const shop = await Shop.findById(body.shopId).select('_id');
  if (!shop) throw notFound('Shop not found');

  const today = dateKey();
  const date = text(body, 'date', { max: 10 }) || today;
  if (!isDateKey(date)) throw badRequest('date must be YYYY-MM-DD');
  if (date > today) throw badRequest('The collection date can’t be in the future');

  const amount = roundMoney(number(body, 'amount', { required: true, min: 0.01 }));
  if (amount > MAX_AMOUNT) throw badRequest('That amount is too large');

  const mode = String(body.mode ?? '').toLowerCase();
  if (!PAYMENT_MODES.includes(mode)) throw badRequest('mode must be cash or online');

  const notes = mode === 'cash' ? readNotes(body.notes) : [];
  if (mode === 'cash') {
    if (!notes.length) throw badRequest('Enter how many of each note you collected');
    const notesTotal = notes.reduce((sum, note) => sum + note.value * note.count, 0);
    if (notesTotal !== amount) {
      throw badRequest(`The notes add up to ₹${notesTotal}, but the amount is ₹${amount}. Check the counts.`);
    }
  }

  return {
    shop: shop._id,
    date,
    amount,
    mode,
    notes,
    reference: mode === 'online' ? text(body, 'reference', { max: 120 }) || '' : '',
    remarks: text(body, 'remarks', { max: 500 }) || '',
  };
}

const POPULATE = [
  { path: 'shop', select: 'name area ownerName mobile' },
  { path: 'collectedBy', select: 'name username' },
  { path: 'editedBy', select: 'name username' },
];

/** Admin may change any collection; staff only the ones they collected. */
async function findEditable(req) {
  assertObjectId(req.params.id);
  const collection = await Collection.findById(req.params.id);
  if (!collection) throw notFound('Collection not found');
  if (req.user.role !== 'admin' && collection.collectedBy.toString() !== req.user.id) {
    throw new HttpError(403, 'You can only change collections you made');
  }
  return collection;
}

/** POST /api/collections — record money collected from a shop (body: see readCollection). */
router.post('/', async (req, res) => {
  const fields = await readCollection(req.body);
  const collection = await Collection.create({ ...fields, collectedBy: req.user._id });
  await collection.populate(POPULATE);
  res.status(201).json({ collection });
});

/**
 * PUT /api/collections/:id — edit a collection (same body as POST; all fields are replaced).
 * Admin: any collection. Staff: their own. Records who edited it and when.
 */
router.put('/:id', async (req, res) => {
  const collection = await findEditable(req);
  const fields = await readCollection(req.body);
  Object.assign(collection, fields, { editedBy: req.user._id, editedAt: new Date() });
  await collection.save();
  await collection.populate(POPULATE);
  res.json({ collection });
});

/** DELETE /api/collections/:id — admin: any collection; staff: their own. */
router.delete('/:id', async (req, res) => {
  const collection = await findEditable(req);
  await collection.deleteOne();
  res.json({ ok: true });
});

export default router;
