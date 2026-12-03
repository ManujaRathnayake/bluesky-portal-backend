import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { HttpError } from '../utils/helpers.js';

export function signToken(user) {
  return jwt.sign(
    { id: user._id, tv: user.tokenVersion },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES || '7d' },
  );
}

export async function requireAuth(req, res, next) {
  try {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : null;
    if (!token) throw new HttpError(401, 'Not logged in');
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(payload.id);
    if (!user) throw new HttpError(401, 'User not found');
    if (!user.isActive) throw new HttpError(403, 'Your account is disabled. Contact the admin.');
    if (payload.tv !== user.tokenVersion) throw new HttpError(401, 'Session ended. Please log in again.');
    req.user = user;
    // update "last seen" at most once a minute
    if (!user.lastSeen || Date.now() - user.lastSeen.getTime() > 60_000) {
      User.updateOne({ _id: user._id }, { lastSeen: new Date() }).catch(() => {});
    }
    next();
  } catch (e) {
    if (e instanceof HttpError) return next(e);
    next(new HttpError(401, 'Session expired. Please log in again.'));
  }
}

export const requirePerm = (...perms) => (req, res, next) => {
  if (req.user.isOwner || perms.some((p) => req.user.permissions.includes(p))) return next();
  next(new HttpError(403, 'You do not have permission for this'));
};

export const requireOwner = (req, res, next) => {
  if (req.user.isOwner) return next();
  next(new HttpError(403, 'Owner only'));
};
