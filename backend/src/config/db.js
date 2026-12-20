import mongoose from 'mongoose';
import { env } from './env.js';

const READY_STATE_LABELS = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

let lastError = null;

/**
 * Connects to MongoDB only when MONGODB_URI is configured.
 * The API server can start and serve /api/health without a database.
 */
export async function connectDatabase() {
  if (!env.mongoUri) {
    lastError = null;
    return {
      configured: false,
      connected: false,
      status: 'not_configured',
      message:
        'MongoDB is not configured. Set MONGODB_URI in backend/.env to enable database connectivity.',
    };
  }

  try {
    await mongoose.connect(env.mongoUri, {
      serverSelectionTimeoutMS: 5000,
    });
    lastError = null;
    return {
      configured: true,
      connected: true,
      status: 'connected',
      message: 'Connected to MongoDB.',
    };
  } catch (error) {
    lastError = error.message;
    return {
      configured: true,
      connected: false,
      status: 'connection_failed',
      message: 'Failed to connect to MongoDB. Check MONGODB_URI and ensure MongoDB is running.',
    };
  }
}

export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

export function getDatabaseStatus() {
  if (!env.mongoUri) {
    return {
      configured: false,
      status: 'not_configured',
      message:
        'MongoDB is not configured. Set MONGODB_URI in backend/.env to enable database connectivity.',
    };
  }

  const readyState = mongoose.connection.readyState;
  const status = READY_STATE_LABELS[readyState] || 'unknown';

  if (readyState === 1) {
    return {
      configured: true,
      status: 'connected',
      message: 'Connected to MongoDB.',
    };
  }

  return {
    configured: true,
    status: lastError ? 'connection_failed' : status,
    message: lastError
      ? 'MongoDB is configured, but the connection could not be established.'
      : `MongoDB connection state: ${status}.`,
  };
}
