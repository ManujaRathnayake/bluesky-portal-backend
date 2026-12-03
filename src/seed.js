// Creates the first accounts. Run once:  npm run seed
// Safe to run again: existing usernames are skipped.
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from './config/db.js';
import User from './models/User.js';
import { Project, Template } from './models/index.js';
import { ROLES } from './config/constants.js';

// Easy starter passwords — change any of them later from Admin › Staff › Reset password.
const STAFF = [
  {
    username: 'manuja', name: 'Manuja Rathnayake', role: 'Founder & CEO', password: 'manuja123', isOwner: true,
  },
  {
    username: 'dhanuji', name: 'Dhanuji Rathnayake', role: 'General Manager', password: 'dhanuji123',
  },
  {
    username: 'imasha', name: 'Imasha Welivita', role: 'Manager', password: 'imasha123',
  },
  {
    username: 'hiruka', name: 'Hiruka Gunathilaka', role: 'Assistant Manager (Project)', password: 'hiruka123',
  },
  {
    username: 'chamodhya', name: 'Chamodhya Gunawardhana', role: 'Model', password: 'chamodhya123',
  },
];

await connectDB();

for (const s of STAFF) {
  if (await User.exists({ username: s.username })) {
    console.log(`skip  ${s.username} (exists)`);
    continue;
  }
  await User.create({ ...s, permissions: ROLES[s.role] || [] });
  console.log(`added ${s.username} / ${s.password}  (${s.role})`);
}

if (!(await Project.exists({}))) {
  await Project.create([
    { codeName: 'Project Falcon', clientLabel: 'Client A (UK)', color: '#3b82f6' },
    { codeName: 'Project Orchid', clientLabel: 'Client B (Australia)', color: '#ec4899' },
  ]);
  console.log('added 2 sample project code names (edit real channel details in Admin › Projects)');
}

if (!(await Template.exists({}))) {
  const owner = await User.findOne({ isOwner: true });
  await Template.create([
    {
      title: 'Cinematic AI video – base prompt',
      kind: 'prompt',
      taskType: 'video_prompt',
      content: 'Cinematic 4K shot of [SUBJECT], golden hour lighting, shallow depth of field, slow dolly-in, realistic textures, 24fps, 9:16 vertical.',
      tags: ['cinematic', 'vertical'],
      createdBy: owner?._id,
    },
    {
      title: 'News post – title style',
      kind: 'title_style',
      taskType: 'post',
      content: 'Short, max 10 words. Start with the key fact. No clickbait. Example: "Colombo Port City opens new tech park today"',
      tags: ['news'],
      createdBy: owner?._id,
    },
  ]);
  console.log('added 2 sample templates');
}

await mongoose.disconnect();
console.log('done');
