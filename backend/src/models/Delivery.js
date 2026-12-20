import mongoose from 'mongoose';

export const DELIVERY_STATUSES = [
  'awaiting_pickup',
  'in_transit',
  'arrived',
  'delivered',
  'exception',
  'cancelled',
];

export const DELIVERY_EXCEPTION_REASONS = [
  '',
  'recipient_unavailable',
  'damaged_items',
  'failed_handoff',
  'shelter_closed',
  'quantity_shortage',
  'other',
];

const deliveryStatusHistorySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: DELIVERY_STATUSES,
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

const deliverySchema = new mongoose.Schema(
  {
    allocation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Allocation',
      required: true,
      unique: true,
      index: true,
    },
    pickupJob: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PickupJob',
      default: null,
      index: true,
    },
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
    assignedVolunteer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    expectedQuantity: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: 'Expected quantity must be a whole number.',
      },
    },
    deliveredQuantity: {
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
            return typeof this.expectedQuantity !== 'number' || value <= this.expectedQuantity;
          },
          message: 'Delivered quantity cannot exceed expected quantity.',
        },
      ],
    },
    status: {
      type: String,
      enum: DELIVERY_STATUSES,
      default: 'awaiting_pickup',
      required: true,
      index: true,
    },
    exceptionReason: {
      type: String,
      enum: DELIVERY_EXCEPTION_REASONS,
      default: '',
    },
    exceptionNotes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    recipientName: {
      type: String,
      trim: true,
      maxlength: 120,
      default: '',
    },
    confirmationNote: {
      type: String,
      trim: true,
      maxlength: 400,
      default: '',
    },
    confirmedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    confirmedAt: {
      type: Date,
      default: null,
    },
    inTransitAt: {
      type: Date,
      default: null,
    },
    arrivedAt: {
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
    inventoryApplied: {
      type: Boolean,
      default: false,
      required: true,
    },
    inventoryAppliedQuantity: {
      type: Number,
      default: 0,
      min: 0,
    },
    version: {
      type: Number,
      default: 0,
      required: true,
    },
    statusHistory: {
      type: [deliveryStatusHistorySchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

deliverySchema.index({ status: 1, createdAt: -1 });
deliverySchema.index({ assignedVolunteer: 1, status: 1 });
deliverySchema.index({ shelter: 1, status: 1 });

deliverySchema.methods.toJSONForUser = function toJSONForUser({
  includeShelterPrivate = false,
  includePickupSummary = false,
  includeHistory = true,
} = {}) {
  const shelterDoc = this.shelter && typeof this.shelter === 'object' ? this.shelter : null;
  const donationDoc = this.donation && typeof this.donation === 'object' ? this.donation : null;
  const requestDoc =
    this.shelterRequest && typeof this.shelterRequest === 'object' ? this.shelterRequest : null;
  const pickupDoc = this.pickupJob && typeof this.pickupJob === 'object' ? this.pickupJob : null;
  const volDoc =
    this.assignedVolunteer && typeof this.assignedVolunteer === 'object'
      ? this.assignedVolunteer
      : null;

  const shelterSummary = shelterDoc?.name
    ? {
        id: shelterDoc._id.toString(),
        name: shelterDoc.name,
        ...(includeShelterPrivate
          ? {
              address: shelterDoc.address || '',
              contactPhone: shelterDoc.contactPhone || '',
              dropOffInstructions: shelterDoc.dropOffInstructions || '',
            }
          : {}),
      }
    : { id: this.shelter?.toString() || '' };

  const donationSummary = donationDoc?.category
    ? {
        id: donationDoc._id.toString(),
        category: donationDoc.category,
        ...(includePickupSummary ? { donorName: donationDoc.donorName || '' } : {}),
      }
    : { id: this.donation?.toString() || '' };

  const volunteerSummary = volDoc?.name
    ? {
        id: volDoc._id.toString(),
        name: volDoc.name,
      }
    : this.assignedVolunteer
      ? { id: this.assignedVolunteer.toString() }
      : null;

  return {
    id: this._id.toString(),
    allocationId: this.allocation?._id?.toString() || this.allocation?.toString() || '',
    pickupJobId: pickupDoc?._id?.toString() || this.pickupJob?.toString() || null,
    pickupJobStatus: pickupDoc?.status || null,
    pickupZone: pickupDoc?.pickupZone || null,
    donationId: donationSummary.id,
    donation: donationSummary,
    shelterRequestId: requestDoc?._id?.toString() || this.shelterRequest?.toString() || '',
    shelterId: shelterSummary.id,
    shelter: shelterSummary,
    assignedVolunteerId: volunteerSummary?.id || null,
    assignedVolunteer: volunteerSummary,
    expectedQuantity: this.expectedQuantity,
    deliveredQuantity: this.deliveredQuantity ?? 0,
    partialDelivery:
      this.status === 'delivered' && (this.deliveredQuantity ?? 0) < this.expectedQuantity,
    status: this.status,
    exceptionReason: this.exceptionReason || '',
    exceptionNotes: this.exceptionNotes || '',
    recipientName: this.recipientName || '',
    confirmationNote: this.confirmationNote || '',
    confirmedBy: this.confirmedBy?.toString() || null,
    confirmedAt: this.confirmedAt || null,
    inTransitAt: this.inTransitAt || null,
    arrivedAt: this.arrivedAt || null,
    cancelledAt: this.cancelledAt || null,
    cancellationReason: this.cancellationReason || '',
    inventoryApplied: Boolean(this.inventoryApplied),
    version: this.version ?? 0,
    privacyRedacted: !includeShelterPrivate,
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

export const Delivery = mongoose.models.Delivery || mongoose.model('Delivery', deliverySchema);
