import { Link } from 'react-router-dom';
import StaffLayout from '../components/StaffLayout.jsx';
import { useAuth } from '../context/AuthContext.jsx';

const ROLE_SUMMARIES = {
  OWNER: 'Full access to operations, staff administration, tax/policy settings, reports, and security controls.',
  RECEPTIONIST: 'Operational management for tables, QR codes, attendance, orders, bills, menu items, and feedback.',
  CHEF: 'Kitchen access to view active orders oldest-first, update preparation status, and toggle item availability.',
  WAITER: 'Table-level access to assigned tables, order approval, serving updates, alerts, and cash collection.',
};

export default function StaffHomePage() {
  const { user } = useAuth();
  const canUse2FA = user?.role === 'OWNER' || user?.role === 'RECEPTIONIST';

  return (
    <StaffLayout>
      <div className="space-y-6">
        {canUse2FA && !user?.twoFactorEnabled && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-300 bg-amber-50 p-5">
            <div>
              <h2 className="text-sm font-semibold text-amber-900">
                Two-Factor Authentication Recommended
              </h2>
              <p className="mt-1 text-sm text-amber-800">
                As a {user.role.toLowerCase()}, protect your account by enabling TOTP two-factor
                authentication with an authenticator app.
              </p>
            </div>
            <Link
              to="/staff/security"
              className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-amber-800"
            >
              Set up 2FA
            </Link>
          </div>
        )}

        <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
          <p className="text-xs font-semibold tracking-wide text-amber-700 uppercase">
            Authenticated Session Active
          </p>
          <h1 className="mt-2 text-2xl font-bold text-stone-900">Welcome, {user?.name}</h1>
          <p className="mt-2 max-w-2xl text-sm text-stone-600">
            {ROLE_SUMMARIES[user?.role] || 'Staff access enabled.'}
          </p>

          <dl className="mt-6 grid grid-cols-1 gap-4 text-sm sm:grid-cols-3">
            <div className="rounded-xl bg-stone-50 p-4">
              <dt className="text-stone-500">Assigned Role</dt>
              <dd className="mt-1 font-semibold text-stone-900">{user?.role}</dd>
            </div>
            <div className="rounded-xl bg-stone-50 p-4">
              <dt className="text-stone-500">Email</dt>
              <dd className="mt-1 font-medium text-stone-800">{user?.email}</dd>
            </div>
            <div className="rounded-xl bg-stone-50 p-4">
              <dt className="text-stone-500">Two-Factor Auth</dt>
              <dd className="mt-1 font-semibold text-stone-900">
                {canUse2FA
                  ? user?.twoFactorEnabled
                    ? 'Enabled'
                    : 'Not enabled yet'
                  : 'Optional (not required for role)'}
              </dd>
            </div>
          </dl>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-xs text-stone-600">
            <span>
              Phase 9 Owner Dashboard, Analytics, PDF Reports, Settings &amp; Audit Logs are active.
            </span>
            <div className="flex flex-wrap gap-2">
              {user?.role === 'CHEF' && (
                <Link
                  to="/staff/kitchen"
                  className="rounded-lg bg-amber-700 px-3 py-1.5 font-semibold text-white hover:bg-amber-800"
                >
                  Open Kitchen KDS →
                </Link>
              )}
              {user?.role === 'WAITER' && (
                <Link
                  to="/staff/waiter"
                  className="rounded-lg bg-amber-700 px-3 py-1.5 font-semibold text-white hover:bg-amber-800"
                >
                  Open Waiter Station →
                </Link>
              )}
              {user?.role === 'OWNER' && (
                <Link
                  to="/staff/owner"
                  className="rounded-lg bg-purple-700 px-3 py-1.5 font-semibold text-white hover:bg-purple-800"
                >
                  Owner Hub
                </Link>
              )}
              {canUse2FA && (
                <Link
                  to="/staff/receptionist"
                  className="rounded-lg bg-blue-700 px-3 py-1.5 font-semibold text-white hover:bg-blue-800"
                >
                  Receptionist Hub
                </Link>
              )}
              {user?.role !== 'CHEF' && (
                <Link
                  to="/staff/billing"
                  className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  Billing &amp; Receipts
                </Link>
              )}
              <Link
                to="/staff/menu"
                className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-800 hover:bg-amber-50"
              >
                Open Menu
              </Link>
              {user?.role !== 'CHEF' && (
                <Link
                  to="/staff/tables"
                  className="rounded-lg bg-amber-700 px-3 py-1.5 font-semibold text-white hover:bg-amber-800"
                >
                  Tables &amp; QR →
                </Link>
              )}
            </div>
          </div>
        </section>
      </div>
    </StaffLayout>
  );
}

