import { Router } from 'express';
import User from '../models/User.js';
import {
  Attendance, Leave, Payment, Task,
} from '../models/index.js';
import { requirePerm } from '../middleware/auth.js';
import {
  asyncH, HttpError, colomboDate, monthRange, audit, notify, usersWith,
} from '../utils/helpers.js';

const r = Router();

// ================= Attendance =================
r.get('/attendance/today', asyncH(async (req, res) => {
  res.json(await Attendance.findOne({ user: req.user._id, date: colomboDate() }));
}));

r.post('/attendance/check-in', asyncH(async (req, res) => {
  const date = colomboDate();
  const existing = await Attendance.findOne({ user: req.user._id, date });
  if (existing) throw new HttpError(400, 'Already checked in today');
  const a = await Attendance.create({
    user: req.user._id, date, checkIn: new Date(), note: req.body.note,
  });
  await audit(req, 'attendance.check_in', 'Attendance', a._id);
  res.json(a);
}));

r.post('/attendance/check-out', asyncH(async (req, res) => {
  const a = await Attendance.findOne({ user: req.user._id, date: colomboDate() });
  if (!a) throw new HttpError(400, 'You have not checked in today');
  if (a.checkOut) throw new HttpError(400, 'Already checked out');
  a.checkOut = new Date();
  await a.save();
  await audit(req, 'attendance.check_out', 'Attendance', a._id);
  res.json(a);
}));

// ?month=YYYY-MM&user=id
r.get('/attendance', asyncH(async (req, res) => {
  const month = req.query.month || colomboDate().slice(0, 7);
  const q = { date: { $regex: `^${month.replace(/[^0-9-]/g, '')}` } };
  if (req.user.can('attendance.manage')) {
    if (req.query.user) q.user = req.query.user;
  } else {
    q.user = req.user._id;
  }
  res.json(await Attendance.find(q).populate('user', 'name role').sort({ date: -1 }));
}));

// ================= Leave =================
r.get('/leaves', asyncH(async (req, res) => {
  const q = req.user.can('leaves.approve') && req.query.all === '1' ? {} : { user: req.user._id };
  if (req.query.status) q.status = req.query.status;
  res.json(await Leave.find(q).populate('user reviewedBy', 'name role').sort({ createdAt: -1 }).limit(300));
}));

r.post('/leaves', asyncH(async (req, res) => {
  const {
    type, from, to, reason,
  } = req.body;
  if (!from || !to || !reason) throw new HttpError(400, 'From, to and reason are required');
  if (new Date(to) < new Date(from)) throw new HttpError(400, '"To" date must be after "from" date');
  const l = await Leave.create({
    user: req.user._id, type, from, to, reason,
  });
  const approvers = (await usersWith('leaves.approve')).filter((id) => String(id) !== String(req.user._id));
  await notify(approvers, {
    type: 'leave', title: `Leave request: ${req.user.name}`, body: `${type} • ${from} → ${to}: ${reason}`, link: '/leaves',
  });
  res.status(201).json(l);
}));

r.post('/leaves/:id/decide', requirePerm('leaves.approve'), asyncH(async (req, res) => {
  const { status, note } = req.body;
  if (!['approved', 'rejected'].includes(status)) throw new HttpError(400, 'Invalid status');
  const l = await Leave.findById(req.params.id);
  if (!l) throw new HttpError(404, 'Not found');
  l.status = status;
  l.reviewNote = note;
  l.reviewedBy = req.user._id;
  await l.save();
  await notify(l.user, {
    type: 'leave', title: `Your leave was ${status}`, body: note || '', link: '/leaves',
  });
  await audit(req, `leave.${status}`, 'Leave', l._id);
  res.json(l);
}));

r.delete('/leaves/:id', asyncH(async (req, res) => {
  const l = await Leave.findOne({ _id: req.params.id, user: req.user._id, status: 'pending' });
  if (!l) throw new HttpError(404, 'Only your pending requests can be cancelled');
  await l.deleteOne();
  res.json({ ok: true });
}));

// ================= Payroll =================
r.get('/payroll/mine', requirePerm('payroll.view_own', 'payroll.manage'), asyncH(async (req, res) => {
  res.json(await Payment.find({ user: req.user._id }).sort({ month: -1 }));
}));

r.get('/payroll', requirePerm('payroll.manage'), asyncH(async (req, res) => {
  const month = req.query.month || colomboDate().slice(0, 7);
  res.json(await Payment.find({ month }).populate('user', 'name role'));
}));

// Build (or rebuild) the month: base salary + bonus of every task approved in that month
r.post('/payroll/generate', requirePerm('payroll.manage'), asyncH(async (req, res) => {
  const month = req.body.month || colomboDate().slice(0, 7);
  const { start, end } = monthRange(month);
  const users = await User.find({ isActive: true });
  const tasks = await Task.find({ approvedAt: { $gte: start, $lt: end }, bonus: { $gt: 0 } });
  for (const u of users) {
    const mine = tasks.filter((t) => String(t.assignee) === String(u._id));
    const items = mine.map((t) => ({ task: t._id, title: t.title, amount: t.bonus }));
    const bonus = items.reduce((s, i) => s + i.amount, 0);
    const existing = await Payment.findOne({ user: u._id, month });
    if (existing?.status === 'paid') continue; // never touch paid slips
    const doc = existing || new Payment({ user: u._id, month });
    doc.baseSalary = u.baseSalary || 0;
    doc.bonus = bonus;
    doc.items = items;
    doc.total = doc.baseSalary + doc.bonus + (doc.allowances || 0) - (doc.deductions || 0);
    if (doc.total > 0 || existing) await doc.save();
  }
  await audit(req, 'payroll.generated', 'Payment', '', month);
  res.json(await Payment.find({ month }).populate('user', 'name role'));
}));

r.patch('/payroll/:id', requirePerm('payroll.manage'), asyncH(async (req, res) => {
  const p = await Payment.findById(req.params.id);
  if (!p) throw new HttpError(404, 'Not found');
  for (const f of ['allowances', 'deductions', 'note', 'baseSalary', 'bonus']) {
    if (req.body[f] !== undefined) p[f] = f === 'note' ? req.body[f] : Number(req.body[f]) || 0;
  }
  if (req.body.status) {
    p.status = req.body.status;
    p.paidAt = req.body.status === 'paid' ? new Date() : undefined;
    if (req.body.status === 'paid') {
      await notify(p.user, {
        type: 'payment', title: `Salary for ${p.month} has been paid`, body: `Total: Rs. ${p.total.toLocaleString()}`, link: '/payroll',
      });
    }
  }
  p.total = p.baseSalary + p.bonus + p.allowances - p.deductions;
  await p.save();
  await audit(req, 'payroll.updated', 'Payment', p._id, `${p.month} ${p.status}`);
  res.json(await p.populate('user', 'name role'));
}));

export default r;
