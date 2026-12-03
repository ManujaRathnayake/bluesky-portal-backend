import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const profileSchema = new mongoose.Schema({
  fullName: String,
  preferredName: String,
  dob: Date,
  gender: String,
  nic: String,
  phone: String,
  whatsapp: String,
  personalEmail: String,
  address: String,
  emergencyName: String,
  emergencyRelation: String,
  emergencyPhone: String,
  bankName: String,
  bankBranch: String,
  bankAccountName: String,
  bankAccountNo: String,
  avatarKey: String,
  bio: String,
}, { _id: false });

const userSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true, lowercase: true, trim: true },
  name: { type: String, required: true, trim: true },
  email: { type: String, trim: true, lowercase: true },
  password: { type: String, required: true, select: false },
  role: { type: String, required: true },
  isOwner: { type: Boolean, default: false },
  permissions: [{ type: String }],
  isActive: { type: Boolean, default: true },
  tokenVersion: { type: Number, default: 0 }, // bump to force logout everywhere
  twoFactorEnabled: { type: Boolean, default: false },
  twoFactorSecret: { type: String, select: false },
  profileCompleted: { type: Boolean, default: false },
  welcomeSeen: { type: Boolean, default: false },
  profile: { type: profileSchema, default: {} },
  baseSalary: { type: Number, default: 0 },
  lastSeen: Date,
  joinedAt: { type: Date, default: Date.now },
}, { timestamps: true });

userSchema.pre('save', async function hash(next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 10);
  next();
});

userSchema.methods.checkPassword = function check(pw) {
  return bcrypt.compare(pw, this.password);
};

userSchema.methods.can = function can(perm) {
  return this.isOwner || this.permissions.includes(perm);
};

userSchema.methods.toSafeJSON = function toSafeJSON() {
  const o = this.toObject();
  delete o.password;
  delete o.twoFactorSecret;
  delete o.tokenVersion;
  return o;
};

export default mongoose.model('User', userSchema);
