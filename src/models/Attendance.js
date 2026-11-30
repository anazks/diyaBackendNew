import mongoose from 'mongoose';
import { toJSONPlugin } from './plugins.js';

const attendanceSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }, // YYYY-MM-DD in APP_TIMEZONE
    checkIn: { type: Date, required: true },
    checkOut: { type: Date, default: null },
    codeVerified: { type: Boolean, default: false }, // checked in with the admin's daily code
    // Vehicle odometer readings entered by the staff member (km).
    startKm: { type: Number, min: 0, default: null },
    endKm: { type: Number, min: 0, default: null },
  },
  { timestamps: true },
);

attendanceSchema.index({ employee: 1, date: 1 }, { unique: true });
attendanceSchema.index({ date: 1 });
attendanceSchema.plugin(toJSONPlugin);

/** Km driven on this day, or 0 until both readings are in. */
export function distanceOf(record) {
  const { startKm, endKm } = record;
  if (startKm == null || endKm == null || endKm < startKm) return 0;
  return endKm - startKm;
}

export const Attendance = mongoose.model('Attendance', attendanceSchema);
