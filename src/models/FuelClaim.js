import mongoose from 'mongoose';
import { toJSONPlugin } from './plugins.js';

/** A weekly petrol allowance settled by an admin: 1 litre per `kmPerLitre` km driven that week. */
const fuelClaimSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    weekStart: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }, // Monday
    weekEnd: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }, // Sunday
    km: { type: Number, required: true, min: 0 },
    kmPerLitre: { type: Number, required: true, min: 1 },
    litres: { type: Number, required: true, min: 1 },
    pricePerLitre: { type: Number, min: 0, default: null },
    amount: { type: Number, min: 0, default: null },
    settledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    settledAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

fuelClaimSchema.index({ employee: 1, weekStart: 1 }, { unique: true });
fuelClaimSchema.plugin(toJSONPlugin);

export const FuelClaim = mongoose.model('FuelClaim', fuelClaimSchema);
