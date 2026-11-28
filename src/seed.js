import { config } from './config.js';
import { Manufacturer } from './models/Tyre.js';
import { User } from './models/User.js';

const DEFAULT_MANUFACTURERS = ['MRF', 'Apollo'];

/** First-run setup: create the default admin and manufacturers if they do not exist yet. */
export async function seedDefaults() {
  if (!(await User.exists({ role: 'admin' }))) {
    const admin = new User({ name: 'Admin', username: config.seedAdmin.username, role: 'admin', department: 'Management' });
    await admin.setPassword(config.seedAdmin.password);
    await admin.save();
    console.log(`Created default admin "${config.seedAdmin.username}". Change its password after first sign-in.`);
  }

  if ((await Manufacturer.estimatedDocumentCount()) === 0) {
    await Manufacturer.insertMany(DEFAULT_MANUFACTURERS.map((name) => ({ name })));
    console.log(`Added default manufacturers: ${DEFAULT_MANUFACTURERS.join(', ')}`);
  }
}
