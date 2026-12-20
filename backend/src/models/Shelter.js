import mongoose from 'mongoose';

export const SHELTER_VERIFICATION_STATUSES = ['pending', 'verified', 'rejected', 'suspended'];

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

function hasValidLocation(doc) {
  return (
    doc.location?.type === 'Point' &&
    Array.isArray(doc.location.coordinates) &&
    doc.location.coordinates.length === 2
  );
}

const shelterSchema = new mongoose.Schema(
  {
    manager: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 140,
    },
    registrationCode: {
      type: String,
      trim: true,
      maxlength: 60,
      default: '',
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
    address: {
      type: String,
      required: true,
      trim: true,
      minlength: 5,
      maxlength: 240,
    },
    location: {
      type: geoPointSchema,
      default: undefined,
    },
    locationMeta: {
      type: locationMetaSchema,
      default: undefined,
    },
    operatingHours: {
      type: String,
      trim: true,
      maxlength: 200,
      default: '',
    },
    dropOffInstructions: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    capacity: {
      type: Number,
      min: 1,
      max: 10000,
      default: undefined,
      validate: {
        validator(value) {
          return value === undefined || value === null || Number.isInteger(value);
        },
        message: 'Capacity must be a whole number.',
      },
    },
    verificationStatus: {
      type: String,
      enum: SHELTER_VERIFICATION_STATUSES,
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
    isActive: {
      type: Boolean,
      default: true,
      required: true,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

shelterSchema.index({ createdAt: -1 });
shelterSchema.index({ verificationStatus: 1, isActive: 1, createdAt: -1 });
shelterSchema.index({ location: '2dsphere' }, { sparse: true });

shelterSchema.methods.toPrivateJSON = function toPrivateJSON() {
  const verifiedLocation = hasValidLocation(this);

  return {
    id: this._id.toString(),
    managerId: this.manager?.toString() || '',
    name: this.name,
    registrationCode: this.registrationCode || '',
    contactEmail: this.contactEmail || '',
    contactPhone: this.contactPhone || '',
    address: this.address,
    location: verifiedLocation
      ? {
          type: 'Point',
          coordinates: [this.location.coordinates[0], this.location.coordinates[1]],
        }
      : null,
    locationMeta:
      verifiedLocation && this.locationMeta
        ? {
            formattedAddress: this.locationMeta.formattedAddress || '',
            provider: this.locationMeta.provider || '',
            precision: this.locationMeta.precision || '',
            verifiedByUser: Boolean(this.locationMeta.verifiedByUser),
            geocodedAt: this.locationMeta.geocodedAt || null,
          }
        : null,
    hasVerifiedLocation: verifiedLocation,
    operatingHours: this.operatingHours || '',
    dropOffInstructions: this.dropOffInstructions || '',
    capacity: this.capacity ?? null,
    verificationStatus: this.verificationStatus,
    verificationNotes: this.verificationNotes || '',
    verifiedBy: this.verifiedBy?.toString() || null,
    verifiedAt: this.verifiedAt || null,
    isActive: this.isActive,
    privacyRedacted: false,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

shelterSchema.methods.toPublicJSON = function toPublicJSON() {
  return {
    id: this._id.toString(),
    name: this.name,
    operatingHours: this.operatingHours || '',
    capacity: this.capacity ?? null,
    verificationStatus: this.verificationStatus,
    isActive: this.isActive,
    hasVerifiedLocation: hasValidLocation(this),
    privacyRedacted: true,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export const Shelter = mongoose.models.Shelter || mongoose.model('Shelter', shelterSchema);
