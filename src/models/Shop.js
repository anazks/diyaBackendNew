import mongoose from 'mongoose';
import { toJSONPlugin } from './plugins.js';

const shopSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 150 },
    area: { type: String, required: true, trim: true, maxlength: 120 },
    address: { type: String, required: true, trim: true, maxlength: 500 },
    ownerName: { type: String, required: true, trim: true, maxlength: 120 },
    mobile: { type: String, required: true, trim: true, maxlength: 25 },
    altMobile: { type: String, trim: true, maxlength: 25, default: '' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

// Same shop name can exist in different areas, but not twice in one area (case-insensitive).
shopSchema.index({ name: 1, area: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
shopSchema.plugin(toJSONPlugin);

export const Shop = mongoose.model('Shop', shopSchema);
