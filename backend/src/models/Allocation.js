import mongoose from 'mongoose';
import { DONATION_CATEGORIES } from './Donation.js';

export const ALLOCATION_FULFILLMENT_MODES = ['volunteer_pickup', 'donor_dropoff'];
export const ALLOCATION_STATUSES = ['active', 'in_transit', 'completed', 'cancelled'];

const allocationStatusHistorySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ALLOCATION_STATUSES,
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

const allocationSchema = new mongoose.Schema(
  {
    donation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Donation',
      required: true,
      index: true,
    },
    shelterRequest: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ShelterRequest',
      required: true,
      index: true,
    },
    shelter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Shelter',
      required: true,
      index: true,
    },
    category: {
      type: String,
      enum: DONATION_CATEGORIES,
      required: true,
      index: true,
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: 'Allocation quantity must be a whole number.',
      },
    },
    fulfillmentMode: {
      type: String,
      enum: ALLOCATION_FULFILLMENT_MODES,
      required: true,
    },
    allocatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    status: {
      type: String,
      enum: ALLOCATION_STATUSES,
      default: 'active',
      required: true,
      index: true,
    },
    cancelledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    cancellationReason: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    statusHistory: {
      type: [allocationStatusHistorySchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

allocationSchema.index({ createdAt: -1 });
allocationSchema.index({ donation: 1, status: 1 });
allocationSchema.index({ shelterRequest: 1, status: 1 });

allocationSchema.methods.toResponseJSON = function toResponseJSON({ includeHistory = true } = {}) {
  const donationObj =
    this.donation && typeof this.donation === 'object' && this.donation.donorName
      ? {
          id: this.donation._id.toString(),
          donorName: this.donation.donorName,
          category: this.donation.category,
          quantity: this.donation.quantity,
          allocatedQuantity: this.donation.allocatedQuantity ?? 0,
          status: this.donation.status,
        }
      : { id: this.donation?.toString() || '' };

  const requestObj =
    this.shelterRequest && typeof this.shelterRequest === 'object' && this.shelterRequest.category
      ? {
          id: this.shelterRequest._id.toString(),
          category: this.shelterRequest.category,
          quantityRequested: this.shelterRequest.quantityRequested,
          quantityAllocated: this.shelterRequest.quantityAllocated ?? 0,
          urgency: this.shelterRequest.urgency,
          status: this.shelterRequest.status,
        }
      : { id: this.shelterRequest?.toString() || '' };

  const shelterObj =
    this.shelter && typeof this.shelter === 'object' && this.shelter.name
      ? {
          id: this.shelter._id.toString(),
          name: this.shelter.name,
          verificationStatus: this.shelter.verificationStatus,
        }
      : { id: this.shelter?.toString() || '' };

  return {
    id: this._id.toString(),
    donationId: donationObj.id,
    donation: donationObj,
    shelterRequestId: requestObj.id,
    shelterRequest: requestObj,
    shelterId: shelterObj.id,
    shelter: shelterObj,
    category: this.category,
    quantity: this.quantity,
    fulfillmentMode: this.fulfillmentMode,
    allocatedBy: this.allocatedBy?.toString() || '',
    status: this.status,
    cancelledBy: this.cancelledBy?.toString() || null,
    cancelledAt: this.cancelledAt || null,
    cancellationReason: this.cancellationReason || '',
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

export const Allocation =
  mongoose.models.Allocation || mongoose.model('Allocation', allocationSchema);
