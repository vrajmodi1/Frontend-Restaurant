import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockApiFetch,
  mockFetchMyAttendance,
  mockFetchMyLeaves,
  mockSelfCheckIn,
  mockSelfCheckOut,
  mockSocket,
  socketHandlers,
  mockPlayAlertChime,
  mockUserRef,
} = vi.hoisted(() => {
  const handlers = new Map();
  return {
    mockApiFetch: vi.fn(),
    mockFetchMyAttendance: vi.fn(),
    mockFetchMyLeaves: vi.fn(),
    mockSelfCheckIn: vi.fn(),
    mockSelfCheckOut: vi.fn(),
    socketHandlers: handlers,
    mockSocket: {
      on: vi.fn((evt, cb) => {
        if (!handlers.has(evt)) handlers.set(evt, new Set());
        handlers.get(evt).add(cb);
      }),
      off: vi.fn((evt, cb) => {
        if (cb) handlers.get(evt)?.delete(cb);
      }),
      disconnect: vi.fn(),
    },
    mockPlayAlertChime: vi.fn(),
    mockUserRef: {
      current: {
        id: 1,
        name: 'Rajeshwar Rao',
        email: 'owner@spicecourtyard.local',
        role: 'OWNER',
        shift: 'Morning (10:00 – 22:00)',
        twoFactorEnabled: true,
        mustEnrollTwoFactor: false,
      },
    },
  };
});

vi.mock('../context/AuthContext.jsx', () => ({
  useAuth: () => ({
    user: mockUserRef.current,
    isAuthenticated: true,
    loading: false,
    isLoggingOut: false,
    isDevMock: false,
    securityNotice: null,
    clearSecurityNotice: vi.fn(),
    logout: vi.fn(),
    switchMockRole: vi.fn(),
  }),
}));

vi.mock('../utils/api.js', () => ({
  apiFetch: (...args) => mockApiFetch(...args),
  getAccessToken: () => 'test-token',
}));

vi.mock('../services/attendanceLeaveApi.js', () => ({
  fetchMyAttendance: (...args) => mockFetchMyAttendance(...args),
  fetchMyLeaves: (...args) => mockFetchMyLeaves(...args),
  selfCheckIn: (...args) => mockSelfCheckIn(...args),
  selfCheckOut: (...args) => mockSelfCheckOut(...args),
}));

vi.mock('../utils/socket.js', () => ({
  createStaffSocket: () => mockSocket,
}));

vi.mock('../utils/sound.js', async () => {
  const actual = await vi.importActual('../utils/sound.js');
  return {
    ...actual,
    playAlertChime: (...args) => {
      mockPlayAlertChime(...args);
      return actual.playAlertChime(...args);
    },
  };
});

import KitchenDashboardPage from './KitchenDashboardPage.jsx';
import StaffHomePage from './StaffHomePage.jsx';
import WaiterDashboardPage from './WaiterDashboardPage.jsx';
import { ToastProvider } from '../components/ui/ToastProvider.jsx';
import { playAlertChime, resetAlertChimeCooldown } from '../utils/sound.js';

function renderWithRouter(ui, initialEntry = '/staff') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ToastProvider>{ui}</ToastProvider>
    </MemoryRouter>
  );
}

