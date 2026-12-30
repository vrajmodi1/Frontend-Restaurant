/**
 * Strict compile-time + environment guard for Local-Only Development Mock Mode.
 * - `import.meta.env.DEV` is statically `false` and `import.meta.env.PROD` is `true`
 *   in all production `vite build` bundles, preventing mock mode from ever being
 *   activated in production deployments.
 */
export const DEV_MOCK_ROLES = ['OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER'];

export function isDevMockMode() {
  return Boolean(
    import.meta.env.DEV &&
      !import.meta.env.PROD &&
      import.meta.env.MODE === 'development' &&
      import.meta.env.VITE_DEV_MOCK_MODE === 'true'
  );
}
