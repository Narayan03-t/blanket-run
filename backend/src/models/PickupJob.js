import mongoose from 'mongoose';

export const PICKUP_JOB_STATUSES = [
  'open',
  'accepted',
  'assigned',
  'en_route_pickup',
  'picked_up',
  'cancelled',
];

const pickupStatusHistorySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: PICKUP_JOB_STATUSES,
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

const pickupJobSchema = new mongoose.Schema(
  {
    allocation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Allocation',
      required: true,
      unique: true,
      index: true,
    },
    donation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Donation',
      required: true,
      index: true,
    },
    shelter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Shelter',
      required: true,
      index: true,
    },
    assignedVolunteer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    pickupZone: {
      type: String,
      trim: true,
      maxlength: 120,
      default: 'Local pickup area',
    },
    scheduledWindow: {
      start: { type: Date, default: undefined },
      end: { type: Date, default: undefined },
    },
    status: {
      type: String,
      enum: PICKUP_JOB_STATUSES,
      default: 'open',
      required: true,
      index: true,
    },
    acceptedAt: {
      type: Date,
      default: null,
    },
    pickedUpAt: {
      type: Date,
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
    version: {
      type: Number,
      default: 0,
      required: true,
    },
    statusHistory: {
      type: [pickupStatusHistorySchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

pickupJobSchema.index({ status: 1, createdAt: -1 });
pickupJobSchema.index({ assignedVolunteer: 1, status: 1 });

pickupJobSchema.methods.toJSONForUser = function toJSONForUser({
  includePrivatePickupDetails = false,
  includeHistory = false,
} = {}) {
  const allocationObj =
    this.allocation && typeof this.allocation === 'object' && this.allocation.quantity
      ? {
          id: this.allocation._id.toString(),
          category: this.allocation.category,
          quantity: this.allocation.quantity,
          fulfillmentMode: this.allocation.fulfillmentMode,
          status: this.allocation.status,
        }
      : { id: this.allocation?.toString() || '' };

  const shelterObj =
    this.shelter && typeof this.shelter === 'object' && this.shelter.name
      ? {
          id: this.shelter._id.toString(),
          name: this.shelter.name,
        }
      : { id: this.shelter?.toString() || '' };

  const volunteerObj =
    this.assignedVolunteer && typeof this.assignedVolunteer === 'object' && this.assignedVolunteer.name
      ? {
          id: this.assignedVolunteer._id.toString(),
          name: this.assignedVolunteer.name,
        }
      : this.assignedVolunteer
        ? { id: this.assignedVolunteer.toString() }
        : null;

  const base = {
    id: this._id.toString(),
    allocationId: allocationObj.id,
    allocation: allocationObj,
    donationId: this.donation?._id?.toString() || this.donation?.toString() || '',
    shelterId: shelterObj.id,
    shelter: shelterObj,
    assignedVolunteerId: volunteerObj?.id || null,
    assignedVolunteer: volunteerObj,
    pickupZone: this.pickupZone || 'Local pickup area',
    scheduledWindow:
      this.scheduledWindow?.start && this.scheduledWindow?.end
        ? { start: this.scheduledWindow.start, end: this.scheduledWindow.end }
        : null,
    status: this.status,
    acceptedAt: this.acceptedAt || null,
    pickedUpAt: this.pickedUpAt || null,
    cancelledAt: this.cancelledAt || null,
    cancellationReason: this.cancellationReason || '',
    version: this.version ?? 0,
    privacyRedacted: !includePrivatePickupDetails,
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

  if (includePrivatePickupDetails && this.donation && typeof this.donation === 'object') {
    base.pickupDetails = {
      donorName: this.donation.donorName || '',
      contactEmail: this.donation.contactEmail || '',
      contactPhone: this.donation.contactPhone || '',
      pickupAddress: this.donation.pickupAddress || '',
      notes: this.donation.notes || '',
      hasVerifiedLocation: Boolean(
        this.donation.location?.type === 'Point' &&
          Array.isArray(this.donation.location.coordinates) &&
          this.donation.location.coordinates.length === 2
      ),
    };
  }

  return base;
};

export const PickupJob =
  mongoose.models.PickupJob || mongoose.model('PickupJob', pickupJobSchema);
