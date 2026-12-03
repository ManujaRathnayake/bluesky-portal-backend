import mongoose from 'mongoose';
import { TASK_STATUSES, PRIORITIES, TASK_TYPES } from '../config/constants.js';

const { Schema, model } = mongoose;
const ref = (name) => ({ type: Schema.Types.ObjectId, ref: name });

const fileSchema = new Schema({
  key: String, name: String, size: Number, mime: String,
}, { _id: false });

// ---------- Project code names ----------
// Staff only ever see codeName / clientLabel. The real* fields are owner-only.
const projectSchema = new Schema({
  codeName: { type: String, required: true },
  clientLabel: { type: String, required: true },
  color: { type: String, default: '#3b82f6' },
  realName: { type: String, select: false },
  realPlatform: { type: String, select: false },
  realUrl: { type: String, select: false },
  realNotes: { type: String, select: false },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

// ---------- Tasks ----------
const commentSchema = new Schema({
  user: ref('User'), text: String, at: { type: Date, default: Date.now },
});

const taskSchema = new Schema({
  title: { type: String, required: true },
  type: { type: String, enum: Object.keys(TASK_TYPES), required: true },
  project: ref('Project'),
  description: String,
  prompt: String, // video_prompt
  instructions: String, // video_edit
  newsContent: String, // post
  sourceFiles: [fileSchema],
  assignee: ref('User'),
  createdBy: ref('User'),
  status: { type: String, enum: TASK_STATUSES, default: 'assigned', index: true },
  priority: { type: String, enum: PRIORITIES, default: 'normal' },
  deadline: Date,
  publishDate: Date,
  bonus: { type: Number, default: 0 },
  startedAt: Date,
  submittedAt: Date,
  firstSubmittedAt: Date,
  approvedAt: Date,
  publishedAt: Date,
  revisionCount: { type: Number, default: 0 },
  comments: [commentSchema],
  deadlineReminded: { type: Boolean, default: false },
}, { timestamps: true });

const submissionSchema = new Schema({
  task: { ...ref('Task'), index: true },
  user: ref('User'),
  version: Number,
  files: [fileSchema],
  title: String,
  caption: String,
  note: String,
  status: { type: String, enum: ['pending', 'approved', 'revision'], default: 'pending' },
  reviewNote: String,
  reviewedBy: ref('User'),
  reviewedAt: Date,
}, { timestamps: true });

const timeLogSchema = new Schema({
  user: { ...ref('User'), index: true },
  task: ref('Task'),
  start: { type: Date, default: Date.now },
  end: Date,
  seconds: { type: Number, default: 0 },
});

// ---------- Notifications / announcements ----------
const notificationSchema = new Schema({
  user: { ...ref('User'), index: true },
  type: String,
  title: String,
  body: String,
  link: String,
  read: { type: Boolean, default: false },
}, { timestamps: true });

const announcementSchema = new Schema({
  title: { type: String, required: true },
  body: String,
  pinned: { type: Boolean, default: false },
  createdBy: ref('User'),
  readBy: [ref('User')],
}, { timestamps: true });

// ---------- Library ----------
const templateSchema = new Schema({
  title: { type: String, required: true },
  kind: { type: String, enum: ['prompt', 'title_style', 'news_format', 'caption', 'other'], default: 'prompt' },
  taskType: String,
  content: { type: String, required: true },
  tags: [String],
  uses: { type: Number, default: 0 },
  createdBy: ref('User'),
}, { timestamps: true });

const assetSchema = new Schema({
  name: { type: String, required: true },
  category: { type: String, enum: ['logo', 'font', 'music', 'stock', 'intro_outro', 'sfx', 'other'], default: 'other' },
  description: String,
  file: fileSchema,
  uploadedBy: ref('User'),
  downloads: { type: Number, default: 0 },
}, { timestamps: true });

// ---------- HR ----------
const attendanceSchema = new Schema({
  user: ref('User'),
  date: String, // YYYY-MM-DD (Asia/Colombo)
  checkIn: Date,
  checkOut: Date,
  note: String,
});
attendanceSchema.index({ user: 1, date: 1 }, { unique: true });

const leaveSchema = new Schema({
  user: ref('User'),
  type: { type: String, enum: ['annual', 'sick', 'casual', 'unpaid', 'other'], default: 'casual' },
  from: Date,
  to: Date,
  reason: String,
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
  reviewedBy: ref('User'),
  reviewNote: String,
}, { timestamps: true });

const paymentSchema = new Schema({
  user: ref('User'),
  month: String, // YYYY-MM
  baseSalary: { type: Number, default: 0 },
  bonus: { type: Number, default: 0 },
  allowances: { type: Number, default: 0 },
  deductions: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  items: [{ task: ref('Task'), title: String, amount: Number, _id: false }],
  status: { type: String, enum: ['pending', 'paid'], default: 'pending' },
  paidAt: Date,
  note: String,
}, { timestamps: true });
paymentSchema.index({ user: 1, month: 1 }, { unique: true });

// ---------- Security ----------
const loginHistorySchema = new Schema({
  user: ref('User'),
  username: String,
  success: Boolean,
  reason: String,
  ip: String,
  userAgent: String,
  device: String,
  browser: String,
  os: String,
  location: String,
  at: { type: Date, default: Date.now, index: true },
});

const auditSchema = new Schema({
  user: ref('User'),
  action: { type: String, index: true },
  targetType: String,
  targetId: String,
  details: String,
  ip: String,
  at: { type: Date, default: Date.now, index: true },
});

export const Project = model('Project', projectSchema);
export const Task = model('Task', taskSchema);
export const Submission = model('Submission', submissionSchema);
export const TimeLog = model('TimeLog', timeLogSchema);
export const Notification = model('Notification', notificationSchema);
export const Announcement = model('Announcement', announcementSchema);
export const Template = model('Template', templateSchema);
export const Asset = model('Asset', assetSchema);
export const Attendance = model('Attendance', attendanceSchema);
export const Leave = model('Leave', leaveSchema);
export const Payment = model('Payment', paymentSchema);
export const LoginHistory = model('LoginHistory', loginHistorySchema);
export const AuditLog = model('AuditLog', auditSchema);
