import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import StaffLayout from '../StaffLayout.jsx';
import * as mockConfig from '../../dev/mockConfig.js';
import { AuthProvider } from '../../context/AuthContext.jsx';
import { resetMockStore } from '../../dev/mockApi.js';
import { EmptyState, Modal, SkeletonGrid, StatusBadge, ToastProvider, useToast } from './index.js';

function ToastTrigger() {
  const { showToast } = useToast();
  return (
    <div>
      <button
        type="button"
        onClick={() =>
          showToast({ variant: 'success', title: 'Saved', message: 'Table updated.', durationMs: 0 })
        }
      >
        Trigger Success
      </button>
      <button
        type="button"
        onClick={() =>
          showToast({ variant: 'error', title: 'Failed', message: 'Network error.', durationMs: 0 })
        }
      >
        Trigger Error
      </button>
    </div>
  );
}

describe('Phase 1 Step 1 — Shared UI Primitives', () => {
  it('Modal renders accessible dialog attributes, handles Escape, and restores focus', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    const { rerender } = render(
      <div>
        <button type="button">Launcher</button>
        <Modal open={false} onClose={onClose} title="Edit Table">
          <input aria-label="Table label" />
        </Modal>
      </div>
    );

    const launcher = screen.getByRole('button', { name: 'Launcher' });
    launcher.focus();
    expect(launcher).toHaveFocus();

    rerender(
      <div>
        <button type="button">Launcher</button>
        <Modal open onClose={onClose} title="Edit Table" subtitle="Update table seating">
          <input aria-label="Table label" />
        </Modal>
      </div>
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleName('Edit Table');
    expect(screen.getByText('Update table seating')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Close modal' })).toHaveFocus();
    });

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <div>
        <button type="button">Launcher</button>
        <Modal open={false} onClose={onClose} title="Edit Table">
          <input aria-label="Table label" />
        </Modal>
      </div>
    );
    expect(launcher).toHaveFocus();
  });

  it('StatusBadge, EmptyState, and SkeletonGrid render expected semantic markup', () => {
    const { container } = render(
      <div>
        <StatusBadge status="AVAILABLE" dot />
        <StatusBadge status="BILL_REQUESTED" />
        <EmptyState
          title="No orders"
          description="Try clearing filters."
          actionLabel="Reset"
          onAction={vi.fn()}
        />
        <SkeletonGrid variant="kpis" count={4} label="Loading KPIs" />
      </div>
    );

    expect(screen.getByText('AVAILABLE')).toBeInTheDocument();
    expect(screen.getByText('BILL REQUESTED')).toBeInTheDocument();
    expect(screen.getByText('No orders')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Loading KPIs' })).toBeInTheDocument();
    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThanOrEqual(4);
  });

  it('ToastProvider announces toasts with aria-live and allows manual and auto dismissal', async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>
    );

    await user.click(screen.getByRole('button', { name: 'Trigger Success' }));
    const statusToast = screen.getByRole('status');
    expect(statusToast).toHaveTextContent('Table updated.');

    await user.click(screen.getByRole('button', { name: 'Trigger Error' }));
    const alertToast = screen.getByRole('alert');
    expect(alertToast).toHaveTextContent('Network error.');

    const dismissButtons = screen.getAllByRole('button', { name: 'Dismiss notification' });
    await user.click(dismissButtons[0]);
    expect(screen.queryByText('Table updated.')).not.toBeInTheDocument();
  });
});

describe('Phase 1 Step 1 — StaffLayout Navigation & Mobile Drawer', () => {
  beforeEach(() => {
    resetMockStore();
    window.sessionStorage.clear();
  });

  it('renders 4 navigation groups on desktop, supports sidebar collapse, and toggles mobile drawer with Escape', async () => {
    vi.spyOn(mockConfig, 'isDevMockMode').mockReturnValue(true);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/staff']}>
        <AuthProvider>
          <ToastProvider>
            <StaffLayout>
              <div>Portal Body</div>
            </StaffLayout>
          </ToastProvider>
        </AuthProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText('Rajeshwar Rao')).toBeInTheDocument();
    expect(screen.getByAltText('Spice Courtyard')).toBeInTheDocument();
    expect(screen.getByText('Operations')).toBeInTheDocument();
    expect(screen.getByText('People & Shifts')).toBeInTheDocument();
    expect(screen.getByText('Catalog & Stock')).toBeInTheDocument();
    expect(screen.getByText('Administration')).toBeInTheDocument();

    // Collapse & expand desktop sidebar
    await user.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Expand sidebar' }));
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();

    // Open mobile drawer and dismiss via Escape
    const hamburger = screen.getByRole('button', { name: 'Open navigation menu' });
    await user.click(hamburger);
    const drawer = screen.getByRole('dialog', { name: 'Staff navigation' });
    expect(drawer).toHaveAttribute('aria-modal', 'true');
    expect(within(drawer).getByRole('link', { name: 'Owner Hub' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Staff navigation' })).not.toBeInTheDocument();
    });
    expect(hamburger).toHaveFocus();

    // Role-specific navigation check for CHEF
    await user.click(screen.getByRole('button', { name: 'CHEF' }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(await screen.findByText('Vikramaditya Menon')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Kitchen KDS' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Owner Hub' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Billing' })).not.toBeInTheDocument();

    expect(errorSpy).not.toHaveBeenCalled();
  });
});