describe('Step 2A — StaffHomePage Role-Aware Dashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    socketHandlers.clear();
    resetAlertChimeCooldown();
    mockFetchMyAttendance.mockResolvedValue({ records: [] });
    mockFetchMyLeaves.mockResolvedValue({ leaves: [] });
    mockSelfCheckIn.mockResolvedValue({ success: true });
    mockSelfCheckOut.mockResolvedValue({ success: true });
  });

  it('renders OWNER priorities, supports self check-in/out without other staff actions, and hides release notes', async () => {
    const user = userEvent.setup();
    mockUserRef.current = {
      id: 1,
      name: 'Rajeshwar Rao',
      email: 'owner@spicecourtyard.local',
      role: 'OWNER',
      shift: 'Morning',
      twoFactorEnabled: true,
      mustEnrollTwoFactor: false,
    };

    mockApiFetch.mockImplementation(async (url) => {
      if (url.startsWith('/api/owner/analytics')) {
        return { summary: { totalRevenue: { current: '245000.00' }, paidBillsCount: { current: 184 } } };
      }
      if (url === '/api/receptionist/dashboard') {
        return { overview: { pendingApprovalOrders: 2, occupiedTables: 4, pendingWaiterAssignments: 1 } };
      }
      if (url === '/api/attendance/today') {
        return { summary: { totalStaff: 6, presentCount: 4, lateCount: 1, halfDayCount: 0, onLeaveCount: 1, unmarkedCount: 0, missingCheckoutCount: 1 } };
      }
      if (url === '/api/owner/abandoned-sessions') {
        return { sessions: [{ id: 1 }] };
      }
      return { orders: [] };
    });

    const { unmount } = renderWithRouter(<StaffHomePage />, '/staff');

    expect(await screen.findByText(/Welcome, Rajeshwar Rao/i)).toBeInTheDocument();
    expect(screen.queryByText(/Phase 9/i)).not.toBeInTheDocument();
    expect(await screen.findByText(/Paid Revenue \(This Month\)/i)).toBeInTheDocument();
    expect(screen.getByText(/₹2,45,000\.00/)).toBeInTheDocument();
    expect(screen.getByText(/Staff Attendance Today/i)).toBeInTheDocument();

    // Self Check In triggers strictly /api/attendance/me/check-in via selfCheckIn
    await user.click(screen.getByRole('button', { name: 'Check In' }));
    expect(mockSelfCheckIn).toHaveBeenCalledTimes(1);
    expect(mockApiFetch).not.toHaveBeenCalledWith('/api/attendance/check-in', expect.anything());

    unmount();
    expect(mockSocket.disconnect).toHaveBeenCalled();
  });

  it('renders RECEPTIONIST, CHEF, and WAITER role-specific priorities cleanly', async () => {
    // RECEPTIONIST
    mockUserRef.current = { id: 2, name: 'Priya Nair', email: 'rec@test.local', role: 'RECEPTIONIST', twoFactorEnabled: true };
    mockApiFetch.mockImplementation(async (url) => {
      if (url === '/api/receptionist/dashboard') {
        return {
          overview: { occupiedTables: 3, availableTables: 4, totalTables: 8, pendingApprovalOrders: 1, awaitingBillTables: 1, pendingWaiterAssignments: 1, activeOrders: 5, readyOrders: 1, missingCheckoutStaffCount: 0 },
          revenue: { pendingBillsCount: 2, todayPaidRevenue: '4500.00' },
        };
      }
      return { orders: [] };
    });
    const r1 = renderWithRouter(<StaffHomePage />, '/staff');
    expect(await screen.findByText(/Occupied Tables/i)).toBeInTheDocument();
    expect(screen.getByText(/Billing Tasks/i)).toBeInTheDocument();
    r1.unmount();

    // CHEF
    mockUserRef.current = { id: 3, name: 'Vikram Menon', email: 'chef@test.local', role: 'CHEF', twoFactorEnabled: false };
    mockApiFetch.mockImplementation(async (url) => {
      if (url === '/api/orders/kitchen') {
        return {
          waiting: [{ id: 10, orderNumber: 'ORD-00010', tableNumber: 4, status: 'WAITING', createdAt: new Date().toISOString(), items: [{ quantity: 1, name: 'Butter Chicken' }] }],
          preparing: [],
          ready: [],
        };
      }
      if (url.startsWith('/api/menu/items')) return { items: [{ id: 9, name: 'Mutton Seekh' }] };
      return { orders: [] };
    });
    const r2 = renderWithRouter(<StaffHomePage />, '/staff');
    expect(await screen.findByText(/Preparation Priorities/i)).toBeInTheDocument();
    expect(screen.getByText(/Sold-Out Dishes/i)).toBeInTheDocument();
    r2.unmount();

    // WAITER
    mockUserRef.current = { id: 4, name: 'Karthik Gowda', email: 'waiter@test.local', role: 'WAITER', twoFactorEnabled: false };
    mockApiFetch.mockImplementation(async (url) => {
      if (url === '/api/orders/waiter') {
        return {
          tables: [{ sessionId: 1, tableNumber: 3, guestName: 'Neha Kapoor', billRequested: true, activeOrderCount: 1 }],
          readyOrders: [{ id: 12 }],
          recentAlerts: [],
        };
      }
      if (url === '/api/orders/pending') return { orders: [{ id: 15 }] };
      return { orders: [] };
    });
    const r3 = renderWithRouter(<StaffHomePage />, '/staff');
    expect(await screen.findByText(/Active Service Tasks/i)).toBeInTheDocument();
    expect(screen.getByText(/Bill Requests/i)).toBeInTheDocument();
    r3.unmount();
  });
});

