import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('config.js REST proxy & Socket.IO URL resolution', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('resolves API_BASE_URL to empty string in local development so REST calls use /api Vite proxy', async () => {
    vi.stubEnv('PROD', false);
    vi.stubEnv('DEV', true);
    vi.stubEnv('VITE_API_BASE_URL', '');
    vi.stubEnv('VITE_SOCKET_URL', '');

    const { API_BASE_URL, SOCKET_URL, apiUrl } = await import('../utils/config.js');

    expect(API_BASE_URL).toBe('');
    expect(apiUrl('/api/auth/login')).toBe('/api/auth/login');
    expect(apiUrl('api/menu/public/items')).toBe('/api/menu/public/items');
    expect(apiUrl('https://cdn.example.com/img.jpg')).toBe('https://cdn.example.com/img.jpg');
    expect(SOCKET_URL).toBe('http://localhost:5000');
  });

  it('resolves API_BASE_URL to empty string and SOCKET_URL to origin in production when unset', async () => {
    vi.stubEnv('PROD', true);
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_API_BASE_URL', '');
    vi.stubEnv('VITE_SOCKET_URL', '');

    const { API_BASE_URL, SOCKET_URL, apiUrl } = await import('../utils/config.js');

    expect(API_BASE_URL).toBe('');
    expect(apiUrl('/api/auth/refresh')).toBe('/api/auth/refresh');
    expect(SOCKET_URL).toBe(window.location.origin);
  });

  it('preserves explicit VITE_API_BASE_URL and VITE_SOCKET_URL overrides cleanly', async () => {
    vi.stubEnv('PROD', false);
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.spicecourtyard.in///');
    vi.stubEnv('VITE_SOCKET_URL', 'https://ws.spicecourtyard.in/');

    const { API_BASE_URL, SOCKET_URL, apiUrl } = await import('../utils/config.js');

    expect(API_BASE_URL).toBe('https://api.spicecourtyard.in');
    expect(SOCKET_URL).toBe('https://ws.spicecourtyard.in');
    expect(apiUrl('/api/health')).toBe('https://api.spicecourtyard.in/api/health');
  });

  it('preserves auth CSRF cookie, credentials: include, silent refresh, and guest token headers over relative /api paths', async () => {
    vi.stubEnv('PROD', false);
    vi.stubEnv('VITE_API_BASE_URL', '');

    document.cookie = 'csrf_token=csrf-test-123';
    const fetchMock = vi
      .fn()
      // First call to protected route returns 401 TOKEN_EXPIRED
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: false, error: { code: 'TOKEN_EXPIRED', message: 'Expired' } }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        )
      )
      // Silent refresh call succeeds with rotated accessToken
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            accessToken: 'new-jwt-token',
            csrfToken: 'csrf-test-123',
            user: { id: 1, role: 'OWNER' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      // Retried protected route succeeds
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: true, settings: { restaurantName: 'Spice Courtyard' } }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }
        )
      )
      // Guest request
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, orders: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

    vi.stubGlobal('fetch', fetchMock);

    const { apiFetch, setAccessToken } = await import('../utils/api.js');
    const { guestApiFetch } = await import('../utils/guestApi.js');

    setAccessToken('expired-jwt-token');
    const ownerRes = await apiFetch('/api/owner/settings', {
      method: 'PATCH',
      body: JSON.stringify({ timings: 'Mon-Sun 11:30 AM - 11:00 PM IST' }),
    });
    expect(ownerRes.settings.restaurantName).toBe('Spice Courtyard');

    // Verify relative proxy URL, credentials: include, Bearer token, and X-CSRF-Token
    expect(fetchMock.mock.calls[0][0]).toBe('/api/owner/settings');
    expect(fetchMock.mock.calls[0][1].credentials).toBe('include');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer expired-jwt-token');
    expect(fetchMock.mock.calls[0][1].headers['X-CSRF-Token']).toBe('csrf-test-123');

    // Verify refresh call used /api/auth/refresh with credentials: include and X-CSRF-Token
    expect(fetchMock.mock.calls[1][0]).toBe('/api/auth/refresh');
    expect(fetchMock.mock.calls[1][1].method).toBe('POST');
    expect(fetchMock.mock.calls[1][1].credentials).toBe('include');
    expect(fetchMock.mock.calls[1][1].headers['X-CSRF-Token']).toBe('csrf-test-123');

    // Verify retried call used refreshed Bearer token
    expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe('Bearer new-jwt-token');

    // Verify guestApiFetch sends X-Session-Token to relative /api/orders/guest
    await guestApiFetch('/api/orders/guest', 'guest-session-token-xyz');
    expect(fetchMock.mock.calls[3][0]).toBe('/api/orders/guest');
    expect(fetchMock.mock.calls[3][1].headers['X-Session-Token']).toBe('guest-session-token-xyz');
  });
});
