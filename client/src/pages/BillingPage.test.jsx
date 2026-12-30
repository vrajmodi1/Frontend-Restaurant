import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import BillingPage from './BillingPage.jsx';

const mockApiFetch = vi.fn();

vi.mock('../context/AuthContext.jsx', () => ({
  useAuth: () => ({ user: { id: 1, name: 'Owner', role: 'OWNER' } }),
}));

vi.mock('../components/StaffLayout.jsx', () => ({
  default: ({ children }) => <div>{children}</div>,
}));

vi.mock('../utils/socket.js', () => ({
  createStaffSocket: () => ({ on: vi.fn(), disconnect: vi.fn() }),
}));

vi.mock('../utils/api.js', () => ({
  apiFetch: (...args) => mockApiFetch(...args),
  apiDownloadBlob: vi.fn(),
  getAccessToken: () => 'fake-token',
}));

const pendingBill = {
  id: 42,
  sessionId: 7,
  billNumber: 'INV-2026-0042',
  tableNumber: 3,
  guestName: 'Asha',
  sessionStatus: 'BILL_REQUESTED',
  subtotal: '200.00',
  discount: '0.00',
  serviceCharge: '0.00',
  cgst: '5.00',
  sgst: '5.00',
  total: '210.00',
  status: 'PENDING',
};

describe('BillingPage cash payment timeout safety', () => {
  beforeEach(() => {
    mockApiFetch.mockReset();
  });

  function mockInitialLoad(bill = pendingBill) {
    mockApiFetch.mockImplementation(async (url) => {
      if (url.startsWith('/api/bills?')) {
        return {
          bills: [bill],
          billRequests: [],
          summary: { paidBillCount: 0, pendingBillCount: 1, paidRevenue: '0.00', totalCgst: '0.00', totalSgst: '0.00' },
        };
      }
      if (url === '/api/menu/public/restaurant') {
        return { restaurant: { serviceChargeRate: '0.00' } };
      }
      if (url === '/api/feedback') {
        return { summary: { totalCount: 0, averageRating: '0.00' }, feedback: [] };
      }
      throw new Error(`Unexpected url: ${url}`);
    });
  }

  it('checks bill status after payment timeout and closes without retrying when server already marked bill PAID', async () => {
    mockInitialLoad();
    let payCalls = 0;
    let statusCalls = 0;
    const baseImpl = mockApiFetch.getMockImplementation();
    mockApiFetch.mockImplementation(async (url, opts) => {
      if (url === '/api/bills/42/pay' && opts?.method === 'POST') {
        payCalls += 1;
        const err = new Error('The request timed out before the server responded.');
        err.code = 'REQUEST_TIMEOUT';
        err.status = 408;
        err.isTimeout = true;
        throw err;
      }
      if (url === '/api/bills/42') {
        statusCalls += 1;
        return { bill: { ...pendingBill, status: 'PAID' } };
      }
      return baseImpl(url, opts);
    });

    render(
      <MemoryRouter>
        <BillingPage />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('INV-2026-0042')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Collect Cash' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Cash Paid' }));

    await waitFor(() =>
      expect(screen.getByText(/already PAID — no duplicate payment was recorded/i)).toBeInTheDocument()
    );
    expect(payCalls).toBe(1);
    expect(statusCalls).toBe(1);
  });

  it('keeps Confirm Cash Paid disabled if status check fails after timeout, and preserves idempotency key after verified PENDING retry', async () => {
    mockInitialLoad();
    const seenKeys = [];
    let statusShouldFail = true;
    let payShouldTimeout = true;
    const baseImpl = mockApiFetch.getMockImplementation();
    mockApiFetch.mockImplementation(async (url, opts) => {
      if (url === '/api/bills/42/pay' && opts?.method === 'POST') {
        seenKeys.push(opts.headers['Idempotency-Key']);
        if (payShouldTimeout) {
          payShouldTimeout = false;
          const err = new Error('Request timed out.');
          err.code = 'REQUEST_TIMEOUT';
          err.status = 408;
          err.isTimeout = true;
          throw err;
        }
        return {
          duplicate: false,
          bill: { ...pendingBill, status: 'PAID' },
          payment: { referenceNumber: 'PAY-2026-0001', changeReturned: '0.00' },
        };
      }
      if (url === '/api/bills/42') {
        if (statusShouldFail) {
          throw new Error('Network down');
        }
        return { bill: { ...pendingBill, status: 'PENDING' } };
      }
      return baseImpl(url, opts);
    });

    render(
      <MemoryRouter>
        <BillingPage />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('INV-2026-0042')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Collect Cash' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Cash Paid' }));

    // Status check failed -> Confirm Cash Paid MUST stay disabled until verified!
    await waitFor(() => expect(screen.getByRole('button', { name: 'Check Bill Status' })).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Confirm Cash Paid' })).toBeDisabled();

    // Now status check succeeds with PENDING -> button re-enabled and retries with EXACT SAME idempotency key!
    statusShouldFail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Check Bill Status' }));
    await waitFor(() => expect(screen.getByText(/still PENDING\. It is safe to retry/i)).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Confirm Cash Paid' })).not.toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Cash Paid' }));
    await waitFor(() => expect(screen.getByText(/PAY-2026-0001/)).toBeInTheDocument());
    expect(seenKeys.length).toBe(2);
    expect(seenKeys[0]).toBe(seenKeys[1]);
  });
});
