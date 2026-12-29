import {
  generateOwnerReportPdf,
  getOwnerAnalytics,
  getOwnerSettings,
  listAuditLogs,
  updateOwnerSettings,
} from '../services/owner.service.js';
import { AppError } from '../utils/AppError.js';
import { getClientIp } from '../utils/audit.js';
import { REPORT_TYPES } from '../utils/ownerValidation.js';

export async function handleOwnerDashboard(req, res, next) {
  try {
    const data = await getOwnerAnalytics(req.validatedQuery);
    return res.json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}

export async function handleOwnerReportPdf(req, res, next) {
  try {
    const type = String(req.params.type || '').trim();
    if (!REPORT_TYPES.includes(type)) {
      throw new AppError(
        `Invalid report type "${type}". Valid types: ${REPORT_TYPES.join(', ')}.`,
        400,
        'INVALID_REPORT_TYPE'
      );
    }
    const { filename, buffer } = await generateOwnerReportPdf(type, req.validatedQuery);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(buffer);
  } catch (err) {
    return next(err);
  }
}

export async function handleGetOwnerSettings(_req, res, next) {
  try {
    const settings = await getOwnerSettings();
    return res.json({ success: true, settings });
  } catch (err) {
    return next(err);
  }
}

export async function handleUpdateOwnerSettings(req, res, next) {
  try {
    const settings = await updateOwnerSettings(req.validatedBody, {
      actor: req.user,
      ipAddress: getClientIp(req),
    });
    return res.json({ success: true, settings });
  } catch (err) {
    return next(err);
  }
}

export async function handleListAuditLogs(req, res, next) {
  try {
    const data = await listAuditLogs(req.validatedQuery);
    return res.json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}

