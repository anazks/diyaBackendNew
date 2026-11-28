import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate, signToken } from '../middleware/auth.js';
import { User } from '../models/User.js';
import { HttpError, badRequest, text } from '../utils/http.js';

const router = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Try again in a few minutes.' },
});

/**
 * POST /api/auth/login  { username, password }
 * One login for everyone: the user's role in the response tells the app
 * whether to open the admin or the staff home screen.
 */
router.post('/login', loginLimiter, async (req, res) => {
  const username = text(req.body, 'username', { required: true, max: 60 }).toLowerCase();
  const password = req.body.password;
  if (typeof password !== 'string' || !password) throw badRequest('password is required');

  const user = await User.findOne({ username }).select('+passwordHash');
  const valid = user && user.active && (await user.checkPassword(password));
  if (!valid) throw new HttpError(401, 'Incorrect username or password');

  res.json({ token: signToken(user), user });
});

/** GET /api/auth/me — current user from the token. */
router.get('/me', authenticate, (req, res) => {
  res.json({ user: req.user });
});

/** POST /api/auth/change-password  { currentPassword, newPassword } */
router.post('/change-password', authenticate, async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (typeof newPassword !== 'string' || newPassword.length < 4) {
    throw badRequest('newPassword must be at least 4 characters');
  }
  const user = await User.findById(req.user.id).select('+passwordHash');
  if (!(await user.checkPassword(String(currentPassword || '')))) {
    throw new HttpError(401, 'Current password is incorrect');
  }
  await user.setPassword(newPassword);
  await user.save();
  res.json({ ok: true });
});

export default router;
