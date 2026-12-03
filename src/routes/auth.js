import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticator } from 'otplib';
import QRCode from 'qrcode';
import User from '../models/User.js';
import { LoginHistory } from '../models/index.js';
import { requireAuth, signToken } from '../middleware/auth.js';
import {
  asyncH, HttpError, ipOf, parseUA, lookupLocation, audit, notify,
} from '../utils/helpers.js';

const r = Router();

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false });

async function recordLogin(req, user, username, success, reason = '') {
  const ua = req.headers['user-agent'] || '';
  const ip = ipOf(req);
  const doc = await LoginHistory.create({
    user: user?._id, username, success, reason, ip, userAgent: ua, ...parseUA(ua),
  });
  // location lookup in background so login stays fast
  lookupLocation(ip).then((location) => {
    if (location) LoginHistory.updateOne({ _id: doc._id }, { location }).catch(() => {});
  });
  return doc;
}

r.post('/login', loginLimiter, asyncH(async (req, res) => {
  const username = String(req.body.username || '').toLowerCase().trim();
  const password = String(req.body.password || '');
  const code = req.body.code ? String(req.body.code).replace(/\s/g, '') : '';

  const user = await User.findOne({ username }).select('+password +twoFactorSecret');
  if (!user || !(await user.checkPassword(password))) {
    await recordLogin(req, user, username, false, 'Wrong username or password');
    throw new HttpError(401, 'Wrong username or password');
  }
  if (!user.isActive) {
    await recordLogin(req, user, username, false, 'Account disabled');
    throw new HttpError(403, 'Your account is disabled. Contact the admin.');
  }
  if (user.twoFactorEnabled) {
    if (!code) return res.json({ needs2FA: true });
    if (!authenticator.check(code, user.twoFactorSecret)) {
      await recordLogin(req, user, username, false, 'Wrong 2FA code');
      throw new HttpError(401, 'Wrong 2FA code');
    }
  }

  const prev = await LoginHistory.findOne({ user: user._id, success: true }).sort({ at: -1 });
  const entry = await recordLogin(req, user, username, true);

  // Owner gets a heads-up when someone logs in from a new device/browser
  if (prev && (prev.browser !== entry.browser || prev.os !== entry.os) && !user.isOwner) {
    const owners = await User.find({ isOwner: true }).select('_id');
    notify(owners.map((o) => o._id), {
      type: 'security',
      title: `New device login: ${user.name}`,
      body: `${entry.browser} on ${entry.os} (${entry.device}) from IP ${entry.ip}`,
      link: '/admin/login-history',
    }).catch(() => {});
  }

  user.lastSeen = new Date();
  await user.save();
  res.json({ token: signToken(user), user: user.toSafeJSON() });
}));

r.get('/me', requireAuth, (req, res) => res.json({ user: req.user.toSafeJSON() }));

// First-time personal details (only once; after that admin edits)
r.post('/onboarding', requireAuth, asyncH(async (req, res) => {
  const allowed = [
    'fullName', 'preferredName', 'dob', 'gender', 'nic', 'phone', 'whatsapp', 'personalEmail',
    'address', 'emergencyName', 'emergencyRelation', 'emergencyPhone', 'bankName', 'bankBranch',
    'bankAccountName', 'bankAccountNo', 'bio',
  ];
  const required = ['fullName', 'dob', 'nic', 'phone', 'address', 'emergencyName', 'emergencyPhone'];
  for (const f of required) if (!req.body[f]) throw new HttpError(400, `${f} is required`);

  const u = req.user;
  if (u.profileCompleted && !u.isOwner) throw new HttpError(400, 'Profile already completed');
  for (const f of allowed) if (req.body[f] !== undefined) u.profile[f] = req.body[f];
  if (req.body.avatarKey) u.profile.avatarKey = req.body.avatarKey;
  u.profileCompleted = true;
  await u.save();
  await audit(req, 'profile.completed', 'User', u._id);
  res.json({ user: u.toSafeJSON() });
}));

r.post('/welcome-seen', requireAuth, asyncH(async (req, res) => {
  req.user.welcomeSeen = true;
  await req.user.save();
  res.json({ ok: true });
}));

r.post('/change-password', requireAuth, asyncH(async (req, res) => {
  const { current, next: nextPw } = req.body;
  if (!nextPw || String(nextPw).length < 4) throw new HttpError(400, 'New password must be at least 4 characters');
  const u = await User.findById(req.user._id).select('+password');
  if (!(await u.checkPassword(String(current || '')))) throw new HttpError(400, 'Current password is wrong');
  u.password = String(nextPw);
  await u.save();
  await audit(req, 'password.changed_self', 'User', u._id);
  res.json({ ok: true });
}));

// ---------- 2FA (any user can enable; owner strongly recommended) ----------
r.post('/2fa/setup', requireAuth, asyncH(async (req, res) => {
  const secret = authenticator.generateSecret();
  const u = await User.findById(req.user._id).select('+twoFactorSecret');
  u.twoFactorSecret = secret;
  await u.save();
  const otpauth = authenticator.keyuri(u.username, 'Bluesky Networks Portal', secret);
  res.json({ qr: await QRCode.toDataURL(otpauth), secret });
}));

r.post('/2fa/enable', requireAuth, asyncH(async (req, res) => {
  const u = await User.findById(req.user._id).select('+twoFactorSecret');
  if (!u.twoFactorSecret || !authenticator.check(String(req.body.code || ''), u.twoFactorSecret)) {
    throw new HttpError(400, 'Wrong code, try again');
  }
  u.twoFactorEnabled = true;
  await u.save();
  await audit(req, '2fa.enabled', 'User', u._id);
  res.json({ ok: true });
}));

r.post('/2fa/disable', requireAuth, asyncH(async (req, res) => {
  const u = await User.findById(req.user._id).select('+twoFactorSecret +password');
  if (!(await u.checkPassword(String(req.body.password || '')))) throw new HttpError(400, 'Password is wrong');
  u.twoFactorEnabled = false;
  u.twoFactorSecret = undefined;
  await u.save();
  await audit(req, '2fa.disabled', 'User', u._id);
  res.json({ ok: true });
}));

export default r;
