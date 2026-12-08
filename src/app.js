import path from 'node:path';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import morgan from 'morgan';
import { config } from './config.js';
import { authenticate } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import attendanceRouter from './routes/attendance.js';
import authRouter from './routes/auth.js';
import collectionsRouter from './routes/collections.js';
import dashboardRouter from './routes/dashboard.js';
import fuelRouter from './routes/fuel.js';
import imagesRouter, { imagekitAuthRouter } from './routes/images.js';
import ordersRouter from './routes/orders.js';
import shopsRouter from './routes/shops.js';
import { manufacturersRouter, tyresRouter } from './routes/tyres.js';
import usersRouter from './routes/users.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({
    origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(',').map((origin) => origin.trim()),
  }));
  app.use(express.json({ limit: '1mb' }));
  if (process.env.NODE_ENV !== 'test') app.use(morgan('dev'));

  // Uploaded order photos (file names are random, so URLs are not guessable).
  app.use('/uploads', express.static(path.resolve(config.uploadDir), { maxAge: '7d' }));

  app.get('/health', (_req, res) => {
    const states = ['disconnected', 'connected', 'connecting', 'disconnecting'];
    res.json({ ok: true, db: states[mongoose.connection.readyState] ?? 'unknown', time: new Date().toISOString() });
  });

  app.use('/api/auth', authRouter);

  // Everything below requires a signed-in user.
  app.use('/api', authenticate);
  app.use('/api/users', usersRouter);
  app.use('/api/attendance', attendanceRouter);
  app.use('/api/shops', shopsRouter);
  app.use('/api/manufacturers', manufacturersRouter);
  app.use('/api/tyres', tyresRouter);
  app.use('/api/orders', ordersRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/fuel', fuelRouter);
  app.use('/api/collections', collectionsRouter);
  app.use('/api/imagekit', imagekitAuthRouter);
  app.use('/api/images', imagesRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
