import {
  checkInStaff,
  checkOutStaff,
  correctAttendance,
  getAttendanceOverview,
  getMonthlyAttendanceSummary,
  listAttendanceHistory,
  markAttendance,
} from '../services/attendance.service.js';
import { getReceptionistDashboard } from '../services/receptionist.service.js';
import { getClientIp } from '../utils/audit.js';
import { parsePositiveIntId } from '../utils/menuValidation.js';

export async function handleReceptionistDashboard(_req, res, next) {
  try {
    const dashboard = await getReceptionistDashboard();
    return res.json({ success: true, ...dashboard });
  } catch (err) {
    return next(err);
  }
}

export async function handleAttendanceToday(req, res, next) {
  try {
    const data = await getAttendanceOverview(req.validatedQuery);
    return res.json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}

export async function handleAttendanceHistory(req, res, next) {
  try {
    const records = await listAttendanceHistory(req.validatedQuery);
    return res.json({ success: true, records });
  } catch (err) {
    return next(err);
  }
}

export async function handleAttendanceSummary(req, res, next) {
  try {
    const summary = await getMonthlyAttendanceSummary(req.validatedQuery?.month);
    return res.json({ success: true, ...summary });
  } catch (err) {
    return next(err);
  }
}

export async function handleMarkAttendance(req, res, next) {
  try {
    const record = await markAttendance(req.validatedBody, {
      actor: req.user,
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.status(201).json({ success: true, record });
  } catch (err) {
    return next(err);
  }
}

export async function handleCheckIn(req, res, next) {
  try {
    const record = await checkInStaff(req.validatedBody, {
      actor: req.user,
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.status(201).json({ success: true, record });
  } catch (err) {
    return next(err);
  }
}

export async function handleCheckOut(req, res, next) {
  try {
    const record = await checkOutStaff(req.validatedBody, {
      actor: req.user,
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.json({ success: true, record });
  } catch (err) {
    return next(err);
  }
}

export async function handleCorrectAttendance(req, res, next) {
  try {
    const id = parsePositiveIntId(req.params.id, 'attendance ID');
    const record = await correctAttendance(id, req.validatedBody, {
      actor: req.user,
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.json({ success: true, record });
  } catch (err) {
    return next(err);
  }
}

