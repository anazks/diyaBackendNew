import { config } from './config.js';
import { Tyre } from './models/Tyre.js';
import { User } from './models/User.js';

/** First-run setup: create the default admin if it does not exist yet. */
export async function seedDefaults() {
  if (!(await User.exists({ role: 'admin' }))) {
    const admin = new User({ name: 'Admin', username: config.seedAdmin.username, role: 'admin', department: 'Management' });
    await admin.setPassword(config.seedAdmin.password);
    await admin.save();
    console.log(`Created default admin "${config.seedAdmin.username}". Change its password after first sign-in.`);
  }

  // Tyres are unique per manufacturer + size + pattern; this drops the older manufacturer + size index.
  await Tyre.syncIndexes();
}
