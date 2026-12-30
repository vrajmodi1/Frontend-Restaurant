import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('recharts', async () => {
  const actual = await vi.importActual('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({ children }) => (
      <div style={{ width: 600, height: 300 }}>{children}</div>
    ),
  };
});

import App from '../App.jsx';
import { ToastProvider } from '../components/ui/ToastProvider.jsx';
import { AuthProvider } from '../context/AuthContext.jsx';
import { apiFetch, guestFetch } from '../utils/api.js';
import * as mockConfig from './mockConfig.js';
import { devMockLoginAsRole, resetMockStore } from './mockApi.js';

function renderApp(initialPath = '/staff') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AuthProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe('End-to-End Staff Portal Business Workflow Scenarios (Scenarios 1–6)', () => {
  let fetchSpy;
  let errorSpy;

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
    vi.spyOn(mockConfig, 'isDevMockMode').mockReturnValue(true);
    fetchSpy = vi.spyOn(globalThis, 'fetch');
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('Scenario 1: Create waiter -> login -> check in -> assign table -> guest order -> kitchen prepare & ready -> waiter serve -> bill -> pay -> close session', async () => {
    // 1. OWNER creates new employee with WAITER role
    devMockLoginAsRole('OWNER');
    const empRes = await apiFetch('/api/owner/employees', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Arjun Verma',
        email: 'arjun.waiter@spicecourtyard.local',
        phone: '9845009991',
        role: 'WAITER',
        shift: 'Evening (12:00 – 22:30)',
        salary: '24500',
      }),
    });
    const waiter = empRes.employee;
    expect(waiter.role).toBe('WAITER');

    // 2. Log in as new waiter & check in via StaffHomePage UI
    await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: waiter.email, password: 'dev-password' }),
    });
    const homeView = renderApp('/staff');
    await waitFor(() => expect(screen.getAllByText(/Arjun Verma/i).length).toBeGreaterThan(0));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Check In' })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: 'Check In' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Check Out' })).toBeInTheDocument());
    homeView.unmount();

    // 3. Guest opens Table 2 (id: 2, AVAILABLE), Receptionist assigns Table 2 to Arjun Verma
    const openRes = await guestFetch('/api/sessions/open', {
      method: 'POST',
      body: JSON.stringify({ tableId: 2, guestName: 'Kavita Rao', guestPhone: '9911223344' }),
    });
    const openData = await openRes.json();
    expect(openRes.ok).toBe(true);
    const sessionId = openData.session.id;

    devMockLoginAsRole('RECEPTIONIST');
    await apiFetch(`/api/sessions/${sessionId}/assign-waiter`, {
      method: 'POST',
      body: JSON.stringify({ waiterId: waiter.id }),
    });

    // 4. Guest places order on Table 2 -> Waiter approves -> Kitchen prepares & marks ready -> Waiter serves
    const guestOrderRes = await guestFetch('/api/orders/guest', {
      method: 'POST',
      body: JSON.stringify({
        sessionId,
        idempotencyKey: 'sc1-order-1',
        items: [{ menuItemId: 6, quantity: 1 }], // Paneer Butter Masala 390.00
      }),
    });
    const guestOrderData = await guestOrderRes.json();
    expect(guestOrderRes.status).toBe(201);
    const orderId = guestOrderData.order.id;

    // Waiter views & approves pending order in WaiterDashboardPage UI
    await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: waiter.email, password: 'dev-password' }),
    });
    const waiterView1 = renderApp('/staff/waiter');
    await waitFor(() => expect(screen.getAllByText(guestOrderData.order.orderNumber).length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole('button', { name: 'Approve & Send to Kitchen' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Approve & Send to Kitchen' })).not.toBeInTheDocument());
    waiterView1.unmount();

    // Chef processes Waiting -> Preparing -> Ready in KitchenDashboardPage UI
    devMockLoginAsRole('CHEF');
    const kitchenView = renderApp('/staff/kitchen');
    const ordPattern = new RegExp(guestOrderData.order.orderNumber);
    await waitFor(() => expect(screen.getAllByText(ordPattern).length).toBeGreaterThan(0));
    const ordCard1 = screen.getAllByText(ordPattern)[0].closest('article');
    fireEvent.click(within(ordCard1).getByRole('button', { name: /Start Preparing/i }));
    await waitFor(() => {
      const ordCard2 = screen.getAllByText(ordPattern)[0].closest('article');
      expect(within(ordCard2).getByRole('button', { name: /Mark Ready/i })).toBeInTheDocument();
    });
    const ordCard2 = screen.getAllByText(ordPattern)[0].closest('article');
    fireEvent.click(within(ordCard2).getByRole('button', { name: /Mark Ready/i }));
    await waitFor(() => {
      const ordCard3 = screen.getAllByText(ordPattern)[0].closest('article');
      expect(within(ordCard3).getByText(/Waiting for Arjun Verma to serve/i)).toBeInTheDocument();
    });
    kitchenView.unmount();

    // Waiter marks order READY -> SERVED in WaiterDashboardPage UI
    await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: waiter.email, password: 'dev-password' }),
    });
    const waiterView2 = renderApp('/staff/waiter');
    await waitFor(() => expect(screen.getByRole('button', { name: /Mark Served/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Mark Served/i }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /Mark Served/i })).not.toBeInTheDocument());
    waiterView2.unmount();

    // 5. Generate bill (Subtotal 390 + 5% GST 19.50 = 409.50) & collect cash via BillingPage UI & close table
    devMockLoginAsRole('RECEPTIONIST');
    const genRes = await apiFetch(`/api/bills/session/${sessionId}/generate`, {
      method: 'POST',
      body: JSON.stringify({ discount: '0.00' }),
    });
    expect(genRes.bill.total).toBe('409.50');

    const billingView = renderApp('/staff/billing');
    await waitFor(() => expect(screen.getByText(genRes.bill.billNumber)).toBeInTheDocument());
    const billRow = screen.getByText(genRes.bill.billNumber).closest('tr');
    fireEvent.click(within(billRow).getByRole('button', { name: 'Collect Cash' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Confirm Cash Paid' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Cash Paid' }));
    await waitFor(() => expect(screen.getByText(/Cash payment recorded/i)).toBeInTheDocument());

    // Close session via BillingPage Close Table UI & verify Table 2 is AVAILABLE again
    const paidRow = screen.getByText(genRes.bill.billNumber).closest('tr');
    fireEvent.click(within(paidRow).getByRole('button', { name: 'Close Table' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Confirm Close' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Close' }));
    await waitFor(() => expect(screen.getByText(/session closed and now AVAILABLE/i)).toBeInTheDocument());
    billingView.unmount();

    const tablesRes = await apiFetch('/api/tables');
    const table2 = tablesRes.tables.find((t) => t.id === 2);
    expect(table2.status).toBe('AVAILABLE');
    expect(table2.currentSession).toBeNull();

    // Verify order status end state
    expect(orderId).toBeGreaterThan(1000);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('Scenario 2: Create employee -> check in -> check out -> verify personal & owner attendance dashboard', async () => {
    devMockLoginAsRole('OWNER');
    const { employee } = await apiFetch('/api/owner/employees', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Sneha Kulkarni',
        email: 'sneha.chef@spicecourtyard.local',
        phone: '9845008822',
        role: 'CHEF',
        shift: 'Day (11:00 – 20:00)',
      }),
    });

    await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: employee.email, password: 'dev-password' }),
    });
    await apiFetch('/api/attendance/me/check-in', { method: 'POST', body: '{}' });
    const outRes = await apiFetch('/api/attendance/me/check-out', { method: 'POST', body: '{}' });
    expect(outRes.record.missingCheckout).toBe(false);
    expect(outRes.record.checkOutAt).toBeTruthy();

    const myAtt = await apiFetch('/api/attendance/me');
    expect(myAtt.records).toHaveLength(1);
    expect(myAtt.summary.presentDays).toBe(1);

    // Verify Owner attendance dashboard sees Sneha Kulkarni
    devMockLoginAsRole('OWNER');
    const todayAtt = await apiFetch('/api/attendance/today');
    const row = todayAtt.staff.find((r) => r.userId === employee.id);
    expect(row).toBeDefined();
    expect(row.status).toBe('PRESENT');
    expect(row.missingCheckout).toBe(false);

    renderApp('/staff/owner?tab=attendance');
    await waitFor(
      () => expect(screen.getAllByText('Sneha Kulkarni').length).toBeGreaterThan(0),
      { timeout: 4000 }
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('Scenario 3: Create menu item with recipe -> place order -> verify inventory deduction -> cancel eligible order & verify stock rules', async () => {
    devMockLoginAsRole('OWNER');
    const paneerBefore = (await apiFetch('/api/inventory/ingredients/2')).ingredient;
    const beforeQty = Number(paneerBefore.currentQty); // 4200.000 g

    // Create dish & map recipe (250g Malai Paneer per dish)
    const { item: dish } = await apiFetch('/api/menu/items', {
      method: 'POST',
      body: JSON.stringify({
        categoryId: 2,
        name: 'Shahi Paneer Special',
        price: '420.00',
        isVeg: true,
        available: true,
      }),
    });
    const recipeRes = await apiFetch(`/api/inventory/recipes/${dish.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        items: [{ ingredientId: 2, quantity: '250.000' }],
      }),
    });
    expect(recipeRes.recipe.configured).toBe(true);
    expect(recipeRes.recipe.items[0].unit).toBe('g');

    // Place guest order (qty 2 => 500g paneer required), approve & start preparing
    const o1Res = await guestFetch('/api/orders/guest', {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 501,
        idempotencyKey: 'sc3-order-1',
        items: [{ menuItemId: dish.id, quantity: 2 }],
      }),
    });
    const o1 = (await o1Res.json()).order;
    await apiFetch(`/api/orders/${o1.id}/approve`, { method: 'POST', body: '{}' });

    devMockLoginAsRole('CHEF');
    await apiFetch(`/api/orders/${o1.id}/start-preparing`, { method: 'POST', body: '{}' });

    const paneerAfter = (await apiFetch('/api/inventory/ingredients/2')).ingredient;
    expect(Number(paneerAfter.currentQty)).toBeCloseTo(beforeQty - 500, 3);

    // Movements include ORDER deduction
    const mvRes = await apiFetch('/api/inventory/movements?ingredientId=2');
    expect(mvRes.movements[0].type).toBe('ORDER');
    expect(Number(mvRes.movements[0].deltaQty)).toBe(-500);

    // Business rule: PREPARING order cannot be cancelled
    devMockLoginAsRole('OWNER');
    await expect(
      apiFetch(`/api/orders/${o1.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Guest changed mind' }),
      })
    ).rejects.toThrow(/cannot cancel/i);

    // Eligible order (WAITING) CAN be cancelled without altering paneer stock
    const o2Res = await guestFetch('/api/orders/guest', {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 501,
        idempotencyKey: 'sc3-order-2',
        items: [{ menuItemId: dish.id, quantity: 1 }],
      }),
    });
    const o2 = (await o2Res.json()).order;
    await apiFetch(`/api/orders/${o2.id}/approve`, { method: 'POST', body: '{}' });
    const cancelledRes = await apiFetch(`/api/orders/${o2.id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason: 'Guest cancelled prior to cooking' }),
    });
    expect(cancelledRes.order.status).toBe('CANCELLED');
    const paneerAfterCancel = (await apiFetch('/api/inventory/ingredients/2')).ingredient;
    expect(Number(paneerAfterCancel.currentQty)).toBeCloseTo(beforeQty - 500, 3);

    // Verify positive adjustment / stock return works & negative adjustment is rejected (409)
    await expect(
      apiFetch('/api/inventory/adjustments', {
        method: 'POST',
        body: JSON.stringify({ ingredientId: 2, quantity: '-99999.000', reason: 'Invalid drop' }),
      })
    ).rejects.toThrow(/negative stock/i);

    await apiFetch('/api/inventory/adjustments', {
      method: 'POST',
      body: JSON.stringify({
        ingredientId: 2,
        mode: 'PHYSICAL_COUNT',
        countedQty: String(beforeQty.toFixed(3)),
        reason: 'Returned untouched batch portion to cold store',
      }),
    });
    const paneerFinal = (await apiFetch('/api/inventory/ingredients/2')).ingredient;
    expect(Number(paneerFinal.currentQty)).toBeCloseTo(beforeQty, 3);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('Scenario 4: Transfer waiter assignment & table between waiters and verify exclusive dashboard visibility', async () => {
    // Table 1 (session 501) is initially assigned to Karthik Gowda (id: 4).
    // Reassign session 501 from Karthik Gowda (4) -> Ananya Deshmukh (5) AND move from Table 1 -> Table 2
    devMockLoginAsRole('RECEPTIONIST');
    await apiFetch('/api/sessions/501/assign-waiter', {
      method: 'POST',
      body: JSON.stringify({ waiterId: 5 }),
    });
    await apiFetch('/api/sessions/501/transfer', {
      method: 'POST',
      body: JSON.stringify({ targetTableId: 2 }),
    });

    // Log in as Karthik (id 4) -> Table 1 / session 501 must NOT appear on his Waiter Dashboard
    await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'waiter@spicecourtyard.local', password: 'pw' }),
    });
    const karthikDash = await apiFetch('/api/orders/waiter');
    expect(karthikDash.tables.some((t) => t.sessionId === 501)).toBe(false);

    // Log in as Ananya (id 5) -> session 501 MUST appear under Table 2 on her Waiter Dashboard & UI
    await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'ananya.waiter@spicecourtyard.local', password: 'pw' }),
    });
    const ananyaDash = await apiFetch('/api/orders/waiter');
    const moved = ananyaDash.tables.find((t) => t.sessionId === 501);
    expect(moved).toBeDefined();
    expect(moved.tableNumber).toBe(2);

    renderApp('/staff/waiter');
    await waitFor(() => expect(screen.getAllByText(/Table 2/i).length).toBeGreaterThan(0));
    expect(screen.queryByText(/Table 1 ·/i)).not.toBeInTheDocument();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('Scenario 5: Prevent duplicate order submission, duplicate check-in, and duplicate payment', async () => {
    // 1. Duplicate order with same idempotencyKey
    const first = await (
      await guestFetch('/api/orders/guest', {
        method: 'POST',
        body: JSON.stringify({ sessionId: 501, idempotencyKey: 'dup-ord-key-1', items: [{ menuItemId: 9, quantity: 1 }] }),
      })
    ).json();
    const second = await (
      await guestFetch('/api/orders/guest', {
        method: 'POST',
        body: JSON.stringify({ sessionId: 501, idempotencyKey: 'dup-ord-key-1', items: [{ menuItemId: 9, quantity: 1 }] }),
      })
    ).json();
    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    expect(second.order.id).toBe(first.order.id);

    // 2. Duplicate check-in prevention (OWNER id 1 is already checked in today)
    devMockLoginAsRole('OWNER');
    await expect(
      apiFetch('/api/attendance/me/check-in', { method: 'POST', body: '{}' })
    ).rejects.toThrow(/already checked in/i);

    // 3. Duplicate payment prevention (bill 701 is PENDING)
    const pay1 = await apiFetch('/api/bills/701/pay', {
      method: 'POST',
      body: JSON.stringify({ method: 'CASH', amountReceived: '1400.00', idempotencyKey: 'dup-pay-1' }),
    });
    expect(pay1.duplicate).toBe(false);
    expect(pay1.bill.status).toBe('PAID');

    // Same idempotency key replays safely without extra charge
    const payReplay = await apiFetch('/api/bills/701/pay', {
      method: 'POST',
      body: JSON.stringify({ method: 'CASH', amountReceived: '1400.00', idempotencyKey: 'dup-pay-1' }),
    });
    expect(payReplay.duplicate).toBe(true);

    // New payment attempt against already-PAID bill rejects with 409
    await expect(
      apiFetch('/api/bills/701/pay', {
        method: 'POST',
        body: JSON.stringify({ method: 'CASH', amountReceived: '1323.00', idempotencyKey: 'dup-pay-2' }),
      })
    ).rejects.toThrow(/already been paid/i);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('Scenario 6: Enforce role authorization boundaries for OWNER, RECEPTIONIST, CHEF, and WAITER', async () => {
    // WAITER cannot call owner, inventory, or kitchen endpoints
    devMockLoginAsRole('WAITER');
    await expect(apiFetch('/api/owner/employees')).rejects.toThrow(/not permitted/i);
    await expect(apiFetch('/api/inventory/summary')).rejects.toThrow(/not permitted/i);
    await expect(apiFetch('/api/orders/kitchen')).rejects.toThrow(/not permitted/i);

    // CHEF cannot call owner, billing, or waiter dashboard endpoints
    devMockLoginAsRole('CHEF');
    await expect(apiFetch('/api/owner/analytics')).rejects.toThrow(/not permitted/i);
    await expect(apiFetch('/api/bills')).rejects.toThrow(/not permitted/i);
    await expect(apiFetch('/api/orders/waiter')).rejects.toThrow(/not permitted/i);

    // RECEPTIONIST cannot call owner-only or chef-only kitchen actions
    devMockLoginAsRole('RECEPTIONIST');
    await expect(apiFetch('/api/owner/settings')).rejects.toThrow(/not permitted/i);
    await expect(apiFetch('/api/orders/1003/start-preparing', { method: 'POST', body: '{}' })).rejects.toThrow(/not permitted/i);

    // UI route guard shows 403 Forbidden Access Denied for unauthorized WAITER on /staff/owner
    devMockLoginAsRole('WAITER');
    const guardView = renderApp('/staff/owner');
    await waitFor(() => expect(screen.getByText(/403 Forbidden/i)).toBeInTheDocument());
    expect(screen.getByText(/Access Denied/i)).toBeInTheDocument();
    expect(screen.queryByText(/Owner Dashboard/i)).not.toBeInTheDocument();
    guardView.unmount();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
