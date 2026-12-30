import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import GuestOrderingPage from './GuestOrderingPage.jsx';

const mockGuestFetch = vi.fn();

vi.mock('../utils/socket.js', () => ({
  createGuestSocket: () => ({ on: vi.fn(), disconnect: vi.fn() }),
}));

vi.mock('../utils/api.js', () => ({
  guestFetch: (...args) => mockGuestFetch(...args),
}));

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

describe('GuestOrderingPage Place Order inline error & idempotent retry', () => {
  beforeEach(() => {
    sessionStorage.clear();
    mockGuestFetch.mockReset();
  });

  it('shows inline error inside Cart Drawer on timeout, stops loading, and reuses the same idempotency key on retry', async () => {
    const orderKeys = [];
    let attempt = 0;

    mockGuestFetch.mockImplementation(async (url, opts) => {
      if (url === '/api/orders/guest/menu') {
        return jsonResponse({
          restaurant: { name: 'Spice Courtyard', gstRate: '5.00' },
          session: { tableNumber: 2, guestName: 'Asha', status: 'OPEN' },
          categories: [{ id: 1, name: 'Starters' }],
          featured: [],
        });
      }
      if (url.startsWith('/api/orders/guest/menu/items')) {
        return jsonResponse({
          items: [{ id: 10, name: 'Paneer Tikka', price: '280.00', isVeg: true, available: true, categoryName: 'Starters' }],
        });
      }
      if (url === '/api/orders/guest' && (!opts?.method || opts.method === 'GET')) {
        return jsonResponse({ orders: [], summary: null });
      }
      if (url === '/api/bills/guest') {
        return jsonResponse({ bill: null, serviceChargeRate: '0.00' });
      }
      if (url === '/api/orders/guest' && opts?.method === 'POST') {
        attempt += 1;
        orderKeys.push(opts.headers['Idempotency-Key']);
        if (attempt === 1) {
          const err = new Error('Timed out');
          err.isTimeout = true;
          err.code = 'REQUEST_TIMEOUT';
          throw err;
        }
        return jsonResponse(
          {
            success: true,
            duplicate: false,
            order: { id: 99, orderNumber: 'ORD-00099', status: 'PENDING_APPROVAL' },
          },
          201
        );
      }
      throw new Error(`Unexpected url: ${url}`);
    });

    render(
      <MemoryRouter initialEntries={['/t/tok123/menu']}>
        <Routes>
          <Route path="/t/:qrToken/menu" element={<GuestOrderingPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('Paneer Tikka')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Add to Cart' }));
    fireEvent.click(screen.getByRole('button', { name: /View Cart & Order/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Place Order' }));

    // Drawer displays inline error (role="alert") AND stops loading cleanly
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(/Order request timed out\. Please check "My Orders" before retrying/i)
    );
    expect(screen.getByRole('button', { name: 'Place Order' })).not.toBeDisabled();

    // Retry reuses EXACT SAME idempotency key!
    fireEvent.click(screen.getByRole('button', { name: 'Place Order' }));
    await waitFor(() =>
      expect(screen.getByText(/Order ORD-00099 placed!/i)).toBeInTheDocument()
    );
    expect(orderKeys.length).toBe(2);
    expect(orderKeys[0]).toBe(orderKeys[1]);
  });
});
