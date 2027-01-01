const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      enum: ['self_tracker', 'reviewer', 'admin'],
      default: 'self_tracker',
    },
    refreshTokenHash: {
      type: String,
      default: null,
      select: false,
    },
  },
  {
    collection: 'users',
    timestamps: true,
    strict: 'throw',
  },
);

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
