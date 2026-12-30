import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import AttendanceCorrectionModal from './AttendanceCorrectionModal.jsx';
import AttendanceHistoryPanel from './AttendanceHistoryPanel.jsx';
import AttendanceOverviewPanel from './AttendanceOverviewPanel.jsx';
import { AttendanceStatusBadge, LeaveStatusBadge } from './StatusBadge.jsx';

describe('StatusBadge', () => {
  it('renders all six attendance statuses and approved leave chip', () => {
    const { rerender } = render(<AttendanceStatusBadge status="PRESENT" />);
    expect(screen.getByText('Present')).toBeInTheDocument();

    rerender(<AttendanceStatusBadge status="LATE" />);
    expect(screen.getByText('Late')).toBeInTheDocument();

    rerender(<AttendanceStatusBadge status="HALF_DAY" />);
    expect(screen.getByText('Half Day')).toBeInTheDocument();

    rerender(<AttendanceStatusBadge status="ABSENT" />);
    expect(screen.getByText('Absent')).toBeInTheDocument();

    rerender(<AttendanceStatusBadge status="ON_LEAVE" fromApprovedLeave />);
    expect(screen.getByText('On Leave')).toBeInTheDocument();
    expect(screen.getByText('Approved Leave')).toBeInTheDocument();

    rerender(<AttendanceStatusBadge status={null} />);
    expect(screen.getByText('Unmarked')).toBeInTheDocument();
  });

  it('renders leave statuses', () => {
    const { rerender } = render(<LeaveStatusBadge status="PENDING" />);
    expect(screen.getByText('Pending')).toBeInTheDocument();
    rerender(<LeaveStatusBadge status="APPROVED" />);
    expect(screen.getByText('Approved')).toBeInTheDocument();
    rerender(<LeaveStatusBadge status="REJECTED" />);
    expect(screen.getByText('Rejected')).toBeInTheDocument();
    rerender(<LeaveStatusBadge status="CANCELLED" />);
    expect(screen.getByText('Cancelled')).toBeInTheDocument();
  });
});

describe('AttendanceOverviewPanel', () => {
  const sampleAttendance = {
    date: '2026-12-29',
    summary: {
      totalStaff: 6,
      presentCount: 1,
      lateCount: 1,
      halfDayCount: 1,
      absentCount: 1,
      onLeaveCount: 1,
      unmarkedCount: 1,
      missingCheckoutCount: 2,
    },
    staff: [
      {
        userId: 1,
        name: 'Asha Waiter',
        role: 'WAITER',
        attendanceId: 101,
        status: 'LATE',
        checkInAt: '2026-12-29T04:45:00.000Z',
        checkOutAt: null,
        missingCheckout: true,
        workedMinutes: null,
      },
      {
        userId: 2,
        name: 'Ravi Chef',
        role: 'CHEF',
        attendanceId: 102,
        status: 'HALF_DAY',
        checkInAt: '2026-12-29T04:00:00.000Z',
        checkOutAt: null,
        missingCheckout: true,
        workedMinutes: null,
      },
      {
        userId: 3,
        name: 'Meera Staff',
        role: 'WAITER',
        attendanceId: null,
        status: 'ON_LEAVE',
        fromApprovedLeave: true,
        checkInAt: null,
        checkOutAt: null,
        missingCheckout: false,
        workedMinutes: null,
      },
      {
        userId: 4,
        name: 'Karan New',
        role: 'WAITER',
        attendanceId: null,
        status: null,
        checkInAt: null,
        checkOutAt: null,
        missingCheckout: false,
        workedMinutes: null,
      },
    ],
  };

  it('displays all 8 KPI metrics and allows check-out for LATE and HALF_DAY staff', async () => {
    const user = userEvent.setup();
    const onCheckOut = vi.fn().mockResolvedValue({});
    const onCheckIn = vi.fn().mockResolvedValue({});
    const onMarkAttendance = vi.fn().mockResolvedValue({});
    const onCorrectAttendance = vi.fn().mockResolvedValue({});

    render(
      <AttendanceOverviewPanel
        attendance={sampleAttendance}
        onCheckIn={onCheckIn}
        onCheckOut={onCheckOut}
        onMarkAttendance={onMarkAttendance}
        onCorrectAttendance={onCorrectAttendance}
      />
    );

    [
      'Active Staff',
      'Present',
      'Late',
      'Half Day',
      'Absent',
      'On Leave',
      'Unmarked',
      'Missing Check-out',
    ].forEach((label) => {
      expect(screen.getAllByText(label).length).toBeGreaterThanOrEqual(1);
    });

    const lateRow = screen.getByText('Asha Waiter').closest('tr');
    expect(within(lateRow).getByRole('button', { name: 'Check Out' })).toBeInTheDocument();
    expect(within(lateRow).getByText('No check-out')).toBeInTheDocument();

    const halfDayRow = screen.getByText('Ravi Chef').closest('tr');
    await user.click(within(halfDayRow).getByRole('button', { name: 'Check Out' }));
    await user.click(screen.getByRole('button', { name: 'Confirm Check-out' }));
    expect(onCheckOut).toHaveBeenCalledWith(expect.objectContaining({ userId: 2, status: 'HALF_DAY' }));

    const leaveRow = screen.getByText('Meera Staff').closest('tr');
    expect(within(leaveRow).queryByRole('button', { name: 'Check In' })).not.toBeInTheDocument();
    expect(within(leaveRow).queryByRole('button', { name: 'Mark Absent' })).not.toBeInTheDocument();
    expect(within(leaveRow).getByText('Approved Leave')).toBeInTheDocument();

    const unmarkedRow = screen.getByText('Karan New').closest('tr');
    expect(within(unmarkedRow).getByRole('button', { name: 'Check In' })).toBeInTheDocument();
    expect(within(unmarkedRow).getByRole('button', { name: 'Mark Status' })).toBeInTheDocument();
    expect(within(unmarkedRow).getByRole('button', { name: 'Mark Absent' })).toBeInTheDocument();
  });

  it('renders empty and loading states cleanly', () => {
    const { rerender } = render(
      <AttendanceOverviewPanel attendance={{ date: '2026-12-29', staff: [] }} loading />
    );
    expect(screen.getByText(/Loading today/i)).toBeInTheDocument();

    rerender(<AttendanceOverviewPanel attendance={{ date: '2026-12-29', staff: [] }} loading={false} />);
    expect(screen.getByText(/No staff members match/i)).toBeInTheDocument();
  });
});

