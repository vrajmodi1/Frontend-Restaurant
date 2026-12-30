import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Mock Recharts ResponsiveContainer in jsdom (zero-sized container warning avoidance)
vi.mock('recharts', async () => {
  const actual = await vi.importActual('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({ children }) => (
      <div style={{ width: 600, height: 300 }}>{children}</div>
    ),
  };
});

import * as mockConfig from './mockConfig.js';
import App from '../App.jsx';
import { AuthProvider } from '../context/AuthContext.jsx';
import { resetMockStore } from './mockApi.js';

function renderAt(initialPath = '/staff') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>
  );
}

describe('Local-Only Development Mock Mode', () => {
  beforeEach(() => {
    resetMockStore();
    window.sessionStorage.clear();
    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('cannot be activated in test or production builds by default', () => {
    expect(mockConfig.isDevMockMode()).toBe(false);
  });

  it('renders Staff Portal, allows navigation across all staff pages, and makes zero network fetch calls', async () => {
    vi.spyOn(mockConfig, 'isDevMockMode').mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const user = userEvent.setup();
    renderAt('/staff');

    const T = { timeout: 6000 };

    // Overview renders with Owner mock user & dev banner
    expect(await screen.findByText(/Welcome, Rajeshwar Rao/i, {}, T)).toBeInTheDocument();
    expect(screen.getByText(/LOCAL DEV MOCK MODE/i)).toBeInTheDocument();

    // Navigate to Owner Hub (Analytics, Employees, Attendance, Settings, Audit Logs)
    await user.click(screen.getAllByRole('link', { name: 'Owner Hub' })[0]);
    expect(await screen.findByText(/Owner Dashboard & Analytics/i, {}, T)).toBeInTheDocument();
    expect((await screen.findAllByText(/Paid Revenue/i, {}, T)).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Employees' }));
    expect((await screen.findAllByText('Rajeshwar Rao', {}, T)).length).toBeGreaterThan(0);
    expect((await screen.findAllByText('Karthik Gowda', {}, T)).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Attendance' }));
    expect(await screen.findByText(/Today's Attendance/i, {}, T)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    expect(await screen.findByDisplayValue('Spice Courtyard', {}, T)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Audit Logs' }));
    expect((await screen.findAllByText(/SETTINGS_UPDATED/i, {}, T)).length).toBeGreaterThan(0);

    // Navigate to Receptionist Hub
    await user.click(screen.getAllByRole('link', { name: 'Receptionist' })[0]);
    expect(await screen.findByRole('heading', { name: /Receptionist Dashboard/i }, T)).toBeInTheDocument();
    expect(await screen.findByText(/Total Tables/i, {}, T)).toBeInTheDocument();

    // Navigate to Tables & QR
    await user.click(screen.getAllByRole('link', { name: /Tables & QR/i })[0]);
    expect(await screen.findByRole('heading', { name: /Tables & QR Codes/i }, T)).toBeInTheDocument();
    expect((await screen.findAllByText(/Aarav Sharma/i, {}, T)).length).toBeGreaterThan(0);

    // Navigate to Billing
    await user.click(screen.getAllByRole('link', { name: 'Billing' })[0]);
    expect((await screen.findAllByText(/SC-2026-0411/i, {}, T)).length).toBeGreaterThan(0);

    // Navigate to Menu
    await user.click(screen.getAllByRole('link', { name: 'Menu' })[0]);
    expect((await screen.findAllByText(/Paneer Butter Masala/i, {}, T)).length).toBeGreaterThan(0);

    // Navigate to Inventory
    await user.click(screen.getAllByRole('link', { name: 'Inventory' })[0]);
    expect((await screen.findAllByText(/Basmati Rice \(Aged\)/i, {}, T)).length).toBeGreaterThan(0);

    // Navigate to My Attendance
    await user.click(screen.getAllByRole('link', { name: 'My Attendance' })[0]);
    expect(await screen.findByRole('button', { name: /My Attendance/i }, T)).toBeInTheDocument();

    // Navigate to Security & 2FA
    await user.click(screen.getAllByRole('link', { name: 'Security & 2FA' })[0]);
    expect(await screen.findByRole('heading', { name: /Security & Two-Factor Authentication/i }, T)).toBeInTheDocument();

    // Switch role to CHEF and open Kitchen KDS
    await user.click(screen.getByRole('button', { name: 'CHEF' }));
    expect(await screen.findByText(/Welcome, Vikramaditya Menon/i, {}, T)).toBeInTheDocument();
    await user.click(screen.getAllByRole('link', { name: 'Kitchen KDS' })[0]);
    expect(await screen.findByRole('heading', { name: /Kitchen Display/i }, T)).toBeInTheDocument();
    expect((await screen.findAllByText(/ORD-01002/i, {}, T)).length).toBeGreaterThan(0);

    // Switch role to WAITER and open Waiter Station
    await user.click(screen.getByRole('button', { name: 'WAITER' }));
    expect(await screen.findByText(/Welcome, Karthik Gowda/i, {}, T)).toBeInTheDocument();
    await user.click(screen.getAllByRole('link', { name: 'Waiter Station' })[0]);
    expect(await screen.findByRole('heading', { name: 'Waiter Station' }, T)).toBeInTheDocument();
    expect((await screen.findAllByText(/Ready to Serve/i, {}, T)).length).toBeGreaterThan(0);

    // Sign out -> renders Login page with dev role buttons
    await user.click(screen.getByRole('button', { name: /Sign out/i }));
    expect(await screen.findByText(/Local Dev Mock Mode/i, {}, T)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enter as OWNER' })).toBeInTheDocument();

    await waitFor(() => {
      expect(fetchSpy).not.toHaveBeenCalled();
    });
    expect(errorSpy).not.toHaveBeenCalled();
  }, 30000);
});
