import mongoose from 'mongoose';
import { env } from '../config/env.js';

export const DONATION_CATEGORIES = ['blankets', 'jackets', 'winter_essentials'];
export const DONATION_CONDITIONS = ['new', 'gently_used', 'good'];
export const FULFILLMENT_PREFERENCES = ['pickup', 'dropoff'];
export const DONATION_STATUSES = [
  'available',
  'reserved',
  'collected',
  'delivered',
  'cancelled',
];

const statusHistoryEntrySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: DONATION_STATUSES,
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

const geoPointSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['Point'],
      required: true,
    },
    coordinates: {
      type: [Number],
      required: true,
      validate: {
        validator(coords) {
          if (!Array.isArray(coords) || coords.length !== 2) return false;
          const [lng, lat] = coords;
          return (
            Number.isFinite(lng) &&
            Number.isFinite(lat) &&
            lng >= -180 &&
            lng <= 180 &&
            lat >= -90 &&
            lat <= 90 &&
            !(lng === 0 && lat === 0)
          );
        },
        message: 'Location coordinates must be valid non-[0, 0] [longitude, latitude] numbers.',
      },
    },
  },
  { _id: false }
);

const locationMetaSchema = new mongoose.Schema(
  {
    formattedAddress: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    provider: {
      type: String,
      trim: true,
      maxlength: 80,
      default: '',
    },
    precision: {
      type: String,
      trim: true,
      maxlength: 40,
      default: '',
    },
    verifiedByUser: {
      type: Boolean,
      default: false,
    },
    geocodedAt: {
      type: Date,
      default: undefined,
    },
  },
  { _id: false }
);

const pickupWindowSchema = new mongoose.Schema(
  {
    start: {
      type: Date,
      required: true,
    },
    end: {
      type: Date,
      required: true,
      validate: {
        validator(endValue) {
          return this.start instanceof Date && endValue instanceof Date && endValue > this.start;
        },
        message: 'Pickup window end must be after start.',
      },
    },
  },
  { _id: false }
);

function computeQuantities(doc) {
  const total = Number.isInteger(doc.quantity) ? doc.quantity : 0;
  const allocated = Number.isInteger(doc.allocatedQuantity) ? doc.allocatedQuantity : 0;
  const fulfilled = Number.isInteger(doc.fulfilledQuantity) ? doc.fulfilledQuantity : 0;
  return {
    allocatedQuantity: allocated,
    fulfilledQuantity: fulfilled,
    remainingQuantity: Math.max(0, total - allocated),
  };
}

function hasValidLocation(doc) {
  return (
    doc.location?.type === 'Point' &&
    Array.isArray(doc.location.coordinates) &&
    doc.location.coordinates.length === 2
  );
}

const donationSchema = new mongoose.Schema(
  {
    donor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    donorName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    contactEmail: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 254,
      default: '',
    },
    contactPhone: {
      type: String,
      trim: true,
      maxlength: 25,
      default: '',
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
      max: env.maxDonationQuantity,
      validate: {
        validator: Number.isInteger,
        message: 'Quantity must be a whole number.',
      },
    },
    allocatedQuantity: {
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
            return typeof this.quantity !== 'number' || value <= this.quantity;
          },
          message: 'Allocated quantity cannot exceed total donation quantity.',
        },
      ],
    },
    fulfilledQuantity: {
      type: Number,
      default: 0,
      min: 0,
      validate: [
        {
          validator: Number.isInteger,
          message: 'Fulfilled quantity must be a whole number.',
        },
        {
          validator(value) {
            return typeof this.quantity !== 'number' || value <= this.quantity;
          },
          message: 'Fulfilled quantity cannot exceed total donation quantity.',
        },
      ],
    },
    condition: {
      type: String,
      enum: DONATION_CONDITIONS,
      required: true,
    },
    fulfillmentPreference: {
      type: String,
      enum: FULFILLMENT_PREFERENCES,
      required: true,
    },
    pickupAddress: {
      type: String,
      trim: true,
      maxlength: 240,
      default: '',
    },
    location: {
      type: geoPointSchema,
      default: undefined,
    },
    locationMeta: {
      type: locationMetaSchema,
      default: undefined,
    },
    pickupWindow: {
      type: pickupWindowSchema,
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
      enum: DONATION_STATUSES,
      default: 'available',
      required: true,
      index: true,
    },
    statusHistory: {
      type: [statusHistoryEntrySchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

donationSchema.index({ createdAt: -1 });
donationSchema.index({ category: 1, status: 1, createdAt: -1 });
donationSchema.index({ location: '2dsphere' }, { sparse: true });

donationSchema.methods.toPrivateJSON = function toPrivateJSON() {
  const quantities = computeQuantities(this);
  const verifiedLocation = hasValidLocation(this);

  return {
    id: this._id.toString(),
    donorId: this.donor?.toString() || '',
    donorName: this.donorName,
    contactEmail: this.contactEmail || '',
    contactPhone: this.contactPhone || '',
    category: this.category,
    quantity: this.quantity,
    ...quantities,
    condition: this.condition,
    fulfillmentPreference: this.fulfillmentPreference,
    pickupAddress: this.pickupAddress || '',
    location: verifiedLocation
      ? {
          type: 'Point',
          coordinates: [this.location.coordinates[0], this.location.coordinates[1]],
        }
      : null,
    locationMeta: verifiedLocation && this.locationMeta
      ? {
          formattedAddress: this.locationMeta.formattedAddress || '',
          provider: this.locationMeta.provider || '',
          precision: this.locationMeta.precision || '',
          verifiedByUser: Boolean(this.locationMeta.verifiedByUser),
          geocodedAt: this.locationMeta.geocodedAt || null,
        }
      : null,
    hasVerifiedLocation: verifiedLocation,
    pickupWindow:
      this.pickupWindow?.start && this.pickupWindow?.end
        ? {
            start: this.pickupWindow.start,
            end: this.pickupWindow.end,
          }
        : null,
    notes: this.notes || '',
    status: this.status,
    statusHistory: (this.statusHistory || []).map((entry) => ({
      status: entry.status,
      changedBy: entry.changedBy?.toString() || '',
      changedAt: entry.changedAt,
      note: entry.note || '',
    })),
    privacyRedacted: false,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

donationSchema.methods.toRedactedJSON = function toRedactedJSON() {
  const quantities = computeQuantities(this);

  return {
    id: this._id.toString(),
    donorName: this.donorName,
    category: this.category,
    quantity: this.quantity,
    ...quantities,
    condition: this.condition,
    fulfillmentPreference: this.fulfillmentPreference,
    hasVerifiedLocation: hasValidLocation(this),
    pickupWindow:
      this.pickupWindow?.start && this.pickupWindow?.end
        ? {
            start: this.pickupWindow.start,
            end: this.pickupWindow.end,
          }
        : null,
    notes: this.notes || '',
    status: this.status,
    privacyRedacted: true,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export const Donation = mongoose.models.Donation || mongoose.model('Donation', donationSchema);
