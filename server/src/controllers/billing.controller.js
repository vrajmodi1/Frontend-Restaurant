import {
  generateBillForSession,
  getBillForStaff,
  getGuestBill,
  getReceiptPdfForGuest,
  getReceiptPdfForStaff,
  listBillsForStaff,
  listFeedbackOverview,
  recordCashPayment,
  submitGuestFeedback,
  updateGuestServiceChargeConsent,
} from '../services/billing.service.js';
import { AppError } from '../utils/AppError.js';
import { getClientIp } from '../utils/audit.js';
import { parsePositiveIntId } from '../utils/menuValidation.js';

const VALID_BILL_STATUSES = new Set(['PENDING', 'PAID', 'CANCELLED']);

export async function handleGenerateBill(req, res, next) {
  try {
    const sessionId = parsePositiveIntId(req.params.sessionId, 'session ID');
    const bill = await generateBillForSession(sessionId, req.validatedBody, {
      actor: req.user,
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.status(201).json({ success: true, bill });
  } catch (err) {
    return next(err);
  }
}

export async function handleListBills(req, res, next) {
  try {
    let status;
    if (req.query.status !== undefined && String(req.query.status).trim() !== '') {
      const normalized = String(req.query.status).trim().toUpperCase();
      if (!VALID_BILL_STATUSES.has(normalized)) {
        throw new AppError(
          `Invalid bill status filter "${req.query.status}". Allowed: PENDING, PAID, CANCELLED.`,
          400,
          'VALIDATION_ERROR'
        );
      }
      status = normalized;
    }
    const rawLimit = req.query.limit;
    let limit = 50;
    if (rawLimit !== undefined && String(rawLimit).trim() !== '') {
      const parsed = Number(rawLimit);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
        throw new AppError('limit must be an integer between 1 and 100.', 400, 'VALIDATION_ERROR');
      }
      limit = parsed;
    }
    const data = await listBillsForStaff(req.user, { status, limit });
    return res.json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}

export async function handleGetBill(req, res, next) {
  try {
    const billId = parsePositiveIntId(req.params.id, 'bill ID');
    const bill = await getBillForStaff(billId, req.user);
    return res.json({ success: true, bill });
  } catch (err) {
    return next(err);
  }
}

export async function handleDownloadBillPdf(req, res, next) {
  try {
    const billId = parsePositiveIntId(req.params.id, 'bill ID');
    const { filename, buffer } = await getReceiptPdfForStaff(billId, req.user);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(buffer);
  } catch (err) {
    return next(err);
  }
}

export async function handleGuestBill(req, res, next) {
  try {
    const data = await getGuestBill(req.headers['x-session-token']);
    return res.json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}

export async function handleGuestServiceChargeConsent(req, res, next) {
  try {
    const bill = await updateGuestServiceChargeConsent(
      req.headers['x-session-token'],
      req.validatedBody.accepted,
      {
        ipAddress: getClientIp(req),
        io: req.app.get('io'),
      }
    );
    return res.json({ success: true, bill });
  } catch (err) {
    return next(err);
  }
}

export async function handleGuestDownloadReceipt(req, res, next) {
  try {
    const { filename, buffer } = await getReceiptPdfForGuest(req.headers['x-session-token']);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(buffer);
  } catch (err) {
    return next(err);
  }
}

export async function handleRecordPayment(req, res, next) {
  try {
    const billId = parsePositiveIntId(req.params.billId, 'bill ID');
    const result = await recordCashPayment(billId, req.validatedBody, {
      actor: req.user,
      headerIdemKey: req.headers['idempotency-key'],
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.status(result.duplicate ? 200 : 201).json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
}

export async function handleSubmitFeedback(req, res, next) {
  try {
    const feedback = await submitGuestFeedback(req.headers['x-session-token'], req.validatedBody, {
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.status(201).json({ success: true, feedback });
  } catch (err) {
    return next(err);
  }
}

export async function handleListFeedback(_req, res, next) {
  try {
    const data = await listFeedbackOverview();
    return res.json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}

