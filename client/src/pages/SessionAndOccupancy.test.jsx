import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import GuestTableEntryPage from './GuestTableEntryPage.jsx';

vi.mock('../utils/socket.js', () => ({
  createGuestSocket: () => ({
    on: vi.fn(),
    disconnect: vi.fn(),
  }),
}));

const mockGuestFetch = vi.fn();
vi.mock('../utils/api.js', () => ({
  guestFetch: (...args) => mockGuestFetch(...args),
}));

describe('GuestTableEntryPage — occupied privacy & same-device resume', () => {
  beforeEach(() => {
    mockGuestFetch.mockReset();
  });

  it('shows exact occupied message with no check-in form or first-guest details for other guests', async () => {
    mockGuestFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        valid: true,
        restaurantName: 'Spice Courtyard',
        tableNumber: 4,
        tableLabel: 'Window',
        seats: 4,
        status: 'OCCUPIED',
        isOwnSession: false,
        message: 'This table is occupied. Please ask our staff.',
      }),
    });

    render(
      <MemoryRouter initialEntries={['/t/test-qr-token-1234567890']}>
        <Routes>
          <Route path="/t/:qrToken" element={<GuestTableEntryPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() =>
      expect(screen.getByText('This table is occupied. Please ask our staff.')).toBeInTheDocument()
    );
    expect(screen.queryByRole('button', { name: 'Check In to Table' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Assigned Waiter/i)).not.toBeInTheDocument();
  });

  it('resumes the same guest session directly when server validates their HttpOnly cookie', async () => {
    mockGuestFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        valid: true,
        restaurantName: 'Spice Courtyard',
        tableNumber: 4,
        tableLabel: 'Window',
        seats: 4,
        status: 'OCCUPIED',
        isOwnSession: true,
        session: {
          tableNumber: 4,
          tableLabel: 'Window',
          seats: 4,
          status: 'OPEN',
          guestName: 'Asha',
          waiterName: 'Kiran',
          pendingWaiterAssignment: false,
        },
      }),
    });

    render(
      <MemoryRouter initialEntries={['/t/test-qr-token-1234567890']}>
        <Routes>
          <Route path="/t/:qrToken" element={<GuestTableEntryPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText(/Welcome back, Asha/i)).toBeInTheDocument());
    expect(screen.getByRole('link', { name: /Browse Menu & Order/i })).toBeInTheDocument();
  });
});
