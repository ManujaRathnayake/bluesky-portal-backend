import { Router } from 'express';
import { Template, Asset } from '../models/index.js';
import { requirePerm } from '../middleware/auth.js';
import { deleteObject } from '../config/b2.js';
import { asyncH, HttpError, audit } from '../utils/helpers.js';

const r = Router();
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ================= Prompt & template library =================
r.get('/templates', requirePerm('templates.use', 'templates.manage'), asyncH(async (req, res) => {
  const q = {};
  if (req.query.kind) q.kind = req.query.kind;
  if (req.query.taskType) q.taskType = req.query.taskType;
  if (req.query.search) {
    const rx = new RegExp(esc(req.query.search), 'i');
    q.$or = [{ title: rx }, { content: rx }, { tags: rx }];
  }
  res.json(await Template.find(q).populate('createdBy', 'name').sort({ uses: -1, createdAt: -1 }));
}));

r.post('/templates', requirePerm('templates.manage'), asyncH(async (req, res) => {
  const {
    title, kind, taskType, content, tags,
  } = req.body;
  if (!title || !content) throw new HttpError(400, 'Title and content are required');
  const t = await Template.create({
    title, kind, taskType, content, tags: Array.isArray(tags) ? tags : String(tags || '').split(',').map((s) => s.trim()).filter(Boolean), createdBy: req.user._id,
  });
  await audit(req, 'template.created', 'Template', t._id, title);
  res.status(201).json(t);
}));

r.patch('/templates/:id', requirePerm('templates.manage'), asyncH(async (req, res) => {
  const update = {};
  for (const f of ['title', 'kind', 'taskType', 'content']) if (req.body[f] !== undefined) update[f] = req.body[f];
  if (req.body.tags !== undefined) {
    update.tags = Array.isArray(req.body.tags) ? req.body.tags : String(req.body.tags).split(',').map((s) => s.trim()).filter(Boolean);
  }
  const t = await Template.findByIdAndUpdate(req.params.id, update, { new: true });
  if (!t) throw new HttpError(404, 'Not found');
  res.json(t);
}));

r.post('/templates/:id/use', asyncH(async (req, res) => {
  await Template.updateOne({ _id: req.params.id }, { $inc: { uses: 1 } });
  res.json({ ok: true });
}));

r.delete('/templates/:id', requirePerm('templates.manage'), asyncH(async (req, res) => {
  const t = await Template.findByIdAndDelete(req.params.id);
  if (!t) throw new HttpError(404, 'Not found');
  await audit(req, 'template.deleted', 'Template', t._id, t.title);
  res.json({ ok: true });
}));

// ================= Asset library (brand kit) =================
r.get('/assets', requirePerm('assets.view', 'assets.manage'), asyncH(async (req, res) => {
  const q = {};
  if (req.query.category) q.category = req.query.category;
  if (req.query.search) q.name = new RegExp(esc(req.query.search), 'i');
  res.json(await Asset.find(q).populate('uploadedBy', 'name').sort({ createdAt: -1 }));
}));

r.post('/assets', requirePerm('assets.manage'), asyncH(async (req, res) => {
  const {
    name, category, description, file,
  } = req.body;
  if (!name || !file?.key) throw new HttpError(400, 'Name and file are required');
  if (!String(file.key).startsWith('assets/')) throw new HttpError(400, 'Invalid file');
  const a = await Asset.create({
    name, category, description, file, uploadedBy: req.user._id,
  });
  await audit(req, 'asset.uploaded', 'Asset', a._id, name);
  res.status(201).json(a);
}));

r.delete('/assets/:id', requirePerm('assets.manage'), asyncH(async (req, res) => {
  const a = await Asset.findByIdAndDelete(req.params.id);
  if (!a) throw new HttpError(404, 'Not found');
  if (a.file?.key) await deleteObject(a.file.key);
  await audit(req, 'asset.deleted', 'Asset', a._id, a.name);
  res.json({ ok: true });
}));

export default r;
