import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import apiRoutes from './routes/index.js';

const app = express();

// Trust HTTPS reverse proxy headers in production (for rate limiting, req.ip & secure cookies)
app.set('trust proxy', env.trustProxy);
app.disable('x-powered-by');

// Security headers
app.use(helmet());

// Safe response-time diagnostic header & slow-request logger (never logs queries/bodies/secrets)
const SLOW_REQUEST_MS = 1500;
app.use((req, res, next) => {
  const start = performance.now();
  let headerSet = false;
  const origWriteHead = res.writeHead;

  // Set X-Response-Time before headers are flushed to the socket.
  res.writeHead = function writeHeadWithTiming(...args) {
    if (!headerSet && !res.headersSent) {
      headerSet = true;
      const durationMs = Math.round(performance.now() - start);
      if (!res.hasHeader('X-Response-Time')) {
        res.setHeader('X-Response-Time', `${durationMs}ms`);
      }
    }
    return origWriteHead.apply(this, args);
  };

  res.on('finish', () => {
    const durationMs = Math.round(performance.now() - start);
    if (env.nodeEnv !== 'test' && durationMs >= SLOW_REQUEST_MS) {
      console.warn(`[perf] SLOW ${req.method} ${req.path} ${res.statusCode} ${durationMs}ms`);
    }
  });
  next();
});

// Restricted CORS allowlist (supports HTTP-only cookies & CSRF header from laptop + LAN origins)
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || env.clientOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-CSRF-Token',
      'X-Session-Token',
      'Idempotency-Key',
    ],
  })
);

// Parse cookies (refresh_token, csrf_token)
app.use(cookieParser());

// Strict JSON body size limit
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// REST API mounted under /api
app.use('/api', apiRoutes);

// Root metadata check
app.get('/', (_req, res) => {
  res.json({
    service: 'Spice Courtyard Restaurant Management API',
    health: '/api/health',
  });
});

// Centralized 404 & error handling
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
