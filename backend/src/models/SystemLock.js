import mongoose from 'mongoose';

const systemLockSchema = new mongoose.Schema(
  {
    _id: {
      type: String,
      required: true,
    },
    owner: {
      type: String,
      default: null,
    },
    expiresAt: {
      type: Date,
      required: true,
      default: () => new Date(0),
    },
  },
  {
    versionKey: false,
  }
);

export const SystemLock =
  mongoose.models.SystemLock || mongoose.model('SystemLock', systemLockSchema);
