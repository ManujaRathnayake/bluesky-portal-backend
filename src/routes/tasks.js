import { Router } from 'express';
import { Task, Submission, TimeLog } from '../models/index.js';
import { requirePerm } from '../middleware/auth.js';
import { TASK_STATUSES, TASK_TYPES } from '../config/constants.js';
import {
  asyncH, HttpError, audit, notify, usersWith,
} from '../utils/helpers.js';

const r = Router();

const POP = [
  { path: 'assignee', select: 'name role profile.avatarKey' },
  { path: 'createdBy', select: 'name role' },
  { path: 'project', select: 'codeName clientLabel color' },
];

function isMine(task, user) {
  const id = String(user._id);
  return String(task.assignee?._id || task.assignee) === id || String(task.createdBy?._id || task.createdBy) === id;
}
function canSee(task, user) {
  return isMine(task, user) || user.can('tasks.view_all') || user.can('tasks.review');
}
async function load(id, user) {
  const t = await Task.findById(id).populate(POP).populate('comments.user', 'name');
  if (!t) throw new HttpError(404, 'Task not found');
  if (!canSee(t, user)) throw new HttpError(403, 'Not your task');
  return t;
}
async function stopTimers(userId, taskId) {
  const q = { user: userId, end: null };
  if (taskId) q.task = taskId;
  const open = await TimeLog.find(q);
  for (const l of open) {
    l.end = new Date();
    l.seconds = Math.round((l.end - l.start) / 1000);
    await l.save();
  }
}

r.get('/meta', (req, res) => res.json({ types: TASK_TYPES, statuses: TASK_STATUSES }));

r.get('/', asyncH(async (req, res) => {
  const {
    status, type, assignee, project, from, to, mine,
  } = req.query;
  const q = {};
  if (!(req.user.can('tasks.view_all') || req.user.can('tasks.review')) || mine === '1') {
    q.$or = [{ assignee: req.user._id }, { createdBy: req.user._id }];
  }
  if (status) q.status = { $in: String(status).split(',') };
  if (type) q.type = type;
  if (assignee) q.assignee = assignee;
  if (project) q.project = project;
  if (from || to) {
    q.publishDate = {};
    if (from) q.publishDate.$gte = new Date(from);
    if (to) q.publishDate.$lt = new Date(to);
  }
  const tasks = await Task.find(q).populate(POP).select('-comments').sort({ createdAt: -1 }).limit(1000);
  res.json(tasks);
}));

r.get('/:id', asyncH(async (req, res) => {
  const task = await load(req.params.id, req.user);
  const submissions = await Submission.find({ task: task._id }).populate('user reviewedBy', 'name').sort({ version: -1 });
  const logs = await TimeLog.find({ task: task._id }).populate('user', 'name');
  const totalSeconds = logs.reduce((s, l) => s + (l.end ? l.seconds : Math.round((Date.now() - l.start) / 1000)), 0);
  res.json({
    task, submissions, totalSeconds, activeTimers: logs.filter((l) => !l.end),
  });
}));

r.post('/', requirePerm('tasks.create'), asyncH(async (req, res) => {
  const b = req.body;
  if (!b.title || !b.type) throw new HttpError(400, 'Title and type are required');
  const task = await Task.create({
    title: b.title,
    type: b.type,
    project: b.project || undefined,
    description: b.description,
    prompt: b.prompt,
    instructions: b.instructions,
    newsContent: b.newsContent,
    sourceFiles: b.sourceFiles || [],
    assignee: b.assignee || undefined,
    createdBy: req.user._id,
    priority: b.priority || 'normal',
    deadline: b.deadline || undefined,
    publishDate: b.publishDate || undefined,
    bonus: Number(b.bonus) || 0,
  });
  if (task.assignee) {
    await notify(task.assignee, {
      type: 'task', title: `New task: ${task.title}`, body: `${TASK_TYPES[task.type]} • priority ${task.priority}`, link: `/tasks/${task._id}`,
    });
  }
  await audit(req, 'task.created', 'Task', task._id, task.title);
  res.status(201).json(await Task.findById(task._id).populate(POP));
}));

r.patch('/:id', asyncH(async (req, res) => {
  const task = await load(req.params.id, req.user);
  const isCreator = String(task.createdBy?._id) === String(req.user._id);
  if (!(req.user.isOwner || (isCreator && req.user.can('tasks.create')) || req.user.can('tasks.review'))) {
    throw new HttpError(403, 'Cannot edit this task');
  }
  const prevAssignee = String(task.assignee?._id || '');
  const fields = ['title', 'type', 'project', 'description', 'prompt', 'instructions', 'newsContent',
    'sourceFiles', 'assignee', 'priority', 'deadline', 'publishDate', 'bonus'];
  for (const f of fields) if (req.body[f] !== undefined) task[f] = req.body[f] === '' ? undefined : req.body[f];
  if (req.body.deadline !== undefined) task.deadlineReminded = false;
  await task.save();
  if (task.assignee && String(task.assignee._id || task.assignee) !== prevAssignee) {
    await notify(task.assignee._id || task.assignee, {
      type: 'task', title: `Task assigned to you: ${task.title}`, link: `/tasks/${task._id}`,
    });
  }
  await audit(req, 'task.updated', 'Task', task._id, task.title);
  res.json(await Task.findById(task._id).populate(POP));
}));

