import http from 'http';
import app from './app.js';
import { checkDatabaseConnection, disconnectDatabase } from './config/db.js';
import { env } from './config/env.js';
import { initSocketServer } from './config/socket.js';

const httpServer = http.createServer(app);

// Authenticated, role-scoped Socket.IO server
const io = initSocketServer(httpServer);
app.set('io', io);

async function startServer() {
  const dbStatus = await checkDatabaseConnection();
  if (dbStatus.connected) {
    console.log(`[db] Connected to PostgreSQL (${dbStatus.database}, ${dbStatus.version})`);
  } else {
    console.warn(`[db] PostgreSQL not connected yet (code: ${dbStatus.error}). Server starting in degraded mode.`);
  }

  httpServer.listen(env.port, env.host, () => {
    console.log(`[server] Spice Courtyard API listening on http://${env.host}:${env.port}`);
    console.log(`[server] Allowed frontend origins: ${env.clientOrigins.join(', ')}`);
    console.log(`[server] Health check: http://localhost:${env.port}/api/health`);
  });
}

let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[server] Received ${signal}. Shutting down gracefully...`);

  const forceTimer = setTimeout(() => {
    console.error('[server] Forced shutdown after timeout.');
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  io.close();
  httpServer.close(async () => {
    try {
      await disconnectDatabase();
      clearTimeout(forceTimer);
      process.exit(0);
    } catch (err) {
      console.error('[server] Error disconnecting database:', err?.message);
      process.exit(1);
    }
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

startServer().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
