import { Router } from 'express';
import User from '../models/User.js';
import {
  Task, TimeLog, LoginHistory, AuditLog, Announcement,
} from '../models/index.js';
import { requirePerm, requireOwner } from '../middleware/auth.js';
import { asyncH, colomboDate, monthRange } from '../utils/helpers.js';

const r = Router();

// Small personal dashboard for everyone
r.get('/dashboard', asyncH(async (req, res) => {
  const me = req.user._id;
  const month = colomboDate().slice(0, 7);
  const { start, end } = monthRange(month);
  const [byStatus, doneThisMonth, dueSoon, unreadAnnouncements, logs] = await Promise.all([
    Task.aggregate([{ $match: { assignee: me } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    Task.countDocuments({ assignee: me, approvedAt: { $gte: start, $lt: end } }),
    Task.find({ assignee: me, status: { $in: ['assigned', 'in_progress', 'revision'] } })
      .sort({ deadline: 1 }).limit(6).populate('project', 'codeName color').select('title type status deadline priority project'),
    Announcement.countDocuments({ readBy: { $ne: me } }),
    TimeLog.find({ user: me, start: { $gte: start, $lt: end } }),
  ]);
  const seconds = logs.reduce((s, l) => s + (l.end ? l.seconds : Math.round((Date.now() - l.start) / 1000)), 0);
  res.json({
    byStatus: Object.fromEntries(byStatus.map((s) => [s._id, s.n])),
    doneThisMonth,
    hoursThisMonth: +(seconds / 3600).toFixed(1),
    dueSoon,
    unreadAnnouncements,
  });
}));

// Performance analytics per person for a month
r.get('/analytics', requirePerm('analytics.view'), asyncH(async (req, res) => {
  const month = req.query.month || colomboDate().slice(0, 7);
  const { start, end } = monthRange(month);
  const [users, created, approved, logs] = await Promise.all([
    User.find({ isActive: true }).select('name role'),
    Task.find({ createdAt: { $gte: start, $lt: end } }).select('assignee type'),
    Task.find({ approvedAt: { $gte: start, $lt: end } }).select('assignee type createdAt approvedAt firstSubmittedAt deadline revisionCount'),
    TimeLog.find({ start: { $gte: start, $lt: end } }).select('user seconds start end'),
  ]);

  const people = users.map((u) => {
    const id = String(u._id);
    const done = approved.filter((t) => String(t.assignee) === id);
    const withDeadline = done.filter((t) => t.deadline);
    const onTime = withDeadline.filter((t) => (t.firstSubmittedAt || t.approvedAt) <= t.deadline).length;
    const avgH = done.length
      ? done.reduce((s, t) => s + (t.approvedAt - t.createdAt), 0) / done.length / 3600000 : 0;
    const secs = logs.filter((l) => String(l.user) === id)
      .reduce((s, l) => s + (l.end ? l.seconds : Math.round((Date.now() - l.start) / 1000)), 0);
    return {
      user: u,
      assigned: created.filter((t) => String(t.assignee) === id).length,
      completed: done.length,
      avgTurnaroundHours: +avgH.toFixed(1),
      revisionRate: done.length ? Math.round((done.filter((t) => t.revisionCount > 0).length / done.length) * 100) : 0,
      onTimeRate: withDeadline.length ? Math.round((onTime / withDeadline.length) * 100) : null,
      hoursTracked: +(secs / 3600).toFixed(1),
    };
  }).filter((p) => p.assigned || p.completed || p.hoursTracked);

  // completions per day
  const days = {};
  for (const t of approved) {
    const d = colomboDate(t.approvedAt);
    days[d] = (days[d] || 0) + 1;
  }
  const byType = {};
  for (const t of approved) byType[t.type] = (byType[t.type] || 0) + 1;

  res.json({
    month,
    totals: {
      created: created.length,
      completed: approved.length,
      hours: +(people.reduce((s, p) => s + p.hoursTracked, 0)).toFixed(1),
    },
    people: people.sort((a, b) => b.completed - a.completed),
    daily: Object.entries(days).sort().map(([date, count]) => ({ date, count })),
    byType,
  });
}));

// ================= Security (owner only) =================
r.get('/login-history', requireOwner, asyncH(async (req, res) => {
  const q = {};
  if (req.query.user) q.user = req.query.user;
  if (req.query.failed === '1') q.success = false;
  const page = Math.max(1, Number(req.query.page) || 1);
  const [items, total] = await Promise.all([
    LoginHistory.find(q).populate('user', 'name role').sort({ at: -1 }).skip((page - 1) * 50).limit(50),
    LoginHistory.countDocuments(q),
  ]);
  res.json({ items, total, page, pages: Math.ceil(total / 50) });
}));

r.get('/audit', requireOwner, asyncH(async (req, res) => {
  const q = {};
  if (req.query.user) q.user = req.query.user;
  if (req.query.action) q.action = new RegExp(`^${String(req.query.action).replace(/[^a-z_.]/gi, '')}`);
  const page = Math.max(1, Number(req.query.page) || 1);
  const [items, total] = await Promise.all([
    AuditLog.find(q).populate('user', 'name').sort({ at: -1 }).skip((page - 1) * 50).limit(50),
    AuditLog.countDocuments(q),
  ]);
  res.json({ items, total, page, pages: Math.ceil(total / 50) });
}));

export default r;