// Kanban drag & drop
r.post('/:id/status', asyncH(async (req, res) => {
  const task = await load(req.params.id, req.user);
  const { status } = req.body;
  if (!TASK_STATUSES.includes(status)) throw new HttpError(400, 'Invalid status');
  const reviewer = req.user.can('tasks.review');
  const assignee = String(task.assignee?._id) === String(req.user._id);
  const workerMoves = { assigned: ['in_progress'], in_progress: ['assigned'], revision: ['in_progress'] };
  const allowed = reviewer || (assignee && workerMoves[task.status]?.includes(status));
  if (!allowed) throw new HttpError(403, 'Use Submit / Review for this step');

  task.status = status;
  if (status === 'in_progress' && !task.startedAt) task.startedAt = new Date();
  if (status === 'approved' && !task.approvedAt) task.approvedAt = new Date();
  if (status === 'published') task.publishedAt = new Date();
  await task.save();
  await audit(req, 'task.status', 'Task', task._id, `${task.title} → ${status}`);
  res.json(await Task.findById(task._id).populate(POP));
}));

r.post('/:id/comments', asyncH(async (req, res) => {
  const task = await load(req.params.id, req.user);
  const text = String(req.body.text || '').trim();
  if (!text) throw new HttpError(400, 'Empty comment');
  task.comments.push({ user: req.user._id, text });
  await task.save();
  const others = [task.assignee?._id, task.createdBy?._id].filter((id) => id && String(id) !== String(req.user._id));
  await notify(others, {
    type: 'comment', title: `${req.user.name} commented on "${task.title}"`, body: text.slice(0, 140), link: `/tasks/${task._id}`,
  });
  res.json((await load(task._id, req.user)).comments);
}));

// Worker sends the finished video / post back
r.post('/:id/submit', requirePerm('tasks.submit'), asyncH(async (req, res) => {
  const task = await load(req.params.id, req.user);
  if (String(task.assignee?._id) !== String(req.user._id) && !req.user.isOwner) throw new HttpError(403, 'Only the assignee can submit');
  if (['approved', 'published'].includes(task.status)) throw new HttpError(400, 'Task already approved');
  const { files = [], title, caption, note } = req.body;
  if (!files.length && !title) throw new HttpError(400, 'Attach at least one file');
  if (task.type === 'post' && !title) throw new HttpError(400, 'Post title is required');

  const last = await Submission.findOne({ task: task._id }).sort({ version: -1 });
  const sub = await Submission.create({
    task: task._id, user: req.user._id, version: (last?.version || 0) + 1, files, title, caption, note,
  });
  task.status = 'submitted';
  task.submittedAt = new Date();
  if (!task.firstSubmittedAt) task.firstSubmittedAt = task.submittedAt;
  await task.save();
  await stopTimers(req.user._id, task._id);

  const reviewers = new Set([String(task.createdBy?._id || ''), ...(await usersWith('tasks.review')).map(String)]);
  reviewers.delete(String(req.user._id));
  reviewers.delete('');
  await notify([...reviewers], {
    type: 'submission', title: `${req.user.name} submitted v${sub.version}: ${task.title}`, body: note || '', link: `/tasks/${task._id}`,
  });
  await audit(req, 'task.submitted', 'Task', task._id, `${task.title} v${sub.version}`);
  res.status(201).json(sub);
}));

r.post('/:id/review', requirePerm('tasks.review'), asyncH(async (req, res) => {
  const task = await load(req.params.id, req.user);
  const { decision, note } = req.body;
  if (!['approve', 'revision'].includes(decision)) throw new HttpError(400, 'Invalid decision');
  const sub = await Submission.findOne({ task: task._id }).sort({ version: -1 });
  if (!sub) throw new HttpError(400, 'Nothing submitted yet');
  if (decision === 'revision' && !note) throw new HttpError(400, 'Tell them what to fix');

  sub.status = decision === 'approve' ? 'approved' : 'revision';
  sub.reviewNote = note;
  sub.reviewedBy = req.user._id;
  sub.reviewedAt = new Date();
  await sub.save();

  if (decision === 'approve') {
    task.status = 'approved';
    task.approvedAt = new Date();
  } else {
    task.status = 'revision';
    task.revisionCount += 1;
  }
  await task.save();
  await notify(task.assignee?._id, {
    type: decision === 'approve' ? 'approved' : 'revision',
    title: decision === 'approve' ? `Approved: ${task.title} 🎉` : `Revision needed: ${task.title}`,
    body: note || '',
    link: `/tasks/${task._id}`,
  });
  await audit(req, `task.${decision}`, 'Task', task._id, `${task.title} v${sub.version}`);
  res.json({ task, submission: sub });
}));

r.delete('/:id', asyncH(async (req, res) => {
  const task = await load(req.params.id, req.user);
  const isCreator = String(task.createdBy?._id) === String(req.user._id);
  if (!(req.user.isOwner || (isCreator && req.user.can('tasks.create')))) throw new HttpError(403, 'Cannot delete');
  await Submission.deleteMany({ task: task._id });
  await TimeLog.deleteMany({ task: task._id });
  await task.deleteOne();
  await audit(req, 'task.deleted', 'Task', task._id, task.title);
  res.json({ ok: true });
}));

export { stopTimers };
export default r;
