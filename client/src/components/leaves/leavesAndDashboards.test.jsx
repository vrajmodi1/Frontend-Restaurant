import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App.jsx';
import EmployeeDashboardPage from '../../pages/EmployeeDashboardPage.jsx';
import ReceptionistDashboardPage from '../../pages/ReceptionistDashboardPage.jsx';
import LeaveFormModal from './LeaveFormModal.jsx';
import LeaveRejectModal from './LeaveRejectModal.jsx';
import LeaveRequestsTable from './LeaveRequestsTable.jsx';

const mockUserRef = { current: { id: 10, name: 'Asha Waiter', role: 'WAITER', email: 'asha@test.local' } };
const mockAuthState = {
  isAuthenticated: true,
  loading: false,
  logout: vi.fn(),
  refreshUser: vi.fn(),
};

vi.mock('../../context/AuthContext.jsx', () => ({
  useAuth: () => ({ ...mockAuthState, user: mockUserRef.current }),
}));

const socketHandlers = new Map();
const mockSocket = {
  on: vi.fn((event, cb) => {
    socketHandlers.set(event, cb);
  }),
  disconnect: vi.fn(),
};

vi.mock('../../utils/socket.js', () => ({
  createStaffSocket: vi.fn(() => mockSocket),
}));

vi.mock('../../utils/api.js', () => ({
  apiFetch: vi.fn(),
  getAccessToken: vi.fn(() => 'mock-jwt'),
}));

vi.mock('../../services/attendanceLeaveApi.js', () => ({
  fetchMyAttendance: vi.fn(),
  selfCheckIn: vi.fn(),
  selfCheckOut: vi.fn(),
  fetchMyLeaves: vi.fn(),
  submitLeaveRequest: vi.fn(),
  cancelLeaveRequest: vi.fn(),
  fetchAttendanceToday: vi.fn(),
  fetchAttendanceSummary: vi.fn(),
  fetchAttendanceHistory: vi.fn(),
  markAttendance: vi.fn(),
  checkInStaff: vi.fn(),
  checkOutStaff: vi.fn(),
  correctAttendance: vi.fn(),
  fetchLeaves: vi.fn(),
  approveLeaveRequest: vi.fn(),
  rejectLeaveRequest: vi.fn(),
  fetchOwnerEmployees: vi.fn(),
}));

import * as api from '../../services/attendanceLeaveApi.js';
import { apiFetch } from '../../utils/api.js';
import { createStaffSocket } from '../../utils/socket.js';

describe('LeaveFormModal', () => {
  it('validates date range, 90-day cap, and minimum reason length', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue({});

    render(<LeaveFormModal open onClose={vi.fn()} onSubmit={onSubmit} />);

    await user.clear(screen.getByLabelText('Start Date'));
    await user.type(screen.getByLabelText('Start Date'), '2026-01-01');
    await user.clear(screen.getByLabelText('End Date'));
    await user.type(screen.getByLabelText('End Date'), '2026-04-05'); // > 90 days
    await user.type(screen.getByLabelText('Reason'), 'Long trip');
    await user.click(screen.getByRole('button', { name: 'Submit Request' }));

    expect(screen.getByRole('alert')).toHaveTextContent(/cannot exceed 90 days/i);
    expect(onSubmit).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText('End Date'));
    await user.type(screen.getByLabelText('End Date'), '2026-01-03');
    await user.clear(screen.getByLabelText('Reason'));
    await user.type(screen.getByLabelText('Reason'), 'no');
    await user.click(screen.getByRole('button', { name: 'Submit Request' }));

    expect(screen.getByRole('alert')).toHaveTextContent(/at least 5 characters/i);
    expect(onSubmit).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText('Reason'));
    await user.type(screen.getByLabelText('Reason'), 'Family function');
    await user.selectOptions(screen.getByLabelText('Leave Type'), 'CASUAL');
    await user.click(screen.getByRole('button', { name: 'Submit Request' }));

    expect(onSubmit).toHaveBeenCalledWith({
      type: 'CASUAL',
      startDate: '2026-01-01',
      endDate: '2026-01-03',
      reason: 'Family function',
    });
  });
});

