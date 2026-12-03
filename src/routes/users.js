import { Router } from 'express';
import User from '../models/User.js';
import { requireOwner } from '../middleware/auth.js';
import { PERMISSIONS, ROLES } from '../config/constants.js';
import { asyncH, HttpError, audit } from '../utils/helpers.js';

const r = Router();

const PUBLIC_FIELDS = 'name username role profile.avatarKey profile.preferredName isActive lastSeen isOwner';

r.get('/meta', (req, res) => res.json({ permissions: PERMISSIONS, roles: Object.keys(ROLES), roleDefaults: ROLES }));

// Basic list (for assigning tasks, directory). Owner gets everything.
r.get('/', asyncH(async (req, res) => {
  const q = req.user.isOwner ? User.find() : User.find({ isActive: true }).select(PUBLIC_FIELDS);
  res.json(await q.sort({ isOwner: -1, createdAt: 1 }));
}));

// Own profile small edits
r.patch('/me/profile', asyncH(async (req, res) => {
  const editable = ['preferredName', 'phone', 'whatsapp', 'personalEmail', 'address', 'bio', 'avatarKey'];
  for (const f of editable) if (req.body[f] !== undefined) req.user.profile[f] = req.body[f];
  await req.user.save();
  res.json({ user: req.user.toSafeJSON() });
}));

// ---------- Owner only below ----------
r.get('/:id', requireOwner, asyncH(async (req, res) => {
  const u = await User.findById(req.params.id);
  if (!u) throw new HttpError(404, 'Not found');
  res.json(u.toSafeJSON());
}));

r.post('/', requireOwner, asyncH(async (req, res) => {
  const {
    username, name, role, password, email, baseSalary, permissions,
  } = req.body;
  if (!username || !name || !role || !password) throw new HttpError(400, 'username, name, role and password are required');
  if (await User.exists({ username: String(username).toLowerCase() })) throw new HttpError(400, 'Username already taken');
  const u = await User.create({
    username,
    name,
    role,
    password,
    email,
    baseSalary: Number(baseSalary) || 0,
    permissions: Array.isArray(permissions) ? permissions : (ROLES[role] || []),
  });
  await audit(req, 'user.created', 'User', u._id, `${u.name} (${u.role})`);
  res.status(201).json(u.toSafeJSON());
}));

r.patch('/:id', requireOwner, asyncH(async (req, res) => {
  const u = await User.findById(req.params.id);
  if (!u) throw new HttpError(404, 'Not found');
  const changes = [];
  for (const f of ['name', 'role', 'email', 'baseSalary', 'isActive', 'permissions']) {
    if (req.body[f] !== undefined) { u[f] = req.body[f]; changes.push(f); }
  }
  if (req.body.profile) {
    for (const [k, v] of Object.entries(req.body.profile)) u.profile[k] = v;
    changes.push('profile');
  }
  if (u.isOwner && req.body.isActive === false) throw new HttpError(400, 'You cannot disable the owner account');
  if (req.body.isActive === false) u.tokenVersion += 1; // disabled users are logged out immediately
  await u.save();
  await audit(req, 'user.updated', 'User', u._id, `${u.name}: ${changes.join(', ')}`);
  res.json(u.toSafeJSON());
}));

r.post('/:id/password', requireOwner, asyncH(async (req, res) => {
  const pw = String(req.body.password || '');
  if (pw.length < 4) throw new HttpError(400, 'Password must be at least 4 characters');
  const u = await User.findById(req.params.id).select('+password');
  if (!u) throw new HttpError(404, 'Not found');
  u.password = pw;
  if (req.body.logoutEverywhere) u.tokenVersion += 1;
  await u.save();
  await audit(req, 'user.password_reset', 'User', u._id, u.name);
  res.json({ ok: true });
}));

r.post('/:id/force-logout', requireOwner, asyncH(async (req, res) => {
  const u = await User.findByIdAndUpdate(req.params.id, { $inc: { tokenVersion: 1 } }, { new: true });
  if (!u) throw new HttpError(404, 'Not found');
  await audit(req, 'user.force_logout', 'User', u._id, u.name);
  res.json({ ok: true });
}));

r.post('/:id/reset-onboarding', requireOwner, asyncH(async (req, res) => {
  const u = await User.findByIdAndUpdate(req.params.id, { profileCompleted: false, welcomeSeen: false }, { new: true });
  if (!u) throw new HttpError(404, 'Not found');
  await audit(req, 'user.reset_onboarding', 'User', u._id, u.name);
  res.json(u.toSafeJSON());
}));

r.delete('/:id', requireOwner, asyncH(async (req, res) => {
  const u = await User.findById(req.params.id);
  if (!u) throw new HttpError(404, 'Not found');
  if (u.isOwner) throw new HttpError(400, 'Owner cannot be deleted');
  await u.deleteOne();
  await audit(req, 'user.deleted', 'User', u._id, u.name);
  res.json({ ok: true });
}));

export default r;
