import mongoose from 'mongoose';
import { toJSONPlugin } from './plugins.js';

const attendanceSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }, // YYYY-MM-DD in APP_TIMEZONE
    checkIn: { type: Date, required: true },
    checkOut: { type: Date, default: null },
    codeVerified: { type: Boolean, default: false }, // checked in with the admin's daily code
  },
  { timestamps: true },
);

attendanceSchema.index({ employee: 1, date: 1 }, { unique: true });
attendanceSchema.index({ date: 1 });
attendanceSchema.plugin(toJSONPlugin);

export const Attendance = mongoose.model('Attendance', attendanceSchema);
