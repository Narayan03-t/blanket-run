import { getDatabaseStatus } from '../config/db.js';
import { env } from '../config/env.js';

export function getHealth(_req, res) {
  const database = getDatabaseStatus();

  res.status(200).json({
    status: 'ok',
    service: 'blanket-run-api',
    environment: env.nodeEnv,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    database,
    routing: {
      provider: 'openrouteservice',
      configured: Boolean(env.orsApiKey),
    },
  });
}
