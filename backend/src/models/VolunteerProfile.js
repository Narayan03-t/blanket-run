import mongoose from 'mongoose';

export const VOLUNTEER_VERIFICATION_STATUSES = ['pending', 'verified', 'rejected', 'suspended'];
export const VOLUNTEER_VEHICLE_TYPES = ['none', 'bicycle', 'motorbike', 'car', 'van'];

const volunteerProfileSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    phone: {
      type: String,
      trim: true,
      maxlength: 25,
      default: '',
    },
    preferredContactMethod: {
      type: String,
      enum: ['email', 'phone'],
      default: 'email',
    },
    vehicleType: {
      type: String,
      enum: VOLUNTEER_VEHICLE_TYPES,
      default: 'none',
    },
    maxItemCapacity: {
      type: Number,
      default: 20,
      min: 1,
      max: 500,
      validate: {
        validator: Number.isInteger,
        message: 'Max item capacity must be a whole number.',
      },
    },
    serviceArea: {
      type: String,
      trim: true,
      maxlength: 120,
      default: '',
    },
    availabilityNotes: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    isAvailable: {
      type: Boolean,
      default: true,
    },
    verificationStatus: {
      type: String,
      enum: VOLUNTEER_VERIFICATION_STATUSES,
      default: 'pending',
      required: true,
      index: true,
    },
    verificationNotes: {
      type: String,
      trim: true,
      maxlength: 400,
      default: '',
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

volunteerProfileSchema.index({ verificationStatus: 1, isAvailable: 1 });

volunteerProfileSchema.methods.toPrivateJSON = function toPrivateJSON() {
  const userObj =
    this.user && typeof this.user === 'object' && this.user.email
      ? {
          id: this.user._id.toString(),
          name: this.user.name,
          email: this.user.email,
          role: this.user.role,
        }
      : { id: this.user?.toString() || '' };

  return {
    id: this._id.toString(),
    userId: userObj.id,
    user: userObj,
    phone: this.phone || '',
    preferredContactMethod: this.preferredContactMethod,
    vehicleType: this.vehicleType,
    maxItemCapacity: this.maxItemCapacity,
    serviceArea: this.serviceArea || '',
    availabilityNotes: this.availabilityNotes || '',
    isAvailable: this.isAvailable,
    verificationStatus: this.verificationStatus,
    verificationNotes: this.verificationNotes || '',
    verifiedBy: this.verifiedBy?.toString() || null,
    verifiedAt: this.verifiedAt || null,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

volunteerProfileSchema.methods.toPublicSummaryJSON = function toPublicSummaryJSON() {
  const userName =
    this.user && typeof this.user === 'object' && this.user.name ? this.user.name : 'Volunteer';

  return {
    id: this._id.toString(),
    userId: this.user?._id?.toString() || this.user?.toString() || '',
    name: userName,
    vehicleType: this.vehicleType,
    maxItemCapacity: this.maxItemCapacity,
    serviceArea: this.serviceArea || '',
    verificationStatus: this.verificationStatus,
    isAvailable: this.isAvailable,
  };
};

export const VolunteerProfile =
  mongoose.models.VolunteerProfile ||
  mongoose.model('VolunteerProfile', volunteerProfileSchema);
