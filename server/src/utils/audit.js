import prisma from '../config/db.js';

const SENSITIVE_KEYS = /password|token|secret|hash|authorization|cookie|recovery/i;

function redactObject(value) {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(redactObject);
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = SENSITIVE_KEYS.test(k) ? '[REDACTED]' : redactObject(v);
  }
  return out;
}

/**
 * Safely record a security/business audit log entry without ever leaking secrets.
 */
export async function writeAuditLog({
  userId = null,
  action,
  entity,
  entityId = null,
  oldValue = undefined,
  newValue = undefined,
  ipAddress = null,
}) {
  try {
    const data = {
      userId,
      action,
      entity,
      entityId: entityId !== null ? String(entityId) : null,
      ipAddress: ipAddress ? String(ipAddress).slice(0, 45) : null,
    };
    if (oldValue !== undefined) data.oldValue = redactObject(oldValue);
    if (newValue !== undefined) data.newValue = redactObject(newValue);
    await prisma.auditLog.create({ data });
  } catch (err) {
    console.error('[audit] Failed to write audit log:', err?.code || err?.message);
  }
}

export function getClientIp(req) {
  return (req.ip || req.socket?.remoteAddress || '').slice(0, 45) || null;
}

