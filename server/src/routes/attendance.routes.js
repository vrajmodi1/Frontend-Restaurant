import { Router } from 'express';
import {
  handleAttendanceHistory,
  handleAttendanceSummary,
  handleAttendanceToday,
  handleCheckIn,
  handleCheckOut,
  handleCorrectAttendance,
  handleMarkAttendance,
} from '../controllers/attendance.controller.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import {
  attendanceHistoryQuerySchema,
  attendanceSummaryQuerySchema,
  attendanceTodayQuerySchema,
  checkInSchema,
  checkOutSchema,
  correctAttendanceSchema,
  markAttendanceSchema,
} from '../utils/attendanceValidation.js';
import { validateQuery } from '../utils/menuValidation.js';
import { validateBody } from '../utils/validation.js';

const router = Router();

// Strictly OWNER & RECEPTIONIST only
router.use(authenticate, requireRole('OWNER', 'RECEPTIONIST'));

router.get('/today', validateQuery(attendanceTodayQuerySchema), handleAttendanceToday);
router.get('/summary', validateQuery(attendanceSummaryQuerySchema), handleAttendanceSummary);
router.get('/', validateQuery(attendanceHistoryQuerySchema), handleAttendanceHistory);

router.post('/', validateBody(markAttendanceSchema), handleMarkAttendance);
router.post('/check-in', validateBody(checkInSchema), handleCheckIn);
router.post('/check-out', validateBody(checkOutSchema), handleCheckOut);
router.patch('/:id/correct', validateBody(correctAttendanceSchema), handleCorrectAttendance);

export default router;

