import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import {
  fetchOwnerEmployees,
  requireOwnerEmployeeTwoFactor,
  resetOwnerEmployeeTwoFactor,
} from '../../services/attendanceLeaveApi.js';

export default function StaffTwoFactorPanel() {
  const { user } = useAuth();
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  const [selected, setSelected] = useState(null);
  const [actionMode, setActionMode] = useState('reset'); // 'enroll' | 'reset'
  const [reason, setReason] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [ownerTotp, setOwnerTotp] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');

  const loadEmployees = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchOwnerEmployees({ limit: 100 });
      setEmployees(res.employees || res.users || []);
    } catch (err) {
      setError(err.message || 'Unable to load staff accounts.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEmployees();
  }, [loadEmployees]);

  // Close modal with Escape key
  useEffect(() => {
    if (!selected) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !submitting) {
        setSelected(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selected, submitting]);

  function openActionModal(emp, mode) {
    setSelected(emp);
    setActionMode(mode);
    setReason('');
    setOwnerPassword('');
    setOwnerTotp('');
    setConfirmed(false);
    setModalError('');
    setBanner('');
  }

  function closeModal() {
    if (submitting) return;
    setSelected(null);
    setOwnerPassword('');
    setOwnerTotp('');
    setModalError('');
  }

  async function handleResetSubmit(e) {
    e.preventDefault();
    if (!selected || submitting) return;
    setModalError('');

    if (reason.trim().length < 5) {
      setModalError('Enter a reason of at least 5 characters.');
      return;
    }
    if (!ownerPassword) {
      setModalError('Enter your current owner password to authorize this reset.');
      return;
    }
    if (user?.twoFactorEnabled && !/^\d{6}$/.test(ownerTotp.trim())) {
      setModalError('Enter your 6-digit authenticator code to authorize this reset.');
      return;
    }
    if (!confirmed) {
      setModalError(
        actionMode === 'enroll'
          ? 'Confirm that you understand the employee must enroll 2FA on next login.'
          : 'Confirm that you understand the employee must re-enroll 2FA.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        reason: reason.trim(),
        currentPassword: ownerPassword,
        ...(user?.twoFactorEnabled ? { totpCode: ownerTotp.trim() } : {}),
      };
      if (actionMode === 'enroll') {
        await requireOwnerEmployeeTwoFactor(selected.id, payload);
        setBanner(
          `Mandatory 2FA enrollment initiated for ${selected.name}. Active sessions were revoked, and the employee must complete 2FA setup on their next login before accessing operational pages.`
        );
      } else {
        const res = await resetOwnerEmployeeTwoFactor(selected.id, payload);
        setBanner(
          `2FA reset completed for ${selected.name}. Active sessions were revoked${res.lockoutCleared ? ', lockout was cleared' : ''}, and the employee must complete fresh 2FA enrollment before accessing operational pages.`
        );
      }
      setSelected(null);
      setOwnerPassword('');
      setOwnerTotp('');
      await loadEmployees();
    } catch (err) {
      setModalError(
        err.message ||
          (actionMode === 'enroll'
            ? 'Unable to initiate 2FA enrollment.'
            : 'Unable to reset employee 2FA.')
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <div>
        <h2 className="text-lg font-bold text-stone-900">Staff Two-Factor Security</h2>
        <p className="text-xs text-stone-500">
          Authorized Owners can require fresh 2FA enrollment or reset 2FA for non-owner staff
          members. Employees always generate and scan their own QR code on next login — Owners
          never view staff secrets or recovery codes.
        </p>
      </div>

      {banner && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {banner}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {loading ? (
        <p className="py-6 text-center text-sm text-stone-500">Loading staff accounts…</p>
      ) : employees.length === 0 ? (
        <p className="py-6 text-center text-sm text-stone-500">No staff accounts found.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="border-b border-stone-200 text-stone-500 uppercase">
              <tr>
                <th className="py-2 pr-3">Staff Member</th>
                <th className="py-2 pr-3">Role</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">2FA State</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {employees.map((emp) => {
                const isSelf = emp.id === user?.id;
                const isOwner = emp.role === 'OWNER';
                const isInactive = emp.active === false || (emp.employmentStatus && emp.employmentStatus !== 'ACTIVE');
                const blocked = isSelf || isOwner;
                const pendingEnrollment = !emp.twoFactorEnabled && Boolean(emp.mustEnrollTwoFactor);
                return (
                  <tr key={emp.id}>
                    <td className="py-3 pr-3">
                      <div className="font-semibold text-stone-900">{emp.name}</div>
                      <div className="text-[11px] text-stone-500">{emp.email}</div>
                    </td>
                    <td className="py-3 pr-3 font-medium text-stone-700">{emp.role}</td>
                    <td className="py-3 pr-3 text-stone-600">{emp.employmentStatus || 'ACTIVE'}</td>
                    <td className="py-3 pr-3">
                      {emp.twoFactorEnabled ? (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">
                          Enabled
                        </span>
                      ) : pendingEnrollment ? (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
                          Enrollment Required
                        </span>
                      ) : (
                        <span className="rounded-full bg-stone-100 px-2 py-0.5 font-medium text-stone-600">
                          Not Enrolled
                        </span>
                      )}
                    </td>
                    <td className="py-3 text-right">
                      {blocked ? (
                        <button
                          type="button"
                          disabled
                          title={
                            isSelf
                              ? 'Owners manage their own 2FA from Security Settings.'
                              : 'Owner accounts cannot be managed through staff 2FA controls.'
                          }
                          className="rounded-lg border border-stone-200 bg-stone-100 px-3 py-1.5 font-semibold text-stone-400 disabled:cursor-not-allowed"
                        >
                          {isSelf ? 'Self (Blocked)' : 'Owner (Blocked)'}
                        </button>
                      ) : emp.twoFactorEnabled ? (
                        <button
                          type="button"
                          title="Reset 2FA for this staff member"
                          onClick={() => openActionModal(emp, 'reset')}
                          className="rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 font-semibold text-red-700 hover:bg-red-100"
                        >
                          Reset 2FA
                        </button>
                      ) : pendingEnrollment ? (
                        <button
                          type="button"
                          disabled
                          title="Employee must sign in and complete their own 2FA enrollment."
                          className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 font-semibold text-amber-800 disabled:cursor-not-allowed"
                        >
                          Enrollment Pending
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isInactive}
                          title={
                            isInactive
                              ? 'Cannot initiate 2FA enrollment for an inactive employee.'
                              : 'Require mandatory 2FA enrollment for this staff member'
                          }
                          onClick={() => openActionModal(emp, 'enroll')}
                          className="rounded-lg border border-amber-400 bg-amber-50 px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100 disabled:cursor-not-allowed disabled:border-stone-200 disabled:bg-stone-100 disabled:text-stone-400"
                        >
                          Start 2FA
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-2fa-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-xl">
            <h3 id="reset-2fa-title" className="text-lg font-bold text-stone-900">
              {actionMode === 'enroll'
                ? `Start 2FA Enrollment for ${selected.name}`
                : `Reset 2FA for ${selected.name}`}
            </h3>
            <p className="mt-1 text-xs text-stone-600">
              {actionMode === 'enroll'
                ? `This will mark ${selected.name} as requiring mandatory 2FA enrollment, revoke any active sessions, and redirect them to Security Settings on next login to scan their own QR code. You will never see their secret or recovery codes.`
                : `This will clear ${selected.name}'s authenticator secret, recovery codes, and any account lockout, immediately revoke all active sessions, and require fresh 2FA enrollment before operational access is restored.`}
            </p>

            {modalError && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
              >
                {modalError}
              </div>
            )}

            <form onSubmit={handleResetSubmit} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="resetReason"
                  className="mb-1 block text-xs font-medium text-stone-700"
                >
                  Reason (required, audited)
                </label>
                <textarea
                  id="resetReason"
                  required
                  minLength={5}
                  maxLength={500}
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Verified identity in person after lost phone"
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                />
              </div>

              <div>
                <label
                  htmlFor="ownerResetPassword"
                  className="mb-1 block text-xs font-medium text-stone-700"
                >
                  Your Owner Password
                </label>
                <input
                  id="ownerResetPassword"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={ownerPassword}
                  onChange={(e) => setOwnerPassword(e.target.value)}
                  placeholder="Enter your current password"
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                />
              </div>

              {user?.twoFactorEnabled && (
                <div>
                  <label
                    htmlFor="ownerResetTotp"
                    className="mb-1 block text-xs font-medium text-stone-700"
                  >
                    Your 6-Digit Authenticator Code
                  </label>
                  <input
                    id="ownerResetTotp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    maxLength={6}
                    value={ownerTotp}
                    onChange={(e) => setOwnerTotp(e.target.value.replace(/\D/g, ''))}
                    placeholder="123456"
                    className="w-40 rounded-xl border border-stone-300 px-3 py-2 text-center font-mono text-sm tracking-widest outline-none focus:border-amber-600"
                  />
                </div>
              )}

              <label className="flex items-start gap-2 text-xs text-stone-700">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  className="mt-0.5 rounded border-stone-300"
                />
                <span>
                  {actionMode === 'enroll'
                    ? `I understand ${selected.name} must generate their own QR code and complete 2FA enrollment on next login.`
                    : `I confirm identity verification and understand ${selected.name} must complete fresh 2FA enrollment on next login.`}
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={closeModal}
                  className="rounded-xl border border-stone-300 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60 ${
                    actionMode === 'enroll'
                      ? 'bg-amber-700 hover:bg-amber-800'
                      : 'bg-red-700 hover:bg-red-800'
                  }`}
                >
                  {submitting
                    ? actionMode === 'enroll'
                      ? 'Initiating…'
                      : 'Resetting…'
                    : actionMode === 'enroll'
                      ? 'Confirm Start 2FA'
                      : 'Confirm 2FA Reset'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
