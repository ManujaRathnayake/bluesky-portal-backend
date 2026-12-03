import { Router } from 'express';
import User from '../models/User.js';
import { Task, TimeLog, Attendance } from '../models/index.js';
import { requirePerm } from '../middleware/auth.js';
import { asyncH, HttpError, colomboDate, audit } from '../utils/helpers.js';
import { stopTimers } from './tasks.js';

const r = Router();

r.get('/timer', asyncH(async (req, res) => {
  const log = await TimeLog.findOne({ user: req.user._id, end: null }).populate('task', 'title type status');
  res.json(log);
}));

r.post('/timer/start', asyncH(async (req, res) => {
  const task = await Task.findById(req.body.taskId);
  if (!task) throw new HttpError(404, 'Task not found');
  if (String(task.assignee) !== String(req.user._id)) throw new HttpError(403, 'You can only time your own tasks');
  if (['submitted', 'approved', 'published'].includes(task.status)) throw new HttpError(400, 'This task is not open for work');
  await stopTimers(req.user._id); // only one running timer per person
  const log = await TimeLog.create({ user: req.user._id, task: task._id });
  if (task.status === 'assigned' || task.status === 'revision') {
    task.status = 'in_progress';
    if (!task.startedAt) task.startedAt = new Date();
    await task.save();
  }
  await audit(req, 'timer.start', 'Task', task._id, task.title);
  res.json(await log.populate('task', 'title type status'));
}));

r.post('/timer/stop', asyncH(async (req, res) => {
  await stopTimers(req.user._id);
  res.json({ ok: true });
}));

// Owner / managers: who is doing what right now
r.get('/live', requirePerm('activity.view'), asyncH(async (req, res) => {
  const users = await User.find({ isActive: true }).select('name role lastSeen profile.avatarKey isOwner');
  const today = colomboDate();
  const [logs, att, open] = await Promise.all([
    TimeLog.find({ end: null }).populate({ path: 'task', select: 'title type status deadline project', populate: { path: 'project', select: 'codeName' } }),
    Attendance.find({ date: today }),
    Task.aggregate([
      { $match: { status: { $in: ['assigned', 'in_progress', 'revision', 'submitted'] } } },
      { $group: { _id: '$assignee', count: { $sum: 1 } } },
    ]),
  ]);
  const startOfDay = new Date(`${today}T00:00:00+05:30`);
  const todayLogs = await TimeLog.find({ start: { $gte: startOfDay } });

  const rows = users.map((u) => {
    const id = String(u._id);
    const active = logs.find((l) => String(l.user) === id);
    const a = att.find((x) => String(x.user) === id);
    const secondsToday = todayLogs.filter((l) => String(l.user) === id)
      .reduce((s, l) => s + (l.end ? l.seconds : Math.round((Date.now() - l.start) / 1000)), 0);
    const online = u.lastSeen && Date.now() - u.lastSeen.getTime() < 3 * 60 * 1000;
    return {
      user: u,
      online: !!online,
      working: active ? { task: active.task, since: active.start } : null,
      attendance: a ? { checkIn: a.checkIn, checkOut: a.checkOut } : null,
      openTasks: open.find((o) => String(o._id) === id)?.count || 0,
      secondsToday,
    };
  });
  res.json(rows);
}));

export default r;
