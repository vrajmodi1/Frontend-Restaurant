import { checkDatabaseConnection } from '../config/db.js';
import { env } from '../config/env.js';

export async function getHealth(_req, res, next) {
  try {
    const dbStatus = await checkDatabaseConnection();
    const statusCode = dbStatus.connected ? 200 : 503;

    const istTimestamp = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'medium',
      hour12: true,
    }).format(new Date());

    const isProd = env.nodeEnv === 'production';

    res.status(statusCode).json({
      success: dbStatus.connected,
      service: 'Spice Courtyard Restaurant Management API',
      status: dbStatus.connected ? 'ok' : 'degraded',
      environment: env.nodeEnv,
      currency: env.defaultCurrency,
      timezone: env.timezone,
      timestamp: new Date().toISOString(),
      timestampIST: istTimestamp,
      uptimeSeconds: Math.floor(process.uptime()),
      database: {
        engine: 'PostgreSQL',
        orm: 'Prisma 6.x',
        connected: dbStatus.connected,
        ...(dbStatus.connected
          ? isProd
            ? {}
            : {
                name: dbStatus.database,
                user: dbStatus.user,
                schema: dbStatus.schema,
                serverAddress: dbStatus.serverAddress,
                serverPort: dbStatus.serverPort,
                version: dbStatus.version,
              }
          : { errorCode: dbStatus.error }),
      },
    });
  } catch (err) {
    next(err);
  }
}

