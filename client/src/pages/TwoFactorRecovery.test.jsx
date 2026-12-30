import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProtectedRoute from '../components/ProtectedRoute.jsx';
import StaffTwoFactorPanel from '../components/security/StaffTwoFactorPanel.jsx';
import { AuthProvider } from '../context/AuthContext.jsx';
import LoginPage from './LoginPage.jsx';
import SecuritySettingsPage from './SecuritySettingsPage.jsx';

const mockApiFetch = vi.fn();
const mockPerformSilentRefresh = vi.fn();
const mockEnsureCsrfToken = vi.fn(async () => 'csrf-m8');
const mockSetAccessToken = vi.fn();
const mockSetCsrfToken = vi.fn();
const mockClearAuthTokens = vi.fn();
const mockBumpAuthEpoch = vi.fn();
const mockNotifyAuthLogout = vi.fn();
const mockDisconnectAllStaffSockets = vi.fn();

vi.mock('../utils/api.js', () => ({
  apiFetch: (...args) => mockApiFetch(...args),
  performSilentRefresh: (...args) => mockPerformSilentRefresh(...args),
  ensureCsrfToken: (...args) => mockEnsureCsrfToken(...args),
  setAccessToken: (...args) => mockSetAccessToken(...args),
  setCsrfToken: (...args) => mockSetCsrfToken(...args),
  getAccessToken: () => 'tok-test',
  clearAuthTokens: (...args) => mockClearAuthTokens(...args),
  bumpAuthEpoch: (...args) => mockBumpAuthEpoch(...args),
  notifyAuthLogout: (...args) => mockNotifyAuthLogout(...args),
  setUnauthorizedHandler: vi.fn(),
  subscribeAuthLogout: () => () => {},
}));

vi.mock('../utils/socket.js', () => ({
  disconnectAllStaffSockets: (...args) => mockDisconnectAllStaffSockets(...args),
  createStaffSocket: () => ({ on: vi.fn(), disconnect: vi.fn() }),
}));

const SAMPLE_CODES = [
  '11111-22222-33333-44444',
  '55555-66666-77777-88888',
  'AAAAA-BBBBB-CCCCC-DDDDD',
  'EEEEE-FFFFF-00000-11111',
  '12345-67890-ABCDE-F1234',
  '99999-88888-77777-66666',
  'AB12C-DE34F-56789-0ABCD',
  'FE01D-CB23A-98765-43210',
];

function renderApp(initialEntry, routes) {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>{routes}</Routes>
      </MemoryRouter>
    </AuthProvider>
  );
}

