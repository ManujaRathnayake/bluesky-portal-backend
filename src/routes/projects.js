import { Router } from 'express';
import { Project } from '../models/index.js';
import { requireOwner } from '../middleware/auth.js';
import { asyncH, HttpError, audit } from '../utils/helpers.js';

const r = Router();
const SECRET = '+realName +realPlatform +realUrl +realNotes';

// Staff see code names only. Real channel details are never sent to anyone but the owner.
r.get('/', asyncH(async (req, res) => {
  const q = Project.find(req.user.isOwner ? {} : { isActive: true }).sort({ codeName: 1 });
  if (req.user.isOwner) q.select(SECRET);
  res.json(await q);
}));

r.post('/', requireOwner, asyncH(async (req, res) => {
  const {
    codeName, clientLabel, color, realName, realPlatform, realUrl, realNotes,
  } = req.body;
  if (!codeName || !clientLabel) throw new HttpError(400, 'Code name and client label are required');
  const p = await Project.create({
    codeName, clientLabel, color, realName, realPlatform, realUrl, realNotes,
  });
  await audit(req, 'project.created', 'Project', p._id, codeName);
  res.status(201).json(await Project.findById(p._id).select(SECRET));
}));

r.patch('/:id', requireOwner, asyncH(async (req, res) => {
  const fields = ['codeName', 'clientLabel', 'color', 'realName', 'realPlatform', 'realUrl', 'realNotes', 'isActive'];
  const update = {};
  for (const f of fields) if (req.body[f] !== undefined) update[f] = req.body[f];
  const p = await Project.findByIdAndUpdate(req.params.id, update, { new: true }).select(SECRET);
  if (!p) throw new HttpError(404, 'Not found');
  await audit(req, 'project.updated', 'Project', p._id, p.codeName);
  res.json(p);
}));

r.delete('/:id', requireOwner, asyncH(async (req, res) => {
  const p = await Project.findByIdAndDelete(req.params.id);
  if (!p) throw new HttpError(404, 'Not found');
  await audit(req, 'project.deleted', 'Project', p._id, p.codeName);
  res.json({ ok: true });
}));

export default r;
