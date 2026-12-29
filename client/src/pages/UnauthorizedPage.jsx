import { Link } from 'react-router-dom';

export default function UnauthorizedPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-stone-50 px-4">
      <div className="max-w-md rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-sm">
        <p className="text-sm font-semibold tracking-wide text-red-600 uppercase">403 Forbidden</p>
        <h1 className="mt-2 text-2xl font-bold text-stone-900">Access Denied</h1>
        <p className="mt-2 text-sm text-stone-600">
          Your staff role does not have permission to view this page.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link
            to="/staff"
            className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800"
          >
            Back to Staff Portal
          </Link>
          <Link
            to="/"
            className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
          >
            Home
          </Link>
        </div>
      </div>
    </main>
  );
}

