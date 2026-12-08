import { Router } from 'express';
import { requireRole } from '../middleware/auth.js';
import { User } from '../models/User.js';
import { assertObjectId, badRequest, compact, conflict, notFound, text } from '../utils/http.js';

const router = Router();
router.use(requireRole('admin'));

/** GET /api/users?role=staff&includeInactive=true */
router.get('/', async (req, res) => {
  const filter = {};
  if (req.query.role) filter.role = req.query.role;
  if (req.query.includeInactive !== 'true') filter.active = true;
  const users = await User.find(filter).sort({ createdAt: -1 });
  res.json({ users });
});

/** POST /api/users  { name, username, password, department?, role? } */
router.post('/', async (req, res) => {
  const name = text(req.body, 'name', { required: true, max: 120 });
  const username = text(req.body, 'username', { required: true, max: 60 }).toLowerCase();
  const password = req.body.password;
  if (typeof password !== 'string' || password.length < 4) throw badRequest('password must be at least 4 characters');
  const role = req.body.role === 'admin' ? 'admin' : 'staff';

  if (await User.exists({ username })) throw conflict('Username already in use');

  const user = new User({
    name,
    username,
    role,
    department: text(req.body, 'department', { max: 120 }) || 'General',
  });
  await user.setPassword(password);
  await user.save();
  res.status(201).json({ user });
});

/** PATCH /api/users/:id  { name?, username?, department?, role?, active?, password? } */
router.patch('/:id', async (req, res) => {
  assertObjectId(req.params.id);
  const user = await User.findById(req.params.id);
  if (!user) throw notFound('User not found');

  const username = text(req.body, 'username', { max: 60 })?.toLowerCase();
  if (username && username !== user.username && (await User.exists({ username, _id: { $ne: user._id } }))) {
    throw conflict('Username already in use');
  }

  const updates = compact({
    name: text(req.body, 'name', { max: 120 }),
    username,
    department: text(req.body, 'department', { max: 120 }),
    role: ['admin', 'staff'].includes(req.body.role) ? req.body.role : undefined,
    active: typeof req.body.active === 'boolean' ? req.body.active : undefined,
  });

  const isSelf = user.id === req.user.id;
  if (isSelf && (updates.role === 'staff' || updates.active === false)) {
    throw badRequest('You cannot remove your own admin access');
  }

  Object.assign(user, updates);
  if (req.body.password !== undefined) {
    if (typeof req.body.password !== 'string' || req.body.password.length < 4) {
      throw badRequest('password must be at least 4 characters');
    }
    await user.setPassword(req.body.password);
  }
  await user.save();
  res.json({ user });
});

/** DELETE /api/users/:id — deactivates the account (history is kept). */
router.delete('/:id', async (req, res) => {
  assertObjectId(req.params.id);
  if (req.params.id === req.user.id) throw badRequest('You cannot deactivate your own account');
  const user = await User.findByIdAndUpdate(req.params.id, { active: false }, { returnDocument: 'after' });
  if (!user) throw notFound('User not found');
  res.json({ user });
});

export default router;