describe('AttendanceCorrectionModal', () => {
  it('hides and clears check-in/out times for ABSENT and ON_LEAVE and validates reason', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue({});
    const onClose = vi.fn();

    render(
      <AttendanceCorrectionModal
        row={{
          attendanceId: 77,
          name: 'Asha Waiter',
          date: '2026-12-29',
          status: 'PRESENT',
          checkInAt: '2026-12-29T04:00:00.000Z',
          checkOutAt: '2026-12-29T12:00:00.000Z',
        }}
        onClose={onClose}
        onSubmit={onSubmit}
      />
    );

    expect(screen.getByLabelText(/Check-in \(IST\)/i)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/Attendance Status/i), 'ON_LEAVE');
    expect(screen.queryByLabelText(/Check-in \(IST\)/i)).not.toBeInTheDocument();
    expect(screen.getByText(/requires an approved leave request/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Mandatory Correction Reason/i), 'bad');
    await user.click(screen.getByRole('button', { name: 'Save Correction' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/at least 5 characters/i);
    expect(onSubmit).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText(/Mandatory Correction Reason/i));
    await user.type(screen.getByLabelText(/Mandatory Correction Reason/i), 'Approved medical leave verified');
    await user.click(screen.getByRole('button', { name: 'Save Correction' }));

    expect(onSubmit).toHaveBeenCalledWith(
      77,
      {
        status: 'ON_LEAVE',
        checkInAt: null,
        checkOutAt: null,
        reason: 'Approved medical leave verified',
      },
      expect.anything()
    );
  });
});

describe('AttendanceHistoryPanel', () => {
  it('supports mutually exclusive date modes, sorting, pagination, and all monthly summary columns', async () => {
    const user = userEvent.setup();
    const onFiltersChange = vi.fn();

    render(
      <AttendanceHistoryPanel
        mode="staff"
        records={[
          {
            id: 1,
            date: '2026-12-28',
            userName: 'Asha Waiter',
            userRole: 'WAITER',
            status: 'LATE',
            checkInAt: '2026-12-28T04:30:00.000Z',
            checkOutAt: '2026-12-28T12:30:00.000Z',
            workedMinutes: 480,
            markedByName: 'Owner',
          },
        ]}
        pagination={{ page: 2, totalPages: 3, total: 120 }}
        filters={{
          dateMode: 'month',
          month: '2026-12',
          date: '',
          startDate: '',
          endDate: '',
          sortBy: 'date',
          sortDir: 'desc',
          page: 2,
          limit: 50,
        }}
        onFiltersChange={onFiltersChange}
        monthlySummary={{
          month: '2026-12',
          daysInMonth: 31,
          summaries: [
            {
              userId: 1,
              name: 'Asha Waiter',
              role: 'WAITER',
              presentDays: 10,
              lateDays: 2,
              halfDayDays: 1,
              absentDays: 1,
              onLeaveDays: 3,
              missingCheckoutDays: 0,
              totalWorkedMinutes: 5000,
            },
          ],
        }}
        summaryMonth="2026-12"
      />
    );

    expect(screen.getByText('Page 2 of 3 (120 records)')).toBeInTheDocument();
    expect(screen.getByText('Half Day')).toBeInTheDocument();
    expect(screen.getByText('On Leave')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(onFiltersChange).toHaveBeenCalledWith(expect.objectContaining({ page: 3 }));

    await user.selectOptions(screen.getByLabelText('Date filter mode'), 'date');
    expect(onFiltersChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ dateMode: 'date', month: '', startDate: '', endDate: '', page: 1 })
    );

    await user.click(screen.getByRole('button', { name: /Status/i }));
    expect(onFiltersChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ sortBy: 'status', sortDir: 'asc', page: 1 })
    );
  });
});