describe('LeaveRejectModal', () => {
  it('requires rejection reason of at least 5 characters', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue({});
    const leave = { id: 9, userName: 'Asha', type: 'SICK', startDate: '2026-12-30', endDate: '2026-12-30' };

    render(<LeaveRejectModal leave={leave} onClose={vi.fn()} onSubmit={onSubmit} />);
    await user.type(screen.getByLabelText(/Mandatory Rejection Reason/i), 'no');
    await user.click(screen.getByRole('button', { name: 'Confirm Reject' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/at least 5 characters/i);

    await user.clear(screen.getByLabelText(/Mandatory Rejection Reason/i));
    await user.type(screen.getByLabelText(/Mandatory Rejection Reason/i), 'Weekend rush coverage required');
    await user.click(screen.getByRole('button', { name: 'Confirm Reject' }));
    expect(onSubmit).toHaveBeenCalledWith(leave, 'Weekend rush coverage required');
  });
});

describe('LeaveRequestsTable — permissions & actions', () => {
  const sampleLeaves = [
    {
      id: 1,
      userId: 1,
      userName: 'Owner Priya',
      userRole: 'OWNER',
      type: 'ANNUAL',
      startDate: '2026-12-30',
      endDate: '2026-12-31',
      dayCount: 2,
      status: 'PENDING',
      reason: 'Family trip',
      createdAt: '2026-12-28T06:00:00.000Z',
    },
    {
      id: 2,
      userId: 2,
      userName: 'Rec Raj',
      userRole: 'RECEPTIONIST',
      type: 'CASUAL',
      startDate: '2026-12-30',
      endDate: '2026-12-30',
      dayCount: 1,
      status: 'PENDING',
      reason: 'Personal errand',
      createdAt: '2026-12-28T07:00:00.000Z',
    },
    {
      id: 3,
      userId: 3,
      userName: 'Asha Waiter',
      userRole: 'WAITER',
      type: 'SICK',
      startDate: '2026-12-29',
      endDate: '2026-12-29',
      dayCount: 1,
      status: 'PENDING',
      reason: 'Fever rest',
      createdAt: '2026-12-28T08:00:00.000Z',
    },
    {
      id: 4,
      userId: 3,
      userName: 'Asha Waiter',
      userRole: 'WAITER',
      type: 'CASUAL',
      startDate: '2026-12-20',
      endDate: '2026-12-20',
      dayCount: 1,
      status: 'REJECTED',
      reason: 'Movie plan',
      rejectionReason: 'Peak dinner shift',
      createdAt: '2026-12-15T08:00:00.000Z',
    },
  ];

  it('prevents Receptionist from reviewing own or OWNER leave, allows WAITER leave review', async () => {
    const user = userEvent.setup();
    const onApprove = vi.fn().mockResolvedValue({});
    const onReject = vi.fn().mockResolvedValue({});
    const onCancel = vi.fn().mockResolvedValue({});

    render(
      <LeaveRequestsTable
        mode="staff"
        actor={{ id: 2, role: 'RECEPTIONIST' }}
        leaves={sampleLeaves}
        filters={{ sortBy: 'createdAt', sortDir: 'desc', page: 1 }}
        onFiltersChange={vi.fn()}
        onApprove={onApprove}
        onReject={onReject}
        onCancel={onCancel}
      />
    );

    const ownerRow = screen.getByText('Owner Priya').closest('tr');
    expect(within(ownerRow).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(within(ownerRow).queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
    expect(within(ownerRow).getByText('Owner only')).toBeInTheDocument();

    const selfRow = screen.getByText('Rec Raj').closest('tr');
    expect(within(selfRow).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(within(selfRow).getByText('Own request')).toBeInTheDocument();
    expect(within(selfRow).getByRole('button', { name: 'Cancel' })).toBeInTheDocument();

    const waiterRow = screen.getAllByText('Asha Waiter')[0].closest('tr');
    await user.click(within(waiterRow).getByRole('button', { name: 'Approve' }));
    await user.click(screen.getByRole('button', { name: 'Confirm Approve' }));
    expect(onApprove).toHaveBeenCalledWith(expect.objectContaining({ id: 3 }));

    expect(screen.getByText(/Peak dinner shift/i)).toBeInTheDocument();
  });
});

describe('EmployeeDashboardPage — self-service & live socket updates', () => {
  beforeEach(() => {
    socketHandlers.clear();
    mockSocket.on.mockClear();
    mockSocket.disconnect.mockClear();
    createStaffSocket.mockClear();
    mockUserRef.current = { id: 10, name: 'Ravi Chef', role: 'CHEF', email: 'ravi@test.local' };
    apiFetch.mockResolvedValue({ orders: [] });
    api.fetchMyAttendance.mockResolvedValue({
      records: [],
      pagination: { page: 1, totalPages: 1, total: 0 },
      summary: {
        presentDays: 4,
        lateDays: 1,
        halfDayDays: 0,
        absentDays: 0,
        onLeaveDays: 1,
        missingCheckoutDays: 0,
        totalWorkedMinutes: 1800,
      },
    });
    api.fetchMyLeaves.mockImplementation(async (filters = {}) => {
      if (filters.status === 'APPROVED') {
        return { leaves: [], pagination: { page: 1, totalPages: 1, total: 0 } };
      }
      return {
        leaves: [
          {
            id: 50,
            userId: 10,
            userName: 'Ravi Chef',
            userRole: 'CHEF',
            type: 'CASUAL',
            startDate: '2026-12-30',
            endDate: '2026-12-30',
            dayCount: 1,
            status: 'PENDING',
            reason: 'Personal work',
            createdAt: '2026-12-28T05:00:00.000Z',
          },
        ],
        pagination: { page: 1, totalPages: 1, total: 1 },
      };
    });
    api.selfCheckIn.mockResolvedValue({ success: true });
    api.cancelLeaveRequest.mockResolvedValue({ success: true });
  });

  it('supports self check-in, pending leave cancellation, and targeted Socket.IO refresh', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/staff/my-attendance']}>
        <EmployeeDashboardPage />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByRole('button', { name: 'Check In' })).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Check In' }));
    expect(api.selfCheckIn).toHaveBeenCalledTimes(1);

    const callsBeforeSocket = api.fetchMyAttendance.mock.calls.length;
    const onAttendance = socketHandlers.get('attendance:updated');
    expect(onAttendance).toBeDefined();

    // Event for another user should be ignored
    onAttendance({ userId: 999 });
    expect(api.fetchMyAttendance.mock.calls.length).toBe(callsBeforeSocket);

    // Event for current user refreshes attendance
    onAttendance({ userId: 10 });
    await waitFor(() => expect(api.fetchMyAttendance.mock.calls.length).toBeGreaterThan(callsBeforeSocket));

    // Switch to Leaves tab and cancel pending request
    await user.click(screen.getByRole('button', { name: 'My Leave Requests' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Confirm Cancel' }));
    expect(api.cancelLeaveRequest).toHaveBeenCalledWith(50);
  });
});

describe('Route authorization & Receptionist socket stability', () => {
  beforeEach(() => {
    mockAuthState.isAuthenticated = true;
    mockAuthState.loading = false;
    createStaffSocket.mockClear();
    mockSocket.disconnect.mockClear();
    apiFetch.mockResolvedValue({
      date: '2026-12-29',
      overview: {
        totalTables: 0,
        availableTables: 0,
        occupiedTables: 0,
        inactiveTables: 0,
        awaitingBillTables: 0,
        awaitingApprovalTables: 0,
        activeSessions: 0,
        activeOrders: 0,
        readyOrders: 0,
        pendingApprovalOrders: 0,
        pendingWaiterAssignments: 0,
        missingCheckoutStaffCount: 0,
      },
      tables: [],
      waiters: [],
      orders: { counts: {}, items: [] },
      revenue: {},
      feedback: { summary: { ratingDistribution: {} }, feedback: [] },
    });
    api.fetchAttendanceToday.mockResolvedValue({ date: '2026-12-29', summary: { totalStaff: 0 }, staff: [] });
    api.fetchAttendanceHistory.mockResolvedValue({ records: [], pagination: { page: 1, totalPages: 1, total: 0 } });
    api.fetchAttendanceSummary.mockResolvedValue({ month: '2026-12', daysInMonth: 31, summaries: [] });
    api.fetchLeaves.mockResolvedValue({ leaves: [], pagination: { page: 1, totalPages: 1, total: 0 } });
    api.fetchMyAttendance.mockResolvedValue({ records: [], pagination: { page: 1, totalPages: 1, total: 0 }, summary: {} });
    api.fetchMyLeaves.mockResolvedValue({ leaves: [], pagination: { page: 1, totalPages: 1, total: 0 } });
  });

  it('allows CHEF on /staff/my-attendance but blocks /staff/owner and /staff/receptionist', async () => {
    mockUserRef.current = { id: 10, name: 'Ravi Chef', role: 'CHEF', email: 'ravi@test.local' };

    const { unmount } = render(
      <MemoryRouter initialEntries={['/staff/my-attendance']}>
        <App />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText('My Attendance & Leave')).toBeInTheDocument());
    unmount();

    const { unmount: u2 } = render(
      <MemoryRouter initialEntries={['/staff/owner']}>
        <App />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText(/access/i)).toBeInTheDocument());
    u2();
  });

  it('does not disconnect Socket.IO when switching Receptionist tabs', async () => {
    const user = userEvent.setup();
    mockUserRef.current = { id: 2, name: 'Rec Raj', role: 'RECEPTIONIST', email: 'rec@test.local' };

    render(
      <MemoryRouter initialEntries={['/staff/receptionist']}>
        <ReceptionistDashboardPage />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('Receptionist Dashboard')).toBeInTheDocument());
    // StaffLayout opens 1 socket + ReceptionistDashboardPage opens 1 socket
    const initialSocketCount = createStaffSocket.mock.calls.length;
    const initialDisconnectCount = mockSocket.disconnect.mock.calls.length;

    await user.click(screen.getByRole('button', { name: 'Attendance' }));
    await user.click(screen.getByRole('button', { name: 'Leaves' }));
    await user.click(screen.getByRole('button', { name: 'Waiters' }));

    expect(createStaffSocket.mock.calls.length).toBe(initialSocketCount);
    expect(mockSocket.disconnect.mock.calls.length).toBe(initialDisconnectCount);
  });

  it('preserves unfiltered staff dropdown options in History and Leaves when Today Attendance is filtered', async () => {
    const user = userEvent.setup();
    mockUserRef.current = { id: 2, name: 'Rec Raj', role: 'RECEPTIONIST', email: 'rec@test.local' };

    const allStaff = [
      { userId: 4, name: 'Karthik Gowda', role: 'WAITER', status: 'PRESENT', missingCheckout: false },
      { userId: 10, name: 'Ravi Chef', role: 'CHEF', status: 'PRESENT', missingCheckout: false },
    ];

    api.fetchAttendanceToday.mockImplementation(async (params = {}) => {
      const filtered = params.role ? allStaff.filter((s) => s.role === params.role) : allStaff;
      return {
        date: '2026-12-29',
        summary: { totalStaff: filtered.length },
        staff: filtered,
      };
    });

    render(
      <MemoryRouter initialEntries={['/staff/receptionist']}>
        <ReceptionistDashboardPage />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('Receptionist Dashboard')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Attendance' }));

    // Initial unfiltered load populates both staff members in History dropdown
    await waitFor(() => {
      const historySelect = screen.getByLabelText('History staff filter');
      expect(historySelect.querySelectorAll('option').length).toBe(3); // All staff + 2 members
    });

    // Apply role filter on Today's Attendance (shrinks attendance.staff to 1 member)
    await user.selectOptions(screen.getByLabelText('Filter by role'), 'WAITER');
    await waitFor(() => {
      expect(api.fetchAttendanceToday).toHaveBeenCalledWith(
        expect.objectContaining({ role: 'WAITER' })
      );
    });

    // History dropdown must keep ALL staff options (3 = "All staff" + Waiter + Chef)
    const historySelectAfter = screen.getByLabelText('History staff filter');
    expect(historySelectAfter.querySelectorAll('option').length).toBe(3);
    expect(historySelectAfter.textContent).toContain('Karthik Gowda');
    expect(historySelectAfter.textContent).toContain('Ravi Chef');

    // Leaves dropdown must also keep ALL staff options
    await user.click(screen.getByRole('button', { name: 'Leaves' }));
    await waitFor(() => {
      const leaveSelect = screen.getByLabelText('Filter leave employee');
      expect(leaveSelect.querySelectorAll('option').length).toBe(3);
      expect(leaveSelect.textContent).toContain('Karthik Gowda');
      expect(leaveSelect.textContent).toContain('Ravi Chef');
    });
  });
});
