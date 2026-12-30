import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import EmployeeManagementPanel from './EmployeeManagementPanel.jsx';

vi.mock('../../services/attendanceLeaveApi.js', () => ({
  fetchOwnerEmployees: vi.fn(),
  fetchOwnerEmployeeById: vi.fn(),
  createOwnerEmployee: vi.fn(),
  updateOwnerEmployee: vi.fn(),
  updateOwnerEmployeeStatus: vi.fn(),
  fetchAttendanceHistory: vi.fn(),
  fetchLeaves: vi.fn(),
}));

import {
  createOwnerEmployee,
  fetchAttendanceHistory,
  fetchLeaves,
  fetchOwnerEmployeeById,
  fetchOwnerEmployees,
  updateOwnerEmployee,
  updateOwnerEmployeeStatus,
} from '../../services/attendanceLeaveApi.js';

const SAMPLE_EMPLOYEES = [
  {
    id: 1,
    name: 'Aarav Sharma',
    email: 'aarav@spicecourtyard.in',
    phone: '9876543210',
    role: 'CHEF',
    active: true,
    employmentStatus: 'ACTIVE',
    twoFactorEnabled: true,
    mustEnrollTwoFactor: false,
    joinedOn: '2026-01-15',
    shift: 'Morning',
    salary: '32000.00',
    lastLoginAt: '2026-12-29T10:00:00.000Z',
  },
  {
    id: 2,
    name: 'Meera Nair',
    email: 'meera@spicecourtyard.in',
    phone: '9876543211',
    role: 'WAITER',
    active: false,
    employmentStatus: 'SUSPENDED',
    twoFactorEnabled: false,
    mustEnrollTwoFactor: true,
    joinedOn: '2026-03-01',
    shift: 'Evening',
    salary: '18000.00',
    statusReason: 'Temporary leave of absence',
  },
];