describe('Phase 3 M8.2C — Frontend 2FA Recovery & Security UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    mockApiFetch.mockReset();
    mockPerformSilentRefresh.mockReset();
  });

  it('1. Allows all 4 roles on /staff/security and hides Receptionist link from CHEF/WAITER', async () => {
    for (const role of ['OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER']) {
      mockPerformSilentRefresh.mockResolvedValueOnce({
        accessToken: 'tok',
        user: { id: 1, name: `Test ${role}`, email: `${role.toLowerCase()}@test.local`, role, twoFactorEnabled: false, mustEnrollTwoFactor: false },
      });
      mockApiFetch.mockImplementation((url) => {
        if (url === '/api/auth/me') {
          return Promise.resolve({
            user: { id: 1, name: `Test ${role}`, email: `${role.toLowerCase()}@test.local`, role, twoFactorEnabled: false, mustEnrollTwoFactor: false },
          });
        }
        return Promise.resolve({ orders: [] });
      });

      const { unmount } = renderApp(
        '/staff/security',
        <Route
          path="/staff/security"
          element={
            <ProtectedRoute allowedRoles={['OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER']}>
              <SecuritySettingsPage />
            </ProtectedRoute>
          }
        />
      );

      expect(await screen.findByText(/Security & Two-Factor Authentication/i)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Security & 2FA' })).toBeInTheDocument();
      if (role === 'CHEF' || role === 'WAITER') {
        expect(screen.queryByRole('link', { name: 'Receptionist' })).not.toBeInTheDocument();
      } else {
        expect(screen.getByRole('link', { name: 'Receptionist' })).toBeInTheDocument();
      }
      unmount();
    }
  });

  it('2. Redirects mustEnrollTwoFactor users for all 4 roles to /staff/security without loop', async () => {
    for (const role of ['OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER']) {
      const forcedUser = {
        id: 2,
        name: `Forced ${role}`,
        email: `forced-${role.toLowerCase()}@test.local`,
        role,
        twoFactorEnabled: false,
        mustEnrollTwoFactor: true,
      };
      mockPerformSilentRefresh.mockResolvedValueOnce({ accessToken: 'tok', user: forcedUser });
      mockApiFetch.mockImplementation((url) => {
        if (url === '/api/auth/me') return Promise.resolve({ user: forcedUser });
        return Promise.resolve({ orders: [] });
      });

      const { unmount } = renderApp(
        '/staff/menu',
        <>
          <Route
            path="/staff/menu"
            element={
              <ProtectedRoute allowedRoles={['OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER']}>
                <div>Operational Menu Page</div>
              </ProtectedRoute>
            }
          />
          <Route
            path="/staff/security"
            element={
              <ProtectedRoute allowedRoles={['OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER']}>
                <SecuritySettingsPage />
              </ProtectedRoute>
            }
          />
        </>
      );

      expect(await screen.findByText(/Two-Factor Authentication Enrollment Required/i)).toBeInTheDocument();
      expect(screen.queryByText('Operational Menu Page')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Update Password' })).toBeInTheDocument();
      unmount();
    }
  });

  it('3. Password-confirmed setup, cancel, enable, one-time recovery codes & zero browser storage leakage', async () => {
    const baseUser = {
      id: 10,
      name: 'Chef Test',
      email: 'chef@test.local',
      role: 'CHEF',
      twoFactorEnabled: false,
      mustEnrollTwoFactor: true,
    };
    mockPerformSilentRefresh.mockResolvedValueOnce({ accessToken: 'tok-old', user: baseUser });
    mockApiFetch.mockImplementation((url) => {
      if (url === '/api/auth/me') return Promise.resolve({ user: baseUser });
      if (url === '/api/auth/2fa/setup') {
        return Promise.resolve({
          qrDataUrl: 'data:image/png;base64,FAKEQR',
          manualEntryKey: 'JBSWY3DPEHPK3PXP',
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
        });
      }
      if (url === '/api/auth/2fa/setup/cancel') {
        return Promise.resolve({ cancelled: true });
      }
      if (url === '/api/auth/2fa/enable') {
        return Promise.resolve({
          twoFactorEnabled: true,
          mustEnrollTwoFactor: false,
          recoveryCodes: SAMPLE_CODES,
          remainingRecoveryCodes: 8,
          accessToken: 'tok-rotated',
          csrfToken: 'csrf-rotated',
          user: { ...baseUser, twoFactorEnabled: true, mustEnrollTwoFactor: false, remainingRecoveryCodes: 8 },
        });
      }
      return Promise.resolve({});
    });

    renderApp(
      '/staff/security',
      <Route path="/staff/security" element={<SecuritySettingsPage />} />
    );

    const pwInput = await screen.findByLabelText('Current Password');
    fireEvent.change(pwInput, { target: { value: 'StrongPass#2026!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Begin 2FA Setup' }));

    expect(await screen.findByText('JBSWY3DPEHPK3PXP')).toBeInTheDocument();
    expect(screen.getByAltText('2FA Authenticator QR Code')).toBeInTheDocument();

    // Cancel calls server endpoint
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Setup' }));
    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith('/api/auth/2fa/setup/cancel', { method: 'POST' });
    });

    // Re-initiate and enable
    fireEvent.change(await screen.findByLabelText('Current Password'), {
      target: { value: 'StrongPass#2026!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Begin 2FA Setup' }));
    const codeInput = await screen.findByLabelText(/Enter the 6-digit verification code/i);
    fireEvent.change(codeInput, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify & Enable 2FA' }));

    expect(await screen.findByText('11111-22222-33333-44444')).toBeInTheDocument();
    expect(mockSetAccessToken).toHaveBeenCalledWith('tok-rotated');

    // Verify ZERO secrets stored in browser storage
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);

    // Dismiss one-time codes
    fireEvent.click(screen.getByRole('button', { name: 'I Have Saved These Codes' }));
    expect(screen.queryByText('11111-22222-33333-44444')).not.toBeInTheDocument();
  });

  it('4. Supports recovery-code regeneration and recovery-code-assisted disable', async () => {
    const enabledUser = {
      id: 11,
      name: 'Rec Test',
      email: 'rec@test.local',
      role: 'RECEPTIONIST',
      twoFactorEnabled: true,
      remainingRecoveryCodes: 2,
      twoFactorRecoveryCodesGeneratedAt: '2026-12-20T10:00:00Z',
    };
    mockPerformSilentRefresh.mockResolvedValueOnce({ accessToken: 'tok', user: enabledUser });
    mockApiFetch.mockImplementation((url) => {
      if (url === '/api/auth/me') return Promise.resolve({ user: enabledUser });
      if (url === '/api/auth/2fa/recovery-codes/regenerate') {
        return Promise.resolve({
          recoveryCodes: SAMPLE_CODES,
          remainingRecoveryCodes: 8,
          generatedAt: new Date().toISOString(),
        });
      }
      if (url === '/api/auth/2fa/disable') {
        return Promise.resolve({
          twoFactorEnabled: false,
          usedRecovery: true,
          accessToken: 'tok-disabled',
          csrfToken: 'csrf-disabled',
          user: { ...enabledUser, twoFactorEnabled: false, remainingRecoveryCodes: 0 },
        });
      }
      return Promise.resolve({ orders: [] });
    });

    renderApp(
      '/staff/security',
      <Route path="/staff/security" element={<SecuritySettingsPage />} />
    );

    expect(await screen.findByText(/Low recovery codes:/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Current password for recovery code regeneration'), {
      target: { value: 'RecPass#2026!' },
    });
    fireEvent.change(screen.getByLabelText('6-digit authenticator code for regeneration'), {
      target: { value: '654321' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Regenerate Recovery Codes' }));
    expect(await screen.findByText('55555-66666-77777-88888')).toBeInTheDocument();

    // Disable using single-use recovery code
    fireEvent.click(screen.getByRole('button', { name: /Lost your phone\? Use a recovery code/i }));
    fireEvent.change(screen.getByLabelText('Current password to disable 2FA'), {
      target: { value: 'RecPass#2026!' },
    });
    fireEvent.change(screen.getByLabelText('Single-use recovery code to disable 2FA'), {
      target: { value: SAMPLE_CODES[0] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Disable 2FA' }));

    expect(await screen.findByText(/disabled using your recovery code/i)).toBeInTheDocument();
    expect(mockSetAccessToken).toHaveBeenCalledWith('tok-disabled');
  });

  it('5. LoginPage handles recovery login usedRecovery warning & resets on CHALLENGE_INVALIDATED', async () => {
    mockPerformSilentRefresh.mockResolvedValueOnce(null);
    const userObj = {
      id: 21,
      name: 'Owner User',
      email: 'owner@test.local',
      role: 'OWNER',
      twoFactorEnabled: true,
      remainingRecoveryCodes: 7,
    };
    let verifyCall = 0;
    mockApiFetch.mockImplementation((url) => {
      if (url === '/api/auth/login') {
        return Promise.resolve({
          requires2FA: true,
          challengeToken: 'ch-token-123456',
          user: { name: 'Owner User', role: 'OWNER' },
        });
      }
      if (url === '/api/auth/2fa/verify-login') {
        verifyCall += 1;
        if (verifyCall === 1) {
          const err = new Error('2FA verification session was invalidated. Please sign in again.');
          err.code = 'CHALLENGE_INVALIDATED';
          err.status = 401;
          return Promise.reject(err);
        }
        return Promise.resolve({
          accessToken: 'tok-after-rec',
          csrfToken: 'csrf-after-rec',
          user: userObj,
          usedRecovery: true,
          remainingRecoveryCodes: 7,
        });
      }
      if (url === '/api/auth/me') return Promise.resolve({ user: userObj });
      return Promise.resolve({ orders: [] });
    });

    renderApp(
      '/login',
      <>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/staff/security" element={<SecuritySettingsPage />} />
      </>
    );

    fireEvent.change(await screen.findByLabelText('Email or Phone Number'), {
      target: { value: 'owner@test.local' },
    });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'OwnerPass#2026!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Use a recovery code' }));
    expect(screen.getByText(/works only once/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Recovery Code'), {
      target: { value: SAMPLE_CODES[0] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Verify & Continue' }));

    // Invalidated challenge returns to sign-in form
    expect(await screen.findByRole('alert')).toHaveTextContent(/2FA verification session was invalidated/i);
    expect(screen.getByRole('button', { name: 'Sign In' })).toBeInTheDocument();

    // Sign in again and succeed with recovery code -> lands on /staff/security with warning banner
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'OwnerPass#2026!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Use a recovery code' }));
    fireEvent.change(screen.getByLabelText('Recovery Code'), {
      target: { value: SAMPLE_CODES[1] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Verify & Continue' }));

    expect(await screen.findByText(/You signed in with a single-use recovery code/i)).toBeInTheDocument();
    expect(screen.getByText(/Remaining recovery codes: 7/i)).toBeInTheDocument();
  });

  it('6. Owner StaffTwoFactorPanel blocks self & co-owner reset, validates step-up auth, and resets staff', async () => {
    const ownerUser = {
      id: 1,
      name: 'Main Owner',
      email: 'owner@test.local',
      role: 'OWNER',
      twoFactorEnabled: true,
    };
    const staffList = [
      ownerUser,
      { id: 2, name: 'Co Owner', email: 'co@test.local', role: 'OWNER', twoFactorEnabled: true, employmentStatus: 'ACTIVE' },
      { id: 3, name: 'Priya Rec', email: 'priya@test.local', role: 'RECEPTIONIST', twoFactorEnabled: true, employmentStatus: 'ACTIVE' },
    ];
    mockPerformSilentRefresh.mockResolvedValueOnce({ accessToken: 'tok-owner', user: ownerUser });
    mockApiFetch.mockImplementation((url, opts) => {
      if (url.startsWith('/api/owner/employees') && (!opts || opts.method !== 'POST')) {
        return Promise.resolve({ employees: staffList });
      }
      if (url === '/api/owner/employees/3/reset-2fa') {
        return Promise.resolve({
          twoFactorReset: true,
          lockoutCleared: true,
          mustEnrollTwoFactor: true,
          employee: { ...staffList[2], twoFactorEnabled: false, mustEnrollTwoFactor: true },
        });
      }
      return Promise.resolve({});
    });

    renderApp('/owner', <Route path="/owner" element={<StaffTwoFactorPanel />} />);

    expect(await screen.findByText('Priya Rec')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Self (Blocked)' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Owner (Blocked)' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Reset 2FA' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    // Submit without confirmation -> shows error
    fireEvent.change(screen.getByLabelText(/Reason/i), { target: { value: 'Verified lost phone' } });
    fireEvent.change(screen.getByLabelText('Your Owner Password'), { target: { value: 'OwnerPass#2026!' } });
    fireEvent.change(screen.getByLabelText('Your 6-Digit Authenticator Code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm 2FA Reset' }));
    expect(await screen.findByText(/Confirm that you understand/i)).toBeInTheDocument();

    // Check confirmation and submit
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm 2FA Reset' }));
    expect(await screen.findByText(/2FA reset completed for Priya Rec/i)).toBeInTheDocument();
  });

  it('7. Owner StaffTwoFactorPanel displays Not Enrolled / Enrollment Required / Enabled and initiates Start 2FA', async () => {
    const ownerUser = {
      id: 1,
      name: 'Main Owner',
      email: 'owner@test.local',
      role: 'OWNER',
      twoFactorEnabled: false,
    };
    const staffList = [
      ownerUser,
      { id: 3, name: 'Priya Rec', email: 'priya@test.local', role: 'RECEPTIONIST', twoFactorEnabled: true, mustEnrollTwoFactor: false, employmentStatus: 'ACTIVE', active: true },
      { id: 4, name: 'Vikram Chef', email: 'chef@test.local', role: 'CHEF', twoFactorEnabled: false, mustEnrollTwoFactor: false, employmentStatus: 'ACTIVE', active: true },
      { id: 5, name: 'Karthik Waiter', email: 'waiter@test.local', role: 'WAITER', twoFactorEnabled: false, mustEnrollTwoFactor: true, employmentStatus: 'ACTIVE', active: true },
    ];
    mockPerformSilentRefresh.mockResolvedValueOnce({ accessToken: 'tok-owner', user: ownerUser });
    mockApiFetch.mockImplementation((url, opts) => {
      if (url.startsWith('/api/owner/employees') && (!opts || opts.method !== 'POST')) {
        return Promise.resolve({ employees: staffList });
      }
      if (url === '/api/owner/employees/4/require-2fa') {
        return Promise.resolve({
          enrollmentRequired: true,
          mustEnrollTwoFactor: true,
          sessionsRevoked: true,
          employee: { ...staffList[2], mustEnrollTwoFactor: true },
        });
      }
      return Promise.resolve({});
    });

    renderApp('/owner', <Route path="/owner" element={<StaffTwoFactorPanel />} />);

    expect(await screen.findByText('Vikram Chef')).toBeInTheDocument();
    expect(screen.getByText('Enabled')).toBeInTheDocument();
    expect(screen.getByText('Enrollment Required')).toBeInTheDocument();
    expect(screen.getAllByText('Not Enrolled').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: 'Enrollment Pending' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Start 2FA' }));
    expect(screen.getByText(/Start 2FA Enrollment for Vikram Chef/i)).toBeInTheDocument();
    expect(screen.getByText(/never see their secret or recovery codes/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Reason/i), { target: { value: 'Mandatory security policy' } });
    fireEvent.change(screen.getByLabelText('Your Owner Password'), { target: { value: 'OwnerPass#2026!' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Start 2FA' }));

    expect(await screen.findByText(/Mandatory 2FA enrollment initiated for Vikram Chef/i)).toBeInTheDocument();
  });
});
