import { useCallback, useEffect, useState } from 'react';
import { formatInr } from '../components/DishCard.jsx';
import StaffLayout from '../components/StaffLayout.jsx';
import VegBadge from '../components/VegBadge.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { apiFetch } from '../utils/api.js';

const EMPTY_CATEGORY_FORM = { name: '', description: '', sortOrder: '0' };
const EMPTY_ITEM_FORM = {
  categoryId: '',
  name: '',
  description: '',
  price: '',
  isVeg: true,
  imageUrl: '',
  available: true,
};

export default function MenuManagementPage() {
  const { user } = useAuth();
  const canManage = user?.role === 'OWNER' || user?.role === 'RECEPTIONIST';
  const canToggleAvailability = canManage || user?.role === 'CHEF';

  const [activeTab, setActiveTab] = useState('items'); // 'items' | 'categories'

  // Data
  const [categories, setCategories] = useState([]);
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });

  // Filters (items tab)
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filterCategory, setFilterCategory] = useState('');
  const [filterDiet, setFilterDiet] = useState('all');
  const [filterAvailability, setFilterAvailability] = useState('all');
  const [filterActive, setFilterActive] = useState('all'); // 'all' | 'active' | 'inactive'
  const [sortBy, setSortBy] = useState('name');
  const [sortOrder, setSortOrder] = useState('asc');
  const [page, setPage] = useState(1);

  // Loading & feedback
  const [loadingCategories, setLoadingCategories] = useState(true);
  const [loadingItems, setLoadingItems] = useState(true);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [busyId, setBusyId] = useState(null);

  // Modals
  const [categoryModal, setCategoryModal] = useState({ open: false, mode: 'create', id: null });
  const [categoryForm, setCategoryForm] = useState(EMPTY_CATEGORY_FORM);
  const [categorySaving, setCategorySaving] = useState(false);
  const [categoryError, setCategoryError] = useState('');

  const [itemModal, setItemModal] = useState({ open: false, mode: 'create', id: null });
  const [itemForm, setItemForm] = useState(EMPTY_ITEM_FORM);
  const [itemSaving, setItemSaving] = useState(false);
  const [itemError, setItemError] = useState('');

  const [confirmAction, setConfirmAction] = useState(null); // { kind, id, name, nextActive }

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const showNotice = useCallback((type, text) => {
    setFeedback({ type, text });
  }, []);

  const loadCategories = useCallback(async () => {
    setLoadingCategories(true);
    try {
      const data = await apiFetch('/api/menu/categories?includeInactive=true');
      setCategories(data.categories || []);
    } catch (err) {
      showNotice('error', err.message || 'Unable to load categories.');
    } finally {
      setLoadingCategories(false);
    }
  }, [showNotice]);

  const loadItems = useCallback(async () => {
    setLoadingItems(true);
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', '15');
      params.set('sortBy', sortBy);
      params.set('sortOrder', sortOrder);
      params.set('includeInactive', 'true');
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (filterCategory) params.set('categoryId', filterCategory);
      if (filterDiet === 'veg') params.set('isVeg', 'true');
      if (filterDiet === 'nonveg') params.set('isVeg', 'false');
      if (filterAvailability === 'available') params.set('available', 'true');
      if (filterAvailability === 'soldout') params.set('available', 'false');
      if (filterActive === 'active') params.set('active', 'true');
      if (filterActive === 'inactive') params.set('active', 'false');

      const data = await apiFetch(`/api/menu/items?${params.toString()}`);
      setItems(data.items || []);
      setPagination(data.pagination || { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      showNotice('error', err.message || 'Unable to load menu items.');
    } finally {
      setLoadingItems(false);
    }
  }, [page, sortBy, sortOrder, debouncedSearch, filterCategory, filterDiet, filterAvailability, filterActive, showNotice]);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  // ---------------- Category Form Handlers ----------------

  function openCreateCategory() {
    setCategoryError('');
    setCategoryForm({
      name: '',
      description: '',
      sortOrder: String(categories.length + 1),
    });
    setCategoryModal({ open: true, mode: 'create', id: null });
  }

  function openEditCategory(cat) {
    setCategoryError('');
    setCategoryForm({
      name: cat.name,
      description: cat.description || '',
      sortOrder: String(cat.sortOrder ?? 0),
    });
    setCategoryModal({ open: true, mode: 'edit', id: cat.id });
  }

  async function handleSaveCategory(e) {
    e.preventDefault();
    setCategoryError('');
    if (categoryForm.name.trim().length < 2) {
      setCategoryError('Category name must be at least 2 characters.');
      return;
    }

    setCategorySaving(true);
    try {
      const payload = {
        name: categoryForm.name.trim(),
        description: categoryForm.description.trim() || null,
        sortOrder: Number(categoryForm.sortOrder) || 0,
      };
      if (categoryModal.mode === 'create') {
        await apiFetch('/api/menu/categories', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showNotice('success', `Category "${payload.name}" created.`);
      } else {
        await apiFetch(`/api/menu/categories/${categoryModal.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showNotice('success', `Category "${payload.name}" updated.`);
      }
      setCategoryModal({ open: false, mode: 'create', id: null });
      await Promise.all([loadCategories(), loadItems()]);
    } catch (err) {
      setCategoryError(err.message || 'Unable to save category.');
    } finally {
      setCategorySaving(false);
    }
  }

  // ---------------- Item Form Handlers ----------------

  function openCreateItem() {
    const firstActiveCat = categories.find((c) => c.active);
    setItemError('');
    setItemForm({
      ...EMPTY_ITEM_FORM,
      categoryId: firstActiveCat ? String(firstActiveCat.id) : '',
    });
    setItemModal({ open: true, mode: 'create', id: null });
  }

  function openEditItem(item) {
    setItemError('');
    setItemForm({
      categoryId: String(item.categoryId),
      name: item.name,
      description: item.description || '',
      price: String(item.price),
      isVeg: Boolean(item.isVeg),
      imageUrl: item.imageUrl || '',
      available: Boolean(item.available),
    });
    setItemModal({ open: true, mode: 'edit', id: item.id });
  }

  async function handleSaveItem(e) {
    e.preventDefault();
    setItemError('');
    if (!itemForm.categoryId) {
      setItemError('Please select a category.');
      return;
    }
    if (itemForm.name.trim().length < 2) {
      setItemError('Dish name must be at least 2 characters.');
      return;
    }
    if (!/^\d{1,7}(\.\d{1,2})?$/.test(itemForm.price.trim()) || Number(itemForm.price) <= 0) {
      setItemError('Enter a valid positive INR price (e.g. 280 or 280.50).');
      return;
    }

    setItemSaving(true);
    try {
      const payload = {
        categoryId: Number(itemForm.categoryId),
        name: itemForm.name.trim(),
        description: itemForm.description.trim() || null,
        price: itemForm.price.trim(),
        isVeg: Boolean(itemForm.isVeg),
        imageUrl: itemForm.imageUrl.trim() || null,
        available: Boolean(itemForm.available),
      };
      if (itemModal.mode === 'create') {
        await apiFetch('/api/menu/items', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showNotice('success', `Menu item "${payload.name}" added.`);
      } else {
        await apiFetch(`/api/menu/items/${itemModal.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showNotice('success', `Menu item "${payload.name}" updated. Past bill snapshots remain unchanged.`);
      }
      setItemModal({ open: false, mode: 'create', id: null });
      await Promise.all([loadItems(), loadCategories()]);
    } catch (err) {
      setItemError(err.message || 'Unable to save menu item.');
    } finally {
      setItemSaving(false);
    }
  }

  // ---------------- Quick Actions ----------------

  async function handleToggleAvailability(item) {
    setBusyId(`avail-${item.id}`);
    try {
      await apiFetch(`/api/menu/items/${item.id}/availability`, {
        method: 'PATCH',
        body: JSON.stringify({ available: !item.available }),
      });
      showNotice(
        'success',
        `"${item.name}" marked as ${!item.available ? 'Available' : 'Sold out'}.`
      );
      await loadItems();
    } catch (err) {
      showNotice('error', err.message || 'Unable to update availability.');
    } finally {
      setBusyId(null);
    }
  }

  async function executeStatusChange() {
    if (!confirmAction) return;
    const { kind, id, name, nextActive } = confirmAction;
    setBusyId(`${kind}-${id}`);
    try {
      const endpoint =
        kind === 'category'
          ? `/api/menu/categories/${id}/status`
          : `/api/menu/items/${id}/status`;
      await apiFetch(endpoint, {
        method: 'PATCH',
        body: JSON.stringify({ active: nextActive }),
      });
      showNotice(
        'success',
        `${kind === 'category' ? 'Category' : 'Menu item'} "${name}" ${
          nextActive ? 'reactivated' : 'deactivated'
        }. Historical records remain intact.`
      );
      setConfirmAction(null);
      await Promise.all([loadCategories(), loadItems()]);
    } catch (err) {
      showNotice('error', err.message || 'Unable to update status.');
      setConfirmAction(null);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <StaffLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-stone-900">Menu Management</h1>
            <p className="mt-1 text-sm text-stone-600">
              {canManage
                ? 'Create, edit, activate/deactivate categories and dishes. Soft deactivation preserves all past orders and bills.'
                : canToggleAvailability
                  ? 'View menu items and mark dishes Sold Out or Available.'
                  : 'Read-only view of restaurant menu items and availability.'}
            </p>
          </div>
          {canManage && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={openCreateCategory}
                className="rounded-xl border border-amber-300 bg-white px-4 py-2 text-sm font-semibold text-amber-800 transition hover:bg-amber-50"
              >
                + Add Category
              </button>
              <button
                type="button"
                onClick={openCreateItem}
                className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-800"
              >
                + Add Menu Item
              </button>
            </div>
          )}
        </div>

        {/* Feedback Banner */}
        {feedback.text && (
          <div
            role="status"
            className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm ${
              feedback.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-red-200 bg-red-50 text-red-800'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback({ type: '', text: '' })}
              className="ml-4 text-xs font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Tabs */}
        <div className="flex gap-2 border-b border-stone-200">
          <button
            type="button"
            onClick={() => setActiveTab('items')}
            className={`border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
              activeTab === 'items'
                ? 'border-amber-700 text-amber-800'
                : 'border-transparent text-stone-600 hover:text-stone-900'
            }`}
          >
            Menu Items ({pagination.total})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('categories')}
            className={`border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
              activeTab === 'categories'
                ? 'border-amber-700 text-amber-800'
                : 'border-transparent text-stone-600 hover:text-stone-900'
            }`}
          >
            Categories ({categories.length})
          </button>
        </div>

        {/* ITEMS TAB */}
        {activeTab === 'items' && (
          <div className="space-y-4">
            {/* Filters */}
            <div className="grid grid-cols-1 gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-6">
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search dish…"
                className="rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600 lg:col-span-2"
              />
              <select
                aria-label="Filter by category"
                value={filterCategory}
                onChange={(e) => {
                  setFilterCategory(e.target.value);
                  setPage(1);
                }}
                className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
              >
                <option value="">All Categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {!c.active ? '(Inactive)' : ''}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by diet"
                value={filterDiet}
                onChange={(e) => {
                  setFilterDiet(e.target.value);
                  setPage(1);
                }}
                className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
              >
                <option value="all">Veg &amp; Non-Veg</option>
                <option value="veg">Veg only</option>
                <option value="nonveg">Non-Veg only</option>
              </select>
              <select
                aria-label="Filter by availability"
                value={filterAvailability}
                onChange={(e) => {
                  setFilterAvailability(e.target.value);
                  setPage(1);
                }}
                className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
              >
                <option value="all">All Availability</option>
                <option value="available">Available</option>
                <option value="soldout">Sold out</option>
              </select>
              <select
                aria-label="Filter by active status"
                value={filterActive}
                onChange={(e) => {
                  setFilterActive(e.target.value);
                  setPage(1);
                }}
                className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
              >
                <option value="all">Active &amp; Inactive</option>
                <option value="active">Active only</option>
                <option value="inactive">Inactive only</option>
              </select>
            </div>

            <div className="flex items-center justify-between text-xs text-stone-500">
              <span>Showing {items.length} of {pagination.total} menu item(s)</span>
              <select
                aria-label="Sort items"
                value={`${sortBy}-${sortOrder}`}
                onChange={(e) => {
                  const [sb, so] = e.target.value.split('-');
                  setSortBy(sb);
                  setSortOrder(so);
                  setPage(1);
                }}
                className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs text-stone-700"
              >
                <option value="name-asc">Sort: Name (A–Z)</option>
                <option value="name-desc">Sort: Name (Z–A)</option>
                <option value="price-asc">Sort: Price Low–High</option>
                <option value="price-desc">Sort: Price High–Low</option>
              </select>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white shadow-sm">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="border-b border-stone-200 bg-stone-50 text-xs font-semibold text-stone-600 uppercase">
                  <tr>
                    <th className="px-4 py-3">Dish</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Price (INR)</th>
                    <th className="px-4 py-3">Availability</th>
                    <th className="px-4 py-3">Status</th>
                    {(canManage || canToggleAvailability) && (
                      <th className="px-4 py-3 text-right">Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {loadingItems ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-stone-500">
                        Loading menu items…
                      </td>
                    </tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-stone-500">
                        No menu items match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    items.map((item) => (
                      <tr key={item.id} className={!item.active ? 'bg-stone-50/70 text-stone-500' : ''}>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <VegBadge isVeg={item.isVeg} />
                            <div>
                              <p className="font-semibold text-stone-900">{item.name}</p>
                              {item.description && (
                                <p className="line-clamp-1 max-w-xs text-xs text-stone-500">
                                  {item.description}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-stone-700">
                          {item.categoryName}
                          {!item.categoryActive && (
                            <span className="ml-1.5 rounded bg-stone-200 px-1.5 py-0.5 text-[10px] font-semibold text-stone-600">
                              Cat. off
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-semibold text-stone-900">
                          {formatInr(item.price)}
                        </td>
                        <td className="px-4 py-3">
                          {canToggleAvailability ? (
                            <button
                              type="button"
                              disabled={busyId === `avail-${item.id}`}
                              onClick={() => handleToggleAvailability(item)}
                              className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                                item.available
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                  : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                              }`}
                            >
                              {item.available ? 'Available' : 'Sold out'}
                            </button>
                          ) : (
                            <span
                              className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                                item.available
                                  ? 'bg-emerald-50 text-emerald-800'
                                  : 'bg-red-50 text-red-700'
                              }`}
                            >
                              {item.available ? 'Available' : 'Sold out'}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              item.active
                                ? 'bg-blue-50 text-blue-800'
                                : 'bg-stone-200 text-stone-700'
                            }`}
                          >
                            {item.active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        {(canManage || canToggleAvailability) && (
                          <td className="px-4 py-3 text-right">
                            {canManage && (
                              <div className="inline-flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => openEditItem(item)}
                                  className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmAction({
                                      kind: 'item',
                                      id: item.id,
                                      name: item.name,
                                      nextActive: !item.active,
                                    })
                                  }
                                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                                    item.active
                                      ? 'border-red-200 text-red-700 hover:bg-red-50'
                                      : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                                  }`}
                                >
                                  {item.active ? 'Deactivate' : 'Reactivate'}
                                </button>
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {pagination.totalPages > 1 && (
              <div className="flex items-center justify-between text-sm">
                <span className="text-stone-600">
                  Page {pagination.page} of {pagination.totalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={!pagination.hasPreviousPage}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 font-medium disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={!pagination.hasNextPage}
                    onClick={() => setPage((p) => p + 1)}
                    className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 font-medium disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* CATEGORIES TAB */}
        {activeTab === 'categories' && (
          <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white shadow-sm">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead className="border-b border-stone-200 bg-stone-50 text-xs font-semibold text-stone-600 uppercase">
                <tr>
                  <th className="px-4 py-3">Order</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Items</th>
                  <th className="px-4 py-3">Status</th>
                  {canManage && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {loadingCategories ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-stone-500">
                      Loading categories…
                    </td>
                  </tr>
                ) : categories.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-stone-500">
                      No categories found.
                    </td>
                  </tr>
                ) : (
                  categories.map((cat) => (
                    <tr key={cat.id} className={!cat.active ? 'bg-stone-50/70 text-stone-500' : ''}>
                      <td className="px-4 py-3 font-mono text-xs text-stone-600">
                        {cat.sortOrder}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-stone-900">{cat.name}</p>
                        {cat.description && (
                          <p className="text-xs text-stone-500">{cat.description}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-stone-700">{cat.itemCount ?? 0}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            cat.active
                              ? 'bg-blue-50 text-blue-800'
                              : 'bg-stone-200 text-stone-700'
                          }`}
                        >
                          {cat.active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      {canManage && (
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex gap-2">
                            <button
                              type="button"
                              onClick={() => openEditCategory(cat)}
                              className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmAction({
                                  kind: 'category',
                                  id: cat.id,
                                  name: cat.name,
                                  nextActive: !cat.active,
                                })
                              }
                              className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                                cat.active
                                  ? 'border-red-200 text-red-700 hover:bg-red-50'
                                  : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                              }`}
                            >
                              {cat.active ? 'Deactivate' : 'Activate'}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Category Modal */}
      {categoryModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-stone-900">
              {categoryModal.mode === 'create' ? 'Add Category' : 'Edit Category'}
            </h2>
            {categoryError && (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {categoryError}
              </div>
            )}
            <form onSubmit={handleSaveCategory} className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">Name *</label>
                <input
                  type="text"
                  required
                  value={categoryForm.name}
                  onChange={(e) => setCategoryForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Description
                </label>
                <textarea
                  rows={3}
                  value={categoryForm.description}
                  onChange={(e) => setCategoryForm((f) => ({ ...f, description: e.target.value }))}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Display Order
                </label>
                <input
                  type="number"
                  min={0}
                  value={categoryForm.sortOrder}
                  onChange={(e) => setCategoryForm((f) => ({ ...f, sortOrder: e.target.value }))}
                  className="w-28 rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCategoryModal({ open: false, mode: 'create', id: null })}
                  className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={categorySaving}
                  className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
                >
                  {categorySaving ? 'Saving…' : 'Save Category'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Menu Item Modal */}
      {itemModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-stone-900">
              {itemModal.mode === 'create' ? 'Add Menu Item' : 'Edit Menu Item'}
            </h2>
            {itemError && (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {itemError}
              </div>
            )}
            <form onSubmit={handleSaveItem} className="mt-4 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Category *
                  </label>
                  <select
                    required
                    value={itemForm.categoryId}
                    onChange={(e) => setItemForm((f) => ({ ...f, categoryId: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
                  >
                    <option value="">Select category</option>
                    {categories
                      .filter((c) => c.active || String(c.id) === itemForm.categoryId)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Price (INR) *
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    placeholder="280.00"
                    value={itemForm.price}
                    onChange={(e) => setItemForm((f) => ({ ...f, price: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Dish Name *
                </label>
                <input
                  type="text"
                  required
                  value={itemForm.name}
                  onChange={(e) => setItemForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={itemForm.description}
                  onChange={(e) => setItemForm((f) => ({ ...f, description: e.target.value }))}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Image URL (optional)
                </label>
                <input
                  type="url"
                  placeholder="https://..."
                  value={itemForm.imageUrl}
                  onChange={(e) => setItemForm((f) => ({ ...f, imageUrl: e.target.value }))}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                />
              </div>

              <div className="flex flex-wrap gap-6 pt-1 text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={itemForm.isVeg}
                    onChange={(e) => setItemForm((f) => ({ ...f, isVeg: e.target.checked }))}
                    className="h-4 w-4 accent-emerald-700"
                  />
                  Vegetarian
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={itemForm.available}
                    onChange={(e) => setItemForm((f) => ({ ...f, available: e.target.checked }))}
                    className="h-4 w-4 accent-amber-700"
                  />
                  Available for ordering
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setItemModal({ open: false, mode: 'create', id: null })}
                  className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={itemSaving}
                  className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
                >
                  {itemSaving ? 'Saving…' : 'Save Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmation Dialog for Activate / Deactivate */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-stone-900">
              {confirmAction.nextActive ? 'Reactivate' : 'Deactivate'}{' '}
              {confirmAction.kind === 'category' ? 'Category' : 'Menu Item'}?
            </h2>
            <p className="mt-2 text-sm text-stone-600">
              {confirmAction.nextActive
                ? `"${confirmAction.name}" will become visible on the public menu again.`
                : `"${confirmAction.name}" will be hidden from the public menu. Historical orders and bills will NOT be altered or deleted.`}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(busyId)}
                onClick={executeStatusChange}
                className={`rounded-xl px-4 py-2 text-sm font-semibold text-white ${
                  confirmAction.nextActive
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-red-700 hover:bg-red-800'
                }`}
              >
                {confirmAction.nextActive ? 'Confirm Activate' : 'Confirm Deactivate'}
              </button>
            </div>
          </div>
        </div>
      )}
    </StaffLayout>
  );
}

