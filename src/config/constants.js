// Every permission the owner can switch on/off per user from the Admin panel.
export const PERMISSIONS = {
  'tasks.view_all': 'See every task (not only own)',
  'tasks.create': 'Create & assign tasks',
  'tasks.review': 'Review submissions (approve / request revision)',
  'tasks.submit': 'Submit work (videos / posts)',
  'calendar.view': 'View content calendar',
  'templates.use': 'Use prompt & template library',
  'templates.manage': 'Add / edit templates',
  'assets.view': 'View & download asset library',
  'assets.manage': 'Upload / delete assets',
  'attendance.manage': 'See everyone\'s attendance',
  'leaves.approve': 'Approve / reject leave requests',
  'payroll.view_own': 'See own payments',
  'payroll.manage': 'Manage salaries & payroll',
  'analytics.view': 'View performance analytics',
  'announcements.post': 'Post announcements',
  'activity.view': 'View live activity of staff',
};

export const ALL_PERMISSIONS = Object.keys(PERMISSIONS);

const BASE_STAFF = [
  'tasks.submit', 'calendar.view', 'templates.use', 'assets.view', 'payroll.view_own',
];

// Default permission set given when a user is created with this role.
// The owner can change them any time afterwards.
export const ROLES = {
  'Founder & CEO': ALL_PERMISSIONS,
  'General Manager': [
    ...BASE_STAFF, 'tasks.view_all', 'tasks.create', 'tasks.review', 'templates.manage',
    'assets.manage', 'attendance.manage', 'leaves.approve', 'analytics.view',
    'announcements.post', 'activity.view',
  ],
  Manager: [
    ...BASE_STAFF, 'tasks.view_all', 'tasks.create', 'tasks.review', 'templates.manage',
    'assets.manage', 'attendance.manage', 'leaves.approve', 'analytics.view',
    'announcements.post', 'activity.view',
  ],
  'Assistant Manager (Project)': [
    ...BASE_STAFF, 'tasks.view_all', 'tasks.create', 'tasks.review', 'templates.manage',
    'activity.view',
  ],
  Model: [...BASE_STAFF],
  Editor: [...BASE_STAFF],
  'Graphic Designer': [...BASE_STAFF],
  SEO: [...BASE_STAFF],
  'Script Writer': [...BASE_STAFF, 'templates.manage'],
  'Customer Center Agent': ['calendar.view', 'payroll.view_own'],
};

export const TASK_TYPES = {
  video_prompt: 'AI Video (Prompt)',
  video_edit: 'Video Editing',
  post: 'Social Post (FB / Insta)',
};

export const TASK_STATUSES = ['assigned', 'in_progress', 'submitted', 'revision', 'approved', 'published'];
export const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
