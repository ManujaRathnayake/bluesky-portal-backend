import { Router } from 'express';
import User from '../models/User.js';
import { Notification, Announcement } from '../models/index.js';
import { requirePerm } from '../middleware/auth.js';
import {
  asyncH, HttpError, audit, notify,
} from '../utils/helpers.js';

const r = Router();

// ================= Notifications =================
r.get('/notifications', asyncH(async (req, res) => {
  const [items, unread] = await Promise.all([
    Notification.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(50),
    Notification.countDocuments({ user: req.user._id, read: false }),
  ]);
  res.json({ items, unread });
}));

r.post('/notifications/read', asyncH(async (req, res) => {
  const q = { user: req.user._id };
  if (req.body.id) q._id = req.body.id;
  await Notification.updateMany(q, { read: true });
  res.json({ ok: true });
}));

// ================= Announcements =================
r.get('/announcements', asyncH(async (req, res) => {
  const list = await Announcement.find().populate('createdBy', 'name role').sort({ pinned: -1, createdAt: -1 }).limit(100);
  res.json(list.map((a) => ({ ...a.toObject(), isRead: a.readBy.some((id) => String(id) === String(req.user._id)), readCount: a.readBy.length })));
}));

r.post('/announcements', requirePerm('announcements.post'), asyncH(async (req, res) => {
  const { title, body, pinned } = req.body;
  if (!title) throw new HttpError(400, 'Title is required');
  const a = await Announcement.create({
    title, body, pinned: !!pinned, createdBy: req.user._id, readBy: [req.user._id],
  });
  const everyone = await User.find({ isActive: true, _id: { $ne: req.user._id } }).select('_id');
  await notify(everyone.map((u) => u._id), {
    type: 'announcement', title: `📢 ${title}`, body: (body || '').slice(0, 140), link: '/announcements',
  });
  await audit(req, 'announcement.posted', 'Announcement', a._id, title);
  res.status(201).json(a);
}));

r.post('/announcements/:id/read', asyncH(async (req, res) => {
  await Announcement.updateOne({ _id: req.params.id }, { $addToSet: { readBy: req.user._id } });
  res.json({ ok: true });
}));

r.patch('/announcements/:id', requirePerm('announcements.post'), asyncH(async (req, res) => {
  const update = {};
  for (const f of ['title', 'body', 'pinned']) if (req.body[f] !== undefined) update[f] = req.body[f];
  const a = await Announcement.findByIdAndUpdate(req.params.id, update, { new: true });
  if (!a) throw new HttpError(404, 'Not found');
  res.json(a);
}));

r.delete('/announcements/:id', requirePerm('announcements.post'), asyncH(async (req, res) => {
  await Announcement.findByIdAndDelete(req.params.id);
  await audit(req, 'announcement.deleted', 'Announcement', req.params.id);
  res.json({ ok: true });
}));

export default r;
