import dotenv from 'dotenv';

dotenv.config({ quiet: true });

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable ${name}. Copy .env.example to .env and fill it in.`);
  }
  return value;
}

export const config = {
  port: Number(process.env.PORT) || 4000,
  mongoUri: required('MONGODB_URI'),
  jwtSecret: required('JWT_SECRET'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  // Secret for daily staff check-in codes (falls back to JWT_SECRET). Changing it changes every code.
  checkinCodeSecret: process.env.CHECKIN_CODE_SECRET || required('JWT_SECRET'),
  corsOrigin: process.env.CORS_ORIGIN || '*',
  timezone: process.env.APP_TIMEZONE || Intl.DateTimeFormat().resolvedOptions().timeZone,
  seedAdmin: {
    username: (process.env.SEED_ADMIN_USERNAME || 'admin').toLowerCase(),
    password: process.env.SEED_ADMIN_PASSWORD || 'admin',
  },
  uploadDir: process.env.UPLOAD_DIR || 'uploads',
  // ImageKit (image storage + CDN). Only the server ever sees the private key.
  imagekit: {
    publicKey: process.env.IMAGEKIT_PUBLIC_KEY || '',
    privateKey: process.env.IMAGEKIT_PRIVATE_KEY || '',
    urlEndpoint: process.env.IMAGEKIT_URL_ENDPOINT || 'https://ik.imagekit.io/fvhqwdo06',
  },
  // Fuel allowance: 1 litre of petrol for every this many km driven in a week.
  kmPerLitre: Number(process.env.FUEL_KM_PER_LITRE) || 40,
};
