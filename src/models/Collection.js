import mongoose from 'mongoose';
import { toJSONPlugin } from './plugins.js';

/** Note values staff can count for a cash collection (₹). */
export const NOTE_VALUES = [10, 20, 50, 100, 500, 2000];
export const PAYMENT_MODES = ['cash', 'online'];

const noteSchema = new mongoose.Schema(
  {
    value: { type: Number, enum: NOTE_VALUES, required: true },
    count: { type: Number, min: 1, required: true },
  },
  { _id: false },
);

/** Money collected from a shop by a staff member on one day. */
const collectionSchema = new mongoose.Schema(
  {
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
    collectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }, // YYYY-MM-DD in APP_TIMEZONE
    amount: { type: Number, required: true, min: 0.01 },
    mode: { type: String, enum: PAYMENT_MODES, required: true },
    // Cash only: how many of each note. Their total always equals `amount`.
    notes: { type: [noteSchema], default: [] },
    // Online only (optional): UPI / bank transaction reference.
    reference: { type: String, trim: true, maxlength: 120, default: '' },
    remarks: { type: String, trim: true, maxlength: 500, default: '' },
    // Last edit, if any (admin or the staff member who collected it).
    editedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    editedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

collectionSchema.index({ date: -1, createdAt: -1 });
collectionSchema.index({ collectedBy: 1, date: -1 });
collectionSchema.index({ shop: 1, date: -1 });
collectionSchema.plugin(toJSONPlugin);

export const Collection = mongoose.model('Collection', collectionSchema);