describe('Step 2A — WaiterDashboardPage Workflow & Alert Dedup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    socketHandlers.clear();
    resetAlertChimeCooldown();
    mockUserRef.current = { id: 4, name: 'Karthik Gowda', email: 'waiter@test.local', role: 'WAITER', twoFactorEnabled: false };
  });

  it('supports reject/approve, bill-requested billing link, dismissible alerts, double-click prevention, and unmount cleanup', async () => {
    const user = userEvent.setup();
    let resolveServe;
    mockApiFetch.mockImplementation((url) => {
      if (url === '/api/orders/waiter') {
        return Promise.resolve({
          tables: [
            {
              sessionId: 502,
              tableNumber: 3,
              tableLabel: 'Fountain Side',
              guestName: 'Neha Kapoor',
              billRequested: true,
              activeOrderCount: 1,
              orders: [
                {
                  id: 1005,
                  orderNumber: 'ORD-01005',
                  status: 'READY',
                  statusLabel: 'Ready',
                  items: [{ id: 1, name: 'Biryani', quantity: 2 }],
                },
              ],
            },
          ],
          readyOrders: [
            {
              id: 1005,
              orderNumber: 'ORD-01005',
              tableNumber: 3,
              guestName: 'Neha Kapoor',
              items: [{ id: 1, name: 'Biryani', quantity: 2 }],
            },
          ],
          recentAlerts: [
            { id: 'al-1', type: 'CALL_WAITER', tableNumber: 3, note: 'Water', at: new Date().toISOString() },
          ],
        });
      }
      if (url === '/api/orders/pending') {
        return Promise.resolve({
          orders: [
            {
              id: 1004,
              orderNumber: 'ORD-01004',
              tableNumber: 5,
              guestName: 'Divya Krishnan',
              totals: { grandTotal: '640.00' },
              items: [{ id: 7, name: 'Dal Makhani', quantity: 1 }],
            },
          ],
        });
      }
      if (url === '/api/orders/1005/mark-served') {
        return new Promise((res) => {
          resolveServe = res;
        });
      }
      return Promise.resolve({ success: true });
    });

    const { unmount } = renderWithRouter(<WaiterDashboardPage />, '/staff/waiter');

    // Bill Requested banner + Billing workflow link
    expect(await screen.findByLabelText('Bill requests')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open Billing Workflow/i })).toHaveAttribute('href', '/staff/billing');

    // Dismiss recent alert
    await user.click(screen.getByRole('button', { name: 'Dismiss recent alert' }));
    expect(screen.queryByText(/called for waiter/i)).not.toBeInTheDocument();

    // Prevent duplicate rapid clicks on Mark Served while in flight
    const serveBtn = screen.getByRole('button', { name: 'Mark Served' });
    await user.click(serveBtn);
    await user.click(serveBtn);
    const serveCalls = mockApiFetch.mock.calls.filter(([u]) => u === '/api/orders/1005/mark-served');
    expect(serveCalls).toHaveLength(1);
    await act(async () => {
      resolveServe({ success: true });
    });

    // Reject pending order via accessible modal
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Reason/i), 'Kitchen out of stock');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm Reject' }));
    expect(mockApiFetch).toHaveBeenCalledWith(
      '/api/orders/1004/reject',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ reason: 'Kitchen out of stock' }),
      })
    );

    // Chime deduplication prevents rapid duplicate chimes for same event
    const origAudioCtx = window.AudioContext;
    const audioCtorSpy = vi.fn(function MockAudioCtx() {
      return {
        currentTime: 0,
        destination: {},
        createOscillator: () => ({
          type: 'sine',
          frequency: { setValueAtTime: vi.fn() },
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        }),
        createGain: () => ({
          gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
        }),
      };
    });
    window.AudioContext = audioCtorSpy;
    try {
      const first = playAlertChime('urgent');
      const second = playAlertChime('urgent');
      expect(first).toBe(true);
      expect(second).toBe(false);
      expect(audioCtorSpy).toHaveBeenCalledTimes(1);
    } finally {
      window.AudioContext = origAudioCtx;
    }

    // Unmount cleans up subscriptions and disconnects socket
    unmount();
    expect(mockSocket.off).toHaveBeenCalled();
    expect(mockSocket.disconnect).toHaveBeenCalled();
  });
});

