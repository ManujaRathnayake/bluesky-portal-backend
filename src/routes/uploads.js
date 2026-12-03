import { Router } from 'express';
import { makeKey, presignUpload, presignDownload } from '../config/b2.js';
import { Task, Submission, Asset } from '../models/index.js';
import { asyncH, HttpError, audit } from '../utils/helpers.js';

const r = Router();

const FOLDERS = {
  submissions: { perms: ['tasks.submit'], maxMB: 5000 },
  'task-sources': { perms: ['tasks.create'], maxMB: 5000 },
  assets: { perms: ['assets.manage'], maxMB: 2000 },
  avatars: { perms: [], maxMB: 10 },
};

// Step 1: browser asks for a signed URL, Step 2: browser PUTs the file straight to B2.
r.post('/presign', asyncH(async (req, res) => {
  const { folder, fileName, contentType, size } = req.body;
  const cfg = FOLDERS[folder];
  if (!cfg) throw new HttpError(400, 'Invalid folder');
  if (cfg.perms.length && !cfg.perms.some((p) => req.user.can(p))) throw new HttpError(403, 'No permission to upload here');
  if (Number(size) > cfg.maxMB * 1024 * 1024) throw new HttpError(400, `File too large (max ${cfg.maxMB} MB)`);
  const key = makeKey(folder, fileName);
  const url = await presignUpload(key, contentType || 'application/octet-stream');
  res.json({ key, url });
}));

async function canAccess(user, key) {
  if (key.startsWith('avatars/')) return { ok: true };
  if (key.startsWith('assets/')) {
    const a = await Asset.findOne({ 'file.key': key });
    return { ok: !!a && user.can('assets.view'), asset: a };
  }
  let task = await Task.findOne({ 'sourceFiles.key': key });
  if (!task) {
    const sub = await Submission.findOne({ 'files.key': key });
    if (sub) task = await Task.findById(sub.task);
  }
  if (!task) return { ok: false };
  const mine = String(task.assignee) === String(user._id) || String(task.createdBy) === String(user._id);
  return { ok: mine || user.can('tasks.view_all') || user.can('tasks.review'), task };
}

r.get('/url', asyncH(async (req, res) => {
  const key = String(req.query.key || '');
  const download = req.query.download === '1';
  if (!key) throw new HttpError(400, 'key required');
  const { ok, asset, task } = await canAccess(req.user, key);
  if (!ok) throw new HttpError(403, 'No access to this file');
  const url = await presignDownload(key, req.query.name, !download);
  if (download) {
    if (asset) await Asset.updateOne({ _id: asset._id }, { $inc: { downloads: 1 } });
    await audit(req, 'file.download', asset ? 'Asset' : 'Task', asset?._id || task?._id, req.query.name || key);
  }
  res.json({ url });
}));

export default r;