describe('EmployeeManagementPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchOwnerEmployees.mockResolvedValue({
      employees: SAMPLE_EMPLOYEES,
      pagination: { page: 1, limit: 15, total: 2, totalPages: 1 },
    });
    fetchOwnerEmployeeById.mockResolvedValue({
      employee: SAMPLE_EMPLOYEES[0],
      statusHistory: [
        { id: 10, action: 'EMPLOYEE_CREATED', createdAt: '2026-01-15T05:00:00.000Z' },
      ],
    });
    fetchAttendanceHistory.mockResolvedValue({
      records: [{ id: 1, status: 'PRESENT' }, { id: 2, status: 'PRESENT' }],
      pagination: { total: 2 },
    });
    fetchLeaves.mockResolvedValue({
      leaves: [{ id: 5, type: 'CASUAL', startDate: '2026-12-10', status: 'APPROVED' }],
      pagination: { total: 1 },
    });
    createOwnerEmployee.mockResolvedValue({ employee: { id: 3 } });
    updateOwnerEmployee.mockResolvedValue({ employee: SAMPLE_EMPLOYEES[0] });
    updateOwnerEmployeeStatus.mockResolvedValue({ employee: { ...SAMPLE_EMPLOYEES[0], employmentStatus: 'SUSPENDED' } });
  });

  it('shows loading state and renders employees with badges', async () => {
    render(<EmployeeManagementPanel />);
    expect(screen.getByText(/loading employees/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('Aarav Sharma')).toBeInTheDocument();
      expect(screen.getByText('Meera Nair')).toBeInTheDocument();
    });
    expect(screen.getByText('2FA On')).toBeInTheDocument();
    expect(screen.getByText('2FA Pending')).toBeInTheDocument();
    const meeraRow = screen.getByText('Meera Nair').closest('tr');
    expect(within(meeraRow).getByText('SUSPENDED')).toBeInTheDocument();
  });

  it('shows empty state when no employees match', async () => {
    fetchOwnerEmployees.mockResolvedValueOnce({
      employees: [],
      pagination: { page: 1, limit: 15, total: 0, totalPages: 1 },
    });
    render(<EmployeeManagementPanel />);
    await waitFor(() => {
      expect(screen.getByText(/no employees match/i)).toBeInTheDocument();
    });
  });

  it('shows error banner and retries on API failure', async () => {
    fetchOwnerEmployees.mockRejectedValueOnce(new Error('Network down'));
    render(<EmployeeManagementPanel />);
    await waitFor(() => {
      expect(screen.getByText('Network down')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    await waitFor(() => {
      expect(screen.getByText('Aarav Sharma')).toBeInTheDocument();
    });
  });

  it('applies search, role, and status filters', async () => {
    render(<EmployeeManagementPanel />);
    await waitFor(() => expect(screen.getByText('Aarav Sharma')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText(/filter by role/i), { target: { value: 'CHEF' } });
    fireEvent.change(screen.getByLabelText(/filter by employment status/i), { target: { value: 'ACTIVE' } });
    fireEvent.change(screen.getByLabelText(/search employees/i), { target: { value: 'aarav' } });

    await waitFor(() => {
      const lastCall = fetchOwnerEmployees.mock.calls.at(-1)?.[0];
      expect(lastCall).toMatchObject({ q: 'aarav', role: 'CHEF', status: 'ACTIVE', page: 1 });
    });
  });

  it('paginates when totalPages > 1', async () => {
    fetchOwnerEmployees
      .mockResolvedValueOnce({
        employees: [SAMPLE_EMPLOYEES[0]],
        pagination: { page: 1, limit: 15, total: 20, totalPages: 2 },
      })
      .mockResolvedValueOnce({
        employees: [SAMPLE_EMPLOYEES[1]],
        pagination: { page: 2, limit: 15, total: 20, totalPages: 2 },
      });

    render(<EmployeeManagementPanel />);
    await waitFor(() => expect(screen.getByText(/page 1 of 2/i)).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    await waitFor(() => {
      expect(fetchOwnerEmployees).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }));
      expect(screen.getByText('Meera Nair')).toBeInTheDocument();
    });
  });

  it('creates a new employee with validation and strong password', async () => {
    render(<EmployeeManagementPanel />);
    await waitFor(() => expect(screen.getByText('Aarav Sharma')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /\+ add employee/i }));
    const dialog = screen.getByRole('heading', { name: 'Add Employee' }).closest('div');
    const inputs = within(dialog).getAllByRole('textbox');
    fireEvent.change(inputs[0], { target: { value: 'Rohan Verma' } });
    fireEvent.change(inputs[1], { target: { value: 'rohan@spicecourtyard.in' } });
    fireEvent.change(inputs[2], { target: { value: '9876543299' } });

    const pwInput = dialog.querySelector('input[type="password"]');
    fireEvent.change(pwInput, { target: { value: 'weak' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /create employee/i }));
    expect(screen.getByText(/at least 12 characters/i)).toBeInTheDocument();

    fireEvent.change(pwInput, { target: { value: 'StrongPass@2026!' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /create employee/i }));

    await waitFor(() => {
      expect(createOwnerEmployee).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Rohan Verma',
          email: 'rohan@spicecourtyard.in',
          phone: '9876543299',
          temporaryPassword: 'StrongPass@2026!',
        })
      );
    });
  });

  it('edits employee role, shift, and salary', async () => {
    render(<EmployeeManagementPanel />);
    await waitFor(() => expect(screen.getByText('Aarav Sharma')).toBeInTheDocument());

    const row = screen.getByText('Aarav Sharma').closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: /edit/i }));
    const dialog = screen.getByRole('heading', { name: 'Edit Employee' }).closest('div');
    const shiftInput = within(dialog).getByPlaceholderText(/morning/i);
    const salaryInput = within(dialog).getByPlaceholderText('25000.00');
    fireEvent.change(shiftInput, { target: { value: 'Night Shift' } });
    fireEvent.change(salaryInput, { target: { value: '36000.50' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /save changes/i }));

    await waitFor(() => {
      expect(updateOwnerEmployee).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ shift: 'Night Shift', salary: '36000.50' })
      );
    });
  });

  it('requires reason when suspending and updates employment status', async () => {
    render(<EmployeeManagementPanel />);
    await waitFor(() => expect(screen.getByText('Aarav Sharma')).toBeInTheDocument());

    const row = screen.getByText('Aarav Sharma').closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: /status/i }));
    const dialog = screen.getByRole('heading', { name: /change employment status/i }).closest('div');
    fireEvent.click(within(dialog).getByRole('button', { name: /update status/i }));
    expect(screen.getByText(/at least 5 characters/i)).toBeInTheDocument();

    fireEvent.change(within(dialog).getByRole('textbox'), {
      target: { value: 'Extended medical leave' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /update status/i }));

    await waitFor(() => {
      expect(updateOwnerEmployeeStatus).toHaveBeenCalledWith(1, {
        status: 'SUSPENDED',
        reason: 'Extended medical leave',
      });
    });
  });

  it('opens employee detail view with attendance and leave summaries', async () => {
    render(<EmployeeManagementPanel />);
    await waitFor(() => expect(screen.getByText('Aarav Sharma')).toBeInTheDocument());

    const row = screen.getByText('Aarav Sharma').closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: /view/i }));

    await waitFor(() => {
      expect(fetchOwnerEmployeeById).toHaveBeenCalledWith(1);
      expect(fetchAttendanceHistory).toHaveBeenCalledWith(expect.objectContaining({ userId: 1 }));
      expect(fetchLeaves).toHaveBeenCalledWith(expect.objectContaining({ userId: 1 }));
      expect(screen.getByText(/PRESENT: 2/i)).toBeInTheDocument();
      expect(screen.getByText(/CASUAL \(2026-12-10\)/i)).toBeInTheDocument();
      expect(screen.getByText('EMPLOYEE_CREATED')).toBeInTheDocument();
    });
  });
});
