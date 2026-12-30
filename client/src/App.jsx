import { Suspense, lazy } from 'react';
import { Route, Routes } from 'react-router-dom';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import PageLoader, { InitialPreloader } from './components/PageLoader.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import { ToastProvider } from './components/ui/ToastProvider.jsx';

// Route-level code splitting so guests and login load minimal JS (Recharts & dashboards load on demand).
const BillingPage = lazy(() => import('./pages/BillingPage.jsx'));
const GuestOrderingPage = lazy(() => import('./pages/GuestOrderingPage.jsx'));
const GuestTableEntryPage = lazy(() => import('./pages/GuestTableEntryPage.jsx'));
const HomePage = lazy(() => import('./pages/HomePage.jsx'));
const InventoryMasterPage = lazy(() => import('./pages/InventoryMasterPage.jsx'));
const KitchenDashboardPage = lazy(() => import('./pages/KitchenDashboardPage.jsx'));
const EmployeeDashboardPage = lazy(() => import('./pages/EmployeeDashboardPage.jsx'));
const LoginPage = lazy(() => import('./pages/LoginPage.jsx'));
const MenuManagementPage = lazy(() => import('./pages/MenuManagementPage.jsx'));
const OwnerDashboardPage = lazy(() => import('./pages/OwnerDashboardPage.jsx'));
const ReceptionistDashboardPage = lazy(() => import('./pages/ReceptionistDashboardPage.jsx'));
const SecuritySettingsPage = lazy(() => import('./pages/SecuritySettingsPage.jsx'));
const StaffHomePage = lazy(() => import('./pages/StaffHomePage.jsx'));
const TablesManagementPage = lazy(() => import('./pages/TablesManagementPage.jsx'));
const UnauthorizedPage = lazy(() => import('./pages/UnauthorizedPage.jsx'));
const WaiterDashboardPage = lazy(() => import('./pages/WaiterDashboardPage.jsx'));

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <InitialPreloader />
        <Suspense fallback={<PageLoader />}>
          <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/t/:qrToken" element={<GuestTableEntryPage />} />
        <Route path="/t/:qrToken/menu" element={<GuestOrderingPage />} />
        <Route path="/unauthorized" element={<UnauthorizedPage />} />
        <Route
          path="/staff"
          element={
            <ProtectedRoute>
              <StaffHomePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/staff/my-attendance"
          element={
            <ProtectedRoute allowedRoles={['OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER']}>
              <EmployeeDashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/staff/kitchen"
          element={
            <ProtectedRoute allowedRoles={['CHEF']}>
              <KitchenDashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/staff/waiter"
          element={
            <ProtectedRoute allowedRoles={['WAITER']}>
              <WaiterDashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/staff/billing"
          element={
            <ProtectedRoute allowedRoles={['OWNER', 'RECEPTIONIST', 'WAITER']}>
              <BillingPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/staff/menu"
          element={
            <ProtectedRoute allowedRoles={['OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER']}>
              <MenuManagementPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/staff/inventory"
          element={
            <ProtectedRoute allowedRoles={['OWNER', 'RECEPTIONIST', 'CHEF']}>
              <InventoryMasterPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/staff/tables"
          element={
            <ProtectedRoute allowedRoles={['OWNER', 'RECEPTIONIST', 'WAITER']}>
              <TablesManagementPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/staff/owner"
          element={
            <ProtectedRoute allowedRoles={['OWNER']}>
              <OwnerDashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/staff/receptionist"
          element={
            <ProtectedRoute allowedRoles={['OWNER', 'RECEPTIONIST']}>
              <ReceptionistDashboardPage />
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
          </Routes>
        </Suspense>
      </ToastProvider>
    </ErrorBoundary>
  );
}