describe('Step 2A — KitchenDashboardPage Filters, Delays & Transitions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    socketHandlers.clear();
    resetAlertChimeCooldown();
    mockUserRef.current = { id: 3, name: 'Vikram Menon', email: 'chef@test.local', role: 'CHEF', twoFactorEnabled: false };
  });

  it('filters by status tab, highlights delayed tickets and sold-out items, and prevents duplicate transitions', async () => {
    const user = userEvent.setup();
    const old25m = new Date(Date.now() - 25 * 60000).toISOString();
    const recent3m = new Date(Date.now() - 3 * 60000).toISOString();

    let resolvePrep;
    mockApiFetch.mockImplementation((url) => {
      if (url === '/api/orders/kitchen') {
        return Promise.resolve({
          waiting: [
            {
              id: 201,
              orderNumber: 'ORD-00201',
              tableNumber: 2,
              guestName: 'Aarav',
              status: 'WAITING',
              createdAt: old25m,
              items: [{ id: 1, menuItemId: 4, name: 'Mutton Seekh Kebab', quantity: 2 }],
            },
          ],
          preparing: [
            {
              id: 202,
              orderNumber: 'ORD-00202',
              tableNumber: 5,
              guestName: 'Neha',
              status: 'PREPARING',
              createdAt: recent3m,
              items: [{ id: 2, menuItemId: 5, name: 'Butter Chicken', quantity: 1 }],
            },
          ],
          ready: [],
        });
      }
      if (url.startsWith('/api/menu/items')) {
        return Promise.resolve({
          items: [
            { id: 4, name: 'Mutton Seekh Kebab', categoryName: 'Starters', isVeg: false, available: false },
            { id: 5, name: 'Butter Chicken', categoryName: 'Mains', isVeg: false, available: true },
          ],
        });
      }
      if (url === '/api/orders/201/start-preparing') {
        return new Promise((res) => {
          resolvePrep = res;
        });
      }
      return Promise.resolve({ success: true });
    });

    const { unmount } = renderWithRouter(<KitchenDashboardPage />, '/staff/kitchen');

    expect(await screen.findByText('ORD-00201 · Aarav')).toBeInTheDocument();
    expect(screen.getByText(/Delayed 20m\+/i)).toBeInTheDocument();
    expect(screen.getAllByText('Sold Out').length).toBeGreaterThan(0);

    // Filter to Preparing tab only
    await user.click(screen.getByRole('tab', { name: /Preparing/i }));
    expect(screen.getByText('ORD-00202 · Neha')).toBeInTheDocument();
    expect(screen.queryByText('ORD-00201 · Aarav')).not.toBeInTheDocument();

    // Switch back to Waiting tab and test duplicate click guard on Start Preparing
    await user.click(screen.getByRole('tab', { name: /Waiting/i }));
    const prepBtn = await screen.findByRole('button', { name: 'Start Preparing' });
    await user.click(prepBtn);
    await user.click(prepBtn);
    expect(
      mockApiFetch.mock.calls.filter(([u]) => u === '/api/orders/201/start-preparing')
    ).toHaveLength(1);
    await act(async () => {
      resolvePrep({ success: true });
    });

    // Open Sold-Out modal and close via Escape
    await user.click(screen.getByRole('button', { name: /Sold-Out Controls/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    unmount();
    expect(mockSocket.disconnect).toHaveBeenCalled();
  });
});
