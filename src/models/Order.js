import mongoose from 'mongoose';
import { toJSONPlugin } from './plugins.js';

const { ObjectId } = mongoose.Schema.Types;

// Tyre line with a price snapshot taken when the request was created.
const orderItemSchema = new mongoose.Schema(
  {
    tyre: { type: ObjectId, ref: 'Tyre', required: true },
    manufacturer: { type: String, required: true },
    size: { type: String, required: true },
    pattern: { type: String, default: '' },
    rate: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
    amount: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const orderSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    details: { type: String, trim: true, maxlength: 2000, default: '' },
    status: { type: String, enum: ['open', 'accepted', 'completed'], default: 'open', index: true },

    shop: { type: ObjectId, ref: 'Shop', required: true },
    // Snapshot of the shop so the order still reads correctly if the shop changes later.
    shopName: String,
    shopArea: String,
    shopOwner: String,
    shopMobile: String,
    locationLabel: String,

    items: { type: [orderItemSchema], validate: [(items) => items.length > 0, 'Add at least one tyre'] },
    totalQuantity: { type: Number, required: true, min: 1 },
    totalAmount: { type: Number, required: true, min: 0 },

    createdBy: { type: ObjectId, ref: 'User' },
    date: { type: String }, // YYYY-MM-DD the request was created

    acceptedBy: { type: ObjectId, ref: 'User', default: null, index: true },
    acceptedAt: { type: Date, default: null },
    acceptedLocation: {
      type: new mongoose.Schema(
        { latitude: Number, longitude: Number, capturedAt: Date },
        { _id: false },
      ),
      default: null,
    },
    completedAt: { type: Date, default: null },
    // Image URLs (ImageKit CDN; older orders may still have local /uploads/... paths).
    photos: { type: [String], default: [] },
    // ImageKit file ids for the photos above, so they can be deleted with the order.
    photoFileIds: { type: [String], default: [] },
  },
  { timestamps: true },
);

orderSchema.index({ createdAt: -1 });
orderSchema.index({ acceptedAt: -1 });
orderSchema.plugin(toJSONPlugin);

export const Order = mongoose.model('Order', orderSchema);
