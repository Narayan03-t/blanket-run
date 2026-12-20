import mongoose from 'mongoose';
import { DONATION_CATEGORIES } from './Donation.js';

export const REQUEST_URGENCIES = ['low', 'normal', 'high', 'critical'];
export const REQUEST_STATUSES = [
  'pending_approval',
  'open',
  'partially_fulfilled',
  'fulfilled',
  'rejected',
  'cancelled',
];

const requestStatusHistorySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: REQUEST_STATUSES,
      required: true,
    },
    changedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    changedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
    note: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
  },
  { _id: false }
);

const shelterRequestSchema = new mongoose.Schema(
  {
    shelter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Shelter',
      required: true,
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    category: {
      type: String,
      enum: DONATION_CATEGORIES,
      required: true,
      index: true,
    },
    quantityRequested: {
      type: Number,
      required: true,
      min: 1,
      max: 5000,
      validate: {
        validator: Number.isInteger,
        message: 'Requested quantity must be a whole number.',
      },
    },
    quantityAllocated: {
      type: Number,
      default: 0,
      min: 0,
      validate: [
        {
          validator: Number.isInteger,
          message: 'Allocated quantity must be a whole number.',
        },
        {
          validator(value) {
            return typeof this.quantityRequested !== 'number' || value <= this.quantityRequested;
          },
          message: 'Allocated quantity cannot exceed requested quantity.',
        },
      ],
    },
    quantityDelivered: {
      type: Number,
      default: 0,
      min: 0,
      validate: [
        {
          validator: Number.isInteger,
          message: 'Delivered quantity must be a whole number.',
        },
        {
          validator(value) {
            return typeof this.quantityAllocated !== 'number' || value <= this.quantityAllocated;
          },
          message: 'Delivered quantity cannot exceed allocated quantity.',
        },
      ],
    },
    urgency: {
      type: String,
      enum: REQUEST_URGENCIES,
      default: 'normal',
      required: true,
      index: true,
    },
    neededBy: {
      type: Date,
      default: undefined,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    status: {
      type: String,
      enum: REQUEST_STATUSES,
      default: 'pending_approval',
      required: true,
      index: true,
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    approvedAt: {
      type: Date,
      default: null,
    },
    rejectedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    rejectedAt: {
      type: Date,
      default: null,
    },
    rejectionReason: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    statusHistory: {
      type: [requestStatusHistorySchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

shelterRequestSchema.index({ createdAt: -1 });
shelterRequestSchema.index({ status: 1, urgency: 1, createdAt: -1 });
shelterRequestSchema.index({ shelter: 1, status: 1, createdAt: -1 });

shelterRequestSchema.methods.toResponseJSON = function toResponseJSON({
  shelterDoc = null,
  includeHistory = true,
} = {}) {
  const requested = this.quantityRequested ?? 0;
  const allocated = this.quantityAllocated ?? 0;
  const delivered = this.quantityDelivered ?? 0;
  const shelterSummary = shelterDoc
    ? {
        id: shelterDoc._id.toString(),
        name: shelterDoc.name,
        verificationStatus: shelterDoc.verificationStatus,
        isActive: shelterDoc.isActive,
      }
    : this.shelter && typeof this.shelter === 'object' && this.shelter.name
      ? {
          id: this.shelter._id.toString(),
          name: this.shelter.name,
          verificationStatus: this.shelter.verificationStatus,
          isActive: this.shelter.isActive,
        }
      : { id: this.shelter?.toString() || '' };

  return {
    id: this._id.toString(),
    shelterId: shelterSummary.id,
    shelter: shelterSummary,
    createdBy: this.createdBy?.toString() || '',
    category: this.category,
    quantityRequested: requested,
    quantityAllocated: allocated,
    quantityDelivered: delivered,
    quantityRemaining: Math.max(0, requested - allocated),
    urgency: this.urgency,
    neededBy: this.neededBy || null,
    notes: this.notes || '',
    status: this.status,
    approvedBy: this.approvedBy?.toString() || null,
    approvedAt: this.approvedAt || null,
    rejectedBy: this.rejectedBy?.toString() || null,
    rejectedAt: this.rejectedAt || null,
    rejectionReason: this.rejectionReason || '',
    ...(includeHistory
      ? {
          statusHistory: (this.statusHistory || []).map((entry) => ({
            status: entry.status,
            changedBy: entry.changedBy?.toString() || '',
            changedAt: entry.changedAt,
            note: entry.note || '',
          })),
        }
      : {}),
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export const ShelterRequest =
  mongoose.models.ShelterRequest || mongoose.model('ShelterRequest', shelterRequestSchema);
