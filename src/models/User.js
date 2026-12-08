import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';

export const VEHICLE_TYPES = ['bike', 'scooter', 'car', 'auto', 'van', 'other'];
export const FUEL_TYPES = ['petrol', 'diesel', 'cng', 'electric'];

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    username: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 60 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['admin', 'staff'], default: 'staff', index: true },
    department: { type: String, trim: true, default: 'General', maxlength: 120 },
    active: { type: Boolean, default: true },
    // Staff: vehicle and working hours, entered once and reused every day.
    vehicle: {
      type: new mongoose.Schema(
        {
          startTime: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/, required: true }, // HH:mm, 24-hour
          closeTime: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/, required: true },
          vehicleType: { type: String, enum: VEHICLE_TYPES, required: true },
          fuelType: { type: String, enum: FUEL_TYPES, required: true },
        },
        { _id: false },
      ),
      default: null,
    },
  },
  { timestamps: true },
);

userSchema.methods.setPassword = async function setPassword(password) {
  this.passwordHash = await bcrypt.hash(password, 10);
};

userSchema.methods.checkPassword = function checkPassword(password) {
  return bcrypt.compare(password, this.passwordHash);
};

userSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    delete ret.passwordHash;
    return ret;
  },
});

export const User = mongoose.model('User', userSchema);
