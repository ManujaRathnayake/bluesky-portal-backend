import nodemailer from 'nodemailer';
import { AuditLog, Notification } from '../models/index.js';
import User from '../models/User.js';

export const asyncH = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function ipOf(req) {
  const fwd = req.headers['x-forwarded-for'];
  return (fwd ? String(fwd).split(',')[0] : req.socket?.remoteAddress || '').trim();
}

// Small user-agent parser (no extra dependency).
export function parseUA(ua = '') {
  let browser = 'Unknown';
  if (/Edg\//.test(ua)) browser = 'Edge';
  else if (/OPR\//.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser/.test(ua)) browser = 'Samsung Internet';
  else if (/Chrome\//.test(ua)) browser = 'Chrome';
  else if (/Firefox\//.test(ua)) browser = 'Firefox';
  else if (/Safari\//.test(ua)) browser = 'Safari';

  let os = 'Unknown';
  if (/Windows NT/.test(ua)) os = 'Windows';
  else if (/Android/.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS';
  else if (/Mac OS X/.test(ua)) os = 'macOS';
  else if (/Linux/.test(ua)) os = 'Linux';

  const device = /Mobi|Android|iPhone/.test(ua) ? 'Mobile' : /iPad|Tablet/.test(ua) ? 'Tablet' : 'Desktop';
  return { browser, os, device };
}

export async function lookupLocation(ip) {
  if (process.env.GEO_LOOKUP === 'off' || !ip || ip === '::1' || ip.startsWith('127.') || ip.startsWith('::ffff:127.')) return '';
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 2500);
    const r = await fetch(`https://ipapi.co/${encodeURIComponent(ip)}/json/`, { signal: ctrl.signal });
    clearTimeout(t);
    const j = await r.json();
    return [j.city, j.region, j.country_name].filter(Boolean).join(', ');
  } catch {
    return '';
  }
}

// Sri Lanka date helpers
export function colomboDate(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(d); // YYYY-MM-DD
}
export function monthRange(month) { // 'YYYY-MM' in Asia/Colombo
  const [y, m] = month.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1) - 5.5 * 3600 * 1000);
  const end = new Date(Date.UTC(y, m, 1) - 5.5 * 3600 * 1000);
  return { start, end };
}

export async function audit(req, action, targetType = '', targetId = '', details = '') {
  try {
    await AuditLog.create({
      user: req.user?._id, action, targetType, targetId: targetId ? String(targetId) : '', details, ip: ipOf(req),
    });
  } catch (e) { console.error('audit failed', e.message); }
}

// ---------- Notifications (in-app + optional email) ----------
let transporter;
function mailer() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 465),
      secure: Number(process.env.SMTP_PORT || 465) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  return transporter;
}

export async function notify(userIds, { type = 'info', title, body = '', link = '' }) {
  const ids = [...new Set((Array.isArray(userIds) ? userIds : [userIds]).filter(Boolean).map(String))];
  if (!ids.length) return;
  await Notification.insertMany(ids.map((user) => ({ user, type, title, body, link })));

  const m = mailer();
  if (!m) return;
  const users = await User.find({ _id: { $in: ids } }).select('email name profile.personalEmail');
  const base = (process.env.CLIENT_URL || '').split(',')[0];
  for (const u of users) {
    const to = u.email || u.profile?.personalEmail;
    if (!to) continue;
    m.sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER,
      to,
      subject: `[Bluesky Portal] ${title}`,
      html: `<p>Hi ${u.name},</p><p><b>${title}</b></p><p>${body}</p>${link ? `<p><a href="${base}${link}">Open in portal</a></p>` : ''}`,
    }).catch((e) => console.error('mail failed', e.message));
  }
}

export async function usersWith(perm) {
  const users = await User.find({ isActive: true, $or: [{ isOwner: true }, { permissions: perm }] }).select('_id');
  return users.map((u) => u._id);
}
