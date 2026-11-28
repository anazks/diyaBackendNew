import mongoose from 'mongoose';
import { toJSONPlugin } from './plugins.js';

const manufacturerSchema = new mongoose.Schema(
  { name: { type: String, required: true, trim: true, maxlength: 80 } },
  { timestamps: true },
);
manufacturerSchema.index({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
manufacturerSchema.plugin(toJSONPlugin);

const tyreSchema = new mongoose.Schema(
  {
    manufacturer: { type: String, required: true, trim: true, maxlength: 80 },
    size: { type: String, required: true, trim: true, maxlength: 60 },
    rate: { type: Number, required: true, min: 0 },
    stock: {
      type: Number,
      required: true,
      min: 0,
      validate: { validator: Number.isInteger, message: 'stock must be a whole number' },
    },
  },
  { timestamps: true },
);
tyreSchema.index({ manufacturer: 1, size: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
tyreSchema.plugin(toJSONPlugin);

export const Manufacturer = mongoose.model('Manufacturer', manufacturerSchema);
export const Tyre = mongoose.model('Tyre', tyreSchema);
