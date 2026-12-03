import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { connectDB } from './config/db.js';
import { requireAuth } from './middleware/auth.js';
import { Task } from './models/index.js';
import { notify } from './utils/helpers.js';

import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import projectRoutes from './routes/projects.js';
import taskRoutes from './routes/tasks.js';
import uploadRoutes from './routes/uploads.js';
import activityRoutes from './routes/activity.js';
import hrRoutes from './routes/hr.js';
import libraryRoutes from './routes/library.js';
import commsRoutes from './routes/comms.js';
import insightRoutes from './routes/insights.js';

const app = express();
app.set('trust proxy', 1); // Render sits behind a proxy (needed for real IPs + rate limit)

const origins = (process.env.CLIENT_URL || 'http://localhost:5173').split(',').map((s) => s.trim());
app.use(helmet());
app.use(cors({
  origin: (origin, cb) => {
    if (!origin || origins.includes(origin) || /^http:\/\/localhost:\d+$/.test(origin)) return cb(null, true);
    cb(new Error('Not allowed by CORS'));
  },
}));
app.use(express.json({ limit: '2mb' }));

app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date() }));

app.use('/api/auth', authRoutes);
app.use('/api/users', requireAuth, userRoutes);
app.use('/api/projects', requireAuth, projectRoutes);
app.use('/api/tasks', requireAuth, taskRoutes);
app.use('/api/uploads', requireAuth, uploadRoutes);
app.use('/api/activity', requireAuth, activityRoutes);
app.use('/api', requireAuth, hrRoutes, libraryRoutes, commsRoutes, insightRoutes);

app.use((req, res) => res.status(404).json({ message: 'Not found' }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || (err.name === 'ValidationError' || err.name === 'CastError' ? 400 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ message: status >= 500 ? 'Server error' : err.message });
});

// Deadline reminders: every 15 minutes, warn assignees of tasks due within 24h
async function deadlineSweep() {
  try {
    const soon = new Date(Date.now() + 24 * 3600 * 1000);
    const tasks = await Task.find({
      deadline: { $lte: soon },
      deadlineReminded: false,
      status: { $in: ['assigned', 'in_progress', 'revision'] },
      assignee: { $ne: null },
    });
    for (const t of tasks) {
      const overdue = t.deadline < new Date();
      await notify(t.assignee, {
        type: 'deadline',
        title: overdue ? `Overdue: ${t.title}` : `Due soon: ${t.title}`,
        body: `Deadline ${t.deadline.toLocaleString('en-GB', { timeZone: 'Asia/Colombo' })}`,
        link: `/tasks/${t._id}`,
      });
      t.deadlineReminded = true;
      await t.save();
    }
  } catch (e) { console.error('deadline sweep', e.message); }
}

const PORT = process.env.PORT || 5000;
connectDB().then(() => {
  app.listen(PORT, () => console.log(`Bluesky Portal API on :${PORT}`));
  deadlineSweep();
  setInterval(deadlineSweep, 15 * 60 * 1000);
}).catch((e) => {
  console.error(e);
  process.exit(1);
});
