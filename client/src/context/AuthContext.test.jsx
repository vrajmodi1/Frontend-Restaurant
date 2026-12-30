import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProtectedRoute from '../components/ProtectedRoute.jsx';
import { AuthProvider, useAuth } from './AuthContext.jsx';

const mockPerformSilentRefresh = vi.fn();
const mockApiFetch = vi.fn();
const mockEnsureCsrfToken = vi.fn(async () => 'csrf-test');
const mockNotifyAuthLogout = vi.fn();
const mockClearAuthTokens = vi.fn();
const mockBumpAuthEpoch = vi.fn();
const mockSetAccessToken = vi.fn();
const mockSetCsrfToken = vi.fn();
const mockDisconnectAllStaffSockets = vi.fn();

vi.mock('../utils/api.js', () => ({
  apiFetch: (...args) => mockApiFetch(...args),
  bumpAuthEpoch: (...args) => mockBumpAuthEpoch(...args),
  clearAuthTokens: (...args) => mockClearAuthTokens(...args),
  ensureCsrfToken: (...args) => mockEnsureCsrfToken(...args),
  notifyAuthLogout: (...args) => mockNotifyAuthLogout(...args),
  performSilentRefresh: (...args) => mockPerformSilentRefresh(...args),
  setAccessToken: (...args) => mockSetAccessToken(...args),
  setCsrfToken: (...args) => mockSetCsrfToken(...args),
  setUnauthorizedHandler: vi.fn(),
  subscribeAuthLogout: () => () => {},
}));

vi.mock('../utils/socket.js', () => ({
  disconnectAllStaffSockets: (...args) => mockDisconnectAllStaffSockets(...args),
}));

function ProtectedWithLogout() {
  const { logout, isLoggingOut } = useAuth();
  const navigate = useNavigate();
  async function onSignOut() {
    await logout();
    navigate('/login', { replace: true });
  }
  return (
    <div>
      <span>Protected Inventory</span>
      <button type="button" disabled={isLoggingOut} onClick={onSignOut}>
        Sign out
      </button>
    </div>
  );
}

describe('AuthProvider + ProtectedRoute refresh persistence & logout', () => {
  beforeEach(() => {
    mockPerformSilentRefresh.mockReset();
    mockApiFetch.mockReset();
    mockEnsureCsrfToken.mockClear();
    mockNotifyAuthLogout.mockClear();
    mockClearAuthTokens.mockClear();
    mockBumpAuthEpoch.mockClear();
    mockSetAccessToken.mockClear();
    mockSetCsrfToken.mockClear();
    mockDisconnectAllStaffSockets.mockClear();
  });

  it('waits for silent refresh before redirecting and restores authenticated staff view on refresh', async () => {
    let resolveRefresh;
    mockPerformSilentRefresh.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        })
    );

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/staff/inventory']}>
          <Routes>
            <Route path="/login" element={<div>Login Page</div>} />
            <Route
              path="/staff/inventory"
              element={
                <ProtectedRoute allowedRoles={['OWNER']}>
                  <div>Protected Inventory</div>
                </ProtectedRoute>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    expect(screen.getByText(/Checking staff session/i)).toBeInTheDocument();
    expect(screen.queryByText('Login Page')).not.toBeInTheDocument();

    resolveRefresh({
      accessToken: 'new-jwt',
      user: { id: 1, name: 'Owner', role: 'OWNER' },
    });

    await waitFor(() => expect(screen.getByText('Protected Inventory')).toBeInTheDocument());
    expect(screen.queryByText('Login Page')).not.toBeInTheDocument();
  });

  it('redirects to /login only after silent refresh returns null', async () => {
    mockPerformSilentRefresh.mockResolvedValueOnce(null);

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/staff/inventory']}>
          <Routes>
            <Route path="/login" element={<div>Login Page</div>} />
            <Route
              path="/staff/inventory"
              element={
                <ProtectedRoute allowedRoles={['OWNER']}>
                  <div>Protected Inventory</div>
                </ProtectedRoute>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByText('Login Page')).toBeInTheDocument());
  });

  it('logs out cleanly: calls API, disconnects sockets, clears tokens, notifies tabs, and blocks protected route', async () => {
    mockPerformSilentRefresh.mockResolvedValueOnce({
      accessToken: 'active-jwt',
      user: { id: 1, name: 'Owner', role: 'OWNER' },
    });
    mockApiFetch.mockResolvedValueOnce({ success: true });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/staff/inventory']}>
          <Routes>
            <Route path="/login" element={<div>Login Page</div>} />
            <Route
              path="/staff/inventory"
              element={
                <ProtectedRoute allowedRoles={['OWNER']}>
                  <ProtectedWithLogout />
                </ProtectedRoute>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByText('Protected Inventory')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() => expect(screen.getByText('Login Page')).toBeInTheDocument());
    expect(mockBumpAuthEpoch).toHaveBeenCalledTimes(1);
    expect(mockApiFetch).toHaveBeenCalledWith(
      '/api/auth/logout',
      { method: 'POST' },
      { retryOnExpire: false, retryOnCsrf: true }
    );
    expect(mockDisconnectAllStaffSockets).toHaveBeenCalled();
    expect(mockClearAuthTokens).toHaveBeenCalled();
    expect(mockSetAccessToken).toHaveBeenCalledWith(null);
    expect(mockSetCsrfToken).toHaveBeenCalledWith(null);
    expect(mockNotifyAuthLogout).toHaveBeenCalledTimes(1);
  });

  it('finishes local logout cleanly even when backend logout throws a network error', async () => {
    mockPerformSilentRefresh.mockResolvedValueOnce({
      accessToken: 'active-jwt',
      user: { id: 1, name: 'Owner', role: 'OWNER' },
    });
    mockApiFetch.mockRejectedValueOnce(new Error('Network offline'));

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/staff/inventory']}>
          <Routes>
            <Route path="/login" element={<div>Login Page</div>} />
            <Route
              path="/staff/inventory"
              element={
                <ProtectedRoute allowedRoles={['OWNER']}>
                  <ProtectedWithLogout />
                </ProtectedRoute>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByText('Protected Inventory')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() => expect(screen.getByText('Login Page')).toBeInTheDocument());
    expect(mockClearAuthTokens).toHaveBeenCalled();
    expect(mockDisconnectAllStaffSockets).toHaveBeenCalled();
    expect(mockNotifyAuthLogout).toHaveBeenCalledTimes(1);
  });
});
