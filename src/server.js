import mongoose from 'mongoose';
import { createApp } from './app.js';
import { config } from './config.js';
import { seedDefaults } from './seed.js';

async function start() {
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 15000 });
  console.log(`MongoDB connected (database: ${mongoose.connection.name})`);

  await mongoose.syncIndexes();
  await seedDefaults();

  const server = createApp().listen(config.port, () => {
    console.log(`Champion Tyres API listening on http://localhost:${config.port}`);
  });

  const shutdown = async (signal) => {
    console.log(`${signal} received, shutting down…`);
    server.close();
    await mongoose.disconnect();
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((error) => {
  console.error('Failed to start server:', error.message);
  process.exit(1);
});
