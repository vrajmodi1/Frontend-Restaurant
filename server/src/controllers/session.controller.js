import {
  assignWaiterToSession,
  callWaiterForSession,
  closeTableSession,
  getCurrentGuestSession,
  openGuestSession,
  requestBillForSession,
  transferTableSession,
  validateQrToken,
} from '../services/table.service.js';
import { getClientIp } from '../utils/audit.js';
import { parsePositiveIntId } from '../utils/menuValidation.js';

export async function handleValidateQr(req, res, next) {
  try {
    const info = await validateQrToken(req.params.qrToken, {
      io: req.app.get('io'),
      ipAddress: getClientIp(req),
    });
    return res.json({ success: true, ...info });
  } catch (err) {
    return next(err);
  }
}

export async function handleOpenSession(req, res, next) {
  try {
    const result = await openGuestSession({
      qrToken: req.validatedBody.qrToken,
      guestName: req.validatedBody.guestName,
      guestPhone: req.validatedBody.guestPhone,
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.status(result.created ? 201 : 200).json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
}

export async function handleGetCurrentSession(req, res, next) {
  try {
    const rawToken = req.headers['x-session-token'];
    const result = await getCurrentGuestSession(rawToken, {
      io: req.app.get('io'),
    });
    return res.json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
}

export async function handleAssignWaiter(req, res, next) {
  try {
    const sessionId = parsePositiveIntId(req.params.id, 'session ID');
    const result = await assignWaiterToSession(sessionId, req.validatedBody.waiterId, {
      actor: req.user,
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.json({ success: true, assignment: result });
  } catch (err) {
    return next(err);
  }
}

export async function handleCloseSession(req, res, next) {
  try {
    const sessionId = parsePositiveIntId(req.params.id, 'session ID');
    const result = await closeTableSession(sessionId, {
      rotateQr: req.validatedBody?.rotateQr ?? false,
      actor: req.user,
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.json({ success: true, session: result });
  } catch (err) {
    return next(err);
  }
}

export async function handleCallWaiter(req, res, next) {
  try {
    const result = await callWaiterForSession(
      req.headers['x-session-token'],
      req.validatedBody?.note ?? null,
      {
        ipAddress: getClientIp(req),
        io: req.app.get('io'),
      }
    );
    return res.json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
}

export async function handleRequestBill(req, res, next) {
  try {
    const result = await requestBillForSession(req.headers['x-session-token'], {
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
}

export async function handleTransferSession(req, res, next) {
  try {
    const sessionId = parsePositiveIntId(req.params.id, 'session ID');
    const transfer = await transferTableSession(sessionId, req.validatedBody.targetTableId, {
      reason: req.validatedBody.reason ?? null,
      actor: req.user,
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.json({ success: true, transfer });
  } catch (err) {
    return next(err);
  }
}

