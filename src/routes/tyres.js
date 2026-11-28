import { Router } from 'express';
import { requireRole } from '../middleware/auth.js';
import { Manufacturer, Tyre } from '../models/Tyre.js';
import { assertObjectId, badRequest, compact, conflict, notFound, number, searchRegex, text } from '../utils/http.js';

export const LOW_STOCK_THRESHOLD = 4;

/* ---------- Manufacturers: /api/manufacturers ---------- */

export const manufacturersRouter = Router();

manufacturersRouter.get('/', async (_req, res) => {
  const manufacturers = await Manufacturer.find().sort({ name: 1 }).collation({ locale: 'en', strength: 2 });
  res.json({ manufacturers });
});

manufacturersRouter.post('/', requireRole('admin'), async (req, res) => {
  const name = text(req.body, 'name', { required: true, max: 80 });
  try {
    const manufacturer = await Manufacturer.create({ name });
    res.status(201).json({ manufacturer });
  } catch (error) {
    if (error?.code === 11000) throw conflict('Manufacturer already exists');
    throw error;
  }
});

manufacturersRouter.delete('/:id', requireRole('admin'), async (req, res) => {
  assertObjectId(req.params.id);
  const manufacturer = await Manufacturer.findById(req.params.id);
  if (!manufacturer) throw notFound('Manufacturer not found');
  const inUse = await Tyre.exists({ manufacturer: manufacturer.name });
  if (inUse) throw conflict('Tyres from this manufacturer exist. Remove them first.');
  await manufacturer.deleteOne();
  res.json({ ok: true });
});

/* ---------- Tyres: /api/tyres ---------- */

export const tyresRouter = Router();

/** GET /api/tyres?q=205/55&manufacturer=MRF&lowStock=true */
tyresRouter.get('/', async (req, res) => {
  const filter = {};
  if (req.query.manufacturer) filter.manufacturer = req.query.manufacturer;
  if (req.query.lowStock === 'true') filter.stock = { $lte: LOW_STOCK_THRESHOLD };
  if (req.query.q) {
    const regex = searchRegex(req.query.q);
    filter.$or = [{ manufacturer: regex }, { size: regex }];
  }
  const tyres = await Tyre.find(filter).sort({ manufacturer: 1, size: 1 });
  const summary = {
    types: tyres.length,
    totalStock: tyres.reduce((sum, tyre) => sum + tyre.stock, 0),
    lowStock: tyres.filter((tyre) => tyre.stock <= LOW_STOCK_THRESHOLD).length,
    stockValue: tyres.reduce((sum, tyre) => sum + tyre.stock * tyre.rate, 0),
  };
  res.json({ tyres, summary });
});

/** POST /api/tyres  { manufacturer, size, rate, stock } */
tyresRouter.post('/', requireRole('admin'), async (req, res) => {
  const manufacturer = text(req.body, 'manufacturer', { required: true, max: 80 });
  const known = await Manufacturer.findOne({ name: manufacturer }).collation({ locale: 'en', strength: 2 });
  if (!known) throw badRequest(`Unknown manufacturer "${manufacturer}". Add it first.`);
  try {
    const tyre = await Tyre.create({
      manufacturer: known.name,
      size: text(req.body, 'size', { required: true, max: 60 }),
      rate: number(req.body, 'rate', { required: true }),
      stock: number(req.body, 'stock', { required: true, integer: true }),
    });
    res.status(201).json({ tyre });
  } catch (error) {
    if (error?.code === 11000) throw conflict('This tyre size already exists for that manufacturer');
    throw error;
  }
});

/** PATCH /api/tyres/:id  { rate?, stock?, size? } */
tyresRouter.patch('/:id', requireRole('admin'), async (req, res) => {
  assertObjectId(req.params.id);
  const updates = compact({
    size: text(req.body, 'size', { max: 60 }),
    rate: number(req.body, 'rate'),
    stock: number(req.body, 'stock', { integer: true }),
  });
  const tyre = await Tyre.findByIdAndUpdate(req.params.id, updates, { returnDocument: 'after', runValidators: true });
  if (!tyre) throw notFound('Tyre not found');
  res.json({ tyre });
});

/** POST /api/tyres/:id/adjust-stock  { change: +10 | -2 } */
tyresRouter.post('/:id/adjust-stock', requireRole('admin'), async (req, res) => {
  assertObjectId(req.params.id);
  const change = Number(req.body.change);
  if (!Number.isInteger(change) || change === 0) throw badRequest('change must be a non-zero whole number');
  const filter = { _id: req.params.id };
  if (change < 0) filter.stock = { $gte: -change }; // never go below zero
  const tyre = await Tyre.findOneAndUpdate(filter, { $inc: { stock: change } }, { returnDocument: 'after' });
  if (!tyre) {
    if (!(await Tyre.exists({ _id: req.params.id }))) throw notFound('Tyre not found');
    throw conflict('Not enough stock for this adjustment');
  }
  res.json({ tyre });
});

tyresRouter.delete('/:id', requireRole('admin'), async (req, res) => {
  assertObjectId(req.params.id);
  const tyre = await Tyre.findByIdAndDelete(req.params.id);
  if (!tyre) throw notFound('Tyre not found');
  res.json({ ok: true });
});
