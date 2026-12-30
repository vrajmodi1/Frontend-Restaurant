import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  clearRecipe,
  createRecipe,
  fetchRecipeByMenuItem,
  fetchRecipes,
  replaceRecipe,
} from '../../services/inventoryApi.js';

function money(val) {
  if (val === undefined || val === null || val === '') return '—';
  return `₹${val}`;
}

const QTY_RE = /^\d{1,9}(\.\d{1,3})?$/;

export default function RecipesPanel({
  role = 'CHEF',
  ingredients = [],
  refreshKey = 0,
}) {
  const isOwner = role === 'OWNER';

  const [filters, setFilters] = useState({ q: '', configured: '', page: 1 });
  const [recipes, setRecipes] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [selectedId, setSelectedId] = useState(null);
  const [selectedRecipe, setSelectedRecipe] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Edit / Create state (OWNER only)
  const [editMode, setEditMode] = useState(false);
  const [draftItems, setDraftItems] = useState([]);
  const [draftBaseline, setDraftBaseline] = useState('[]');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  // Clear recipe confirmation modal
  const [clearModal, setClearModal] = useState({ open: false, saving: false, error: '' });

  const listReqRef = useRef(0);
  const detailReqRef = useRef(0);
  const editModeRef = useRef(false);
  editModeRef.current = editMode;

  const isDirty = useMemo(() => {
    if (!editMode) return false;
    const snap = JSON.stringify(draftItems.map((r) => ({ i: String(r.ingredientId), q: String(r.quantity).trim() })));
    return snap !== draftBaseline;
  }, [editMode, draftItems, draftBaseline]);

  const ingredientById = useMemo(
    () => new Map((ingredients || []).map((i) => [String(i.id), i])),
    [ingredients]
  );

  const loadList = useCallback(async ({ background = false } = {}) => {
    const myId = listReqRef.current + 1;
    listReqRef.current = myId;
    if (!background) {
      setLoading(true);
      setError('');
    }
    try {
      const res = await fetchRecipes({
        q: filters.q,
        configured: filters.configured,
        page: filters.page,
        limit: 20,
      });
      if (myId !== listReqRef.current) return;
      setRecipes(res.recipes || []);
      setPagination(res.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 });
    } catch (err) {
      if (myId !== listReqRef.current) return;
      if (!background) setError(err.message || 'Failed to load recipes.');
    } finally {
      if (myId === listReqRef.current && !background) setLoading(false);
    }
  }, [filters]);

  const loadDetail = useCallback(async (menuItemId, { background = false } = {}) => {
    if (!menuItemId) {
      setSelectedRecipe(null);
      return;
    }
    const myId = detailReqRef.current + 1;
    detailReqRef.current = myId;
    // Do not show disruptive loading spinner or drop unsaved edits on background Socket.IO refreshes
    if (!background) {
      setDetailLoading(true);
      setSaveError('');
    }
    try {
      const res = await fetchRecipeByMenuItem(menuItemId);
      if (myId !== detailReqRef.current) return;
      setSelectedRecipe(res.recipe || null);
      if (!background && !editModeRef.current) {
        setEditMode(false);
      }
    } catch (err) {
      if (myId !== detailReqRef.current) return;
      if (!background) {
        setError(err.message || 'Failed to load recipe details.');
        setSelectedRecipe(null);
      }
    } finally {
      if (myId === detailReqRef.current && !background) setDetailLoading(false);
    }
  }, []);

  const prevSelectedIdRef = useRef(null);
  const prevRefreshKeyRef = useRef(refreshKey);
  const prevListRefreshKeyRef = useRef(refreshKey);

  useEffect(() => {
    const isRefreshOnly = prevListRefreshKeyRef.current !== refreshKey;
    prevListRefreshKeyRef.current = refreshKey;
    loadList({ background: isRefreshOnly });
  }, [loadList, refreshKey]);

  useEffect(() => {
    const idChanged = prevSelectedIdRef.current !== selectedId;
    const isRefreshOnly = !idChanged && prevRefreshKeyRef.current !== refreshKey;
    prevSelectedIdRef.current = selectedId;
    prevRefreshKeyRef.current = refreshKey;
    if (!selectedId) return;
    if (isRefreshOnly && editModeRef.current) {
      // Preserve unsaved recipe edits completely during stock/PO socket refreshes
      return;
    }
    loadDetail(selectedId, { background: isRefreshOnly });
  }, [selectedId, refreshKey, loadDetail]);

  function confirmDiscardIfDirty() {
    if (!isDirty) return true;
    return window.confirm('You have unsaved recipe changes. Discard them and continue?');
  }

  function handleSelectMenuItem(recipeRow) {
    if (recipeRow.menuItemId === selectedId) return;
    if (!confirmDiscardIfDirty()) return;
    setNotice('');
    setSaveError('');
    setEditMode(false);
    setSelectedId(recipeRow.menuItemId);
  }

  function handleCancelEditing() {
    if (!confirmDiscardIfDirty()) return;
    setEditMode(false);
    setSaveError('');
  }

  function startEditing() {
    if (!isOwner || !selectedRecipe) return;
    setNotice('');
    setSaveError('');
    const initial =
      (selectedRecipe.items || []).length > 0
        ? selectedRecipe.items.map((it) => ({
            ingredientId: String(it.ingredientId),
            quantity: it.quantity || '',
            existingInactive: !it.ingredientActive,
            fallbackName: it.ingredientName,
            fallbackUnit: it.unit,
          }))
        : [{ ingredientId: '', quantity: '', existingInactive: false }];
    setDraftItems(initial);
    setDraftBaseline(JSON.stringify(initial.map((r) => ({ i: String(r.ingredientId), q: String(r.quantity).trim() }))));
    setEditMode(true);
  }

  function handleAddRow() {
    setDraftItems((prev) => [...prev, { ingredientId: '', quantity: '', existingInactive: false }]);
  }

  function handleRemoveRow(idx) {
    setDraftItems((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSaveRecipe(e) {
    e.preventDefault();
    if (!isOwner || !selectedRecipe || saving) return;
    setSaveError('');
    setNotice('');

    if (draftItems.length === 0) {
      setSaveError('Add at least one ingredient (or use Clear Recipe to remove all ingredients).');
      return;
    }

    const seen = new Set();
    const payloadItems = [];
    for (let i = 0; i < draftItems.length; i += 1) {
      const row = draftItems[i];
      const ingId = Number(row.ingredientId);
      if (!ingId) {
        setSaveError(`Select an ingredient for row ${i + 1}.`);
        return;
      }
      if (seen.has(ingId)) {
        setSaveError('Duplicate ingredients are not allowed in a recipe.');
        return;
      }
      seen.add(ingId);
      const qtyStr = String(row.quantity || '').trim();
      if (!QTY_RE.test(qtyStr) || /^0+(\.0+)?$/.test(qtyStr)) {
        setSaveError(`Enter a positive quantity (up to 3 decimals) for row ${i + 1}.`);
        return;
      }
      payloadItems.push({ ingredientId: ingId, quantity: qtyStr });
    }

    setSaving(true);
    try {
      const res = selectedRecipe.isConfigured
        ? await replaceRecipe(selectedRecipe.menuItemId, payloadItems)
        : await createRecipe(selectedRecipe.menuItemId, payloadItems);
      setSelectedRecipe(res.recipe);
      setEditMode(false);
      setNotice(
        selectedRecipe.isConfigured
          ? `Recipe updated for ${res.recipe.menuItemName}.`
          : `Recipe created for ${res.recipe.menuItemName}.`
      );
      await loadList();
    } catch (err) {
      setSaveError(err.message || 'Could not save recipe.');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmClear() {
    if (!isOwner || !selectedRecipe || clearModal.saving) return;
    setClearModal((p) => ({ ...p, saving: true, error: '' }));
    setNotice('');
    try {
      const res = await clearRecipe(selectedRecipe.menuItemId);
      setSelectedRecipe(res.recipe);
      setEditMode(false);
      setClearModal({ open: false, saving: false, error: '' });
      setNotice(`Cleared recipe for ${res.recipe.menuItemName}. Historical stock movements are unchanged.`);
      await loadList();
    } catch (err) {
      setClearModal((p) => ({ ...p, saving: false, error: err.message || 'Could not clear recipe.' }));
    }
  }

  return (
    <section className="space-y-4">
      {notice && (
        <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800">
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left column: Menu item list / selector */}
        <div className="space-y-3 rounded-xl border border-stone-200 bg-white p-4 shadow-sm lg:col-span-5">
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              type="text"
              placeholder="Search menu item…"
              aria-label="Search menu item"
              value={filters.q}
              onChange={(e) => setFilters((p) => ({ ...p, q: e.target.value, page: 1 }))}
              className="rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-amber-600 focus:outline-none"
            />
            <select
              aria-label="Recipe configuration filter"
              value={filters.configured}
              onChange={(e) => setFilters((p) => ({ ...p, configured: e.target.value, page: 1 }))}
              className="rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-amber-600 focus:outline-none"
            >
              <option value="">All Menu Items</option>
              <option value="true">Recipe Configured</option>
              <option value="false">No Recipe Yet</option>
            </select>
          </div>

          {loading ? (
            <p className="py-8 text-center text-sm text-stone-500">Loading recipes…</p>
          ) : recipes.length === 0 ? (
            <p className="py-8 text-center text-sm text-stone-500">No menu items match your filters.</p>
          ) : (
            <div className="divide-y divide-stone-100">
              {recipes.map((r) => {
                const isSelected = selectedId === r.menuItemId;
                return (
                  <button
                    key={r.menuItemId}
                    type="button"
                    onClick={() => handleSelectMenuItem(r)}
                    className={`flex w-full items-start justify-between gap-2 px-3 py-2.5 text-left transition ${
                      isSelected ? 'rounded-lg bg-amber-50 ring-1 ring-amber-300' : 'hover:bg-stone-50'
                    }`}
                  >
                    <div>
                      <p className="text-sm font-semibold text-stone-900">
                        {r.menuItemName}
                        {r.active === false && (
                          <span className="ml-1.5 rounded bg-stone-200 px-1.5 py-0.5 text-[10px] font-semibold text-stone-700">
                            Inactive
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-stone-500">
                        {r.categoryName || 'Uncategorized'} · {r.isVeg ? 'Veg' : 'Non-Veg'}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          r.isConfigured ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-700'
                        }`}
                      >
                        {r.isConfigured ? `${r.ingredientCount} ingredient${r.ingredientCount === 1 ? '' : 's'}` : 'No recipe'}
                      </span>
                      {r.autoSoldOut && (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700">
                          Auto Sold Out
                        </span>
                      )}
                      {r.hasInactiveIngredient && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                          Inactive Ing.
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {pagination.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-stone-100 pt-3 text-xs text-stone-600">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total})
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => setFilters((p) => ({ ...p, page: p.page - 1 }))}
                  className="rounded border border-stone-300 px-2.5 py-1 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setFilters((p) => ({ ...p, page: p.page + 1 }))}
                  className="rounded border border-stone-300 px-2.5 py-1 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right column: Recipe detail / editor */}
        <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm lg:col-span-7">
          {!selectedId ? (
            <div className="py-12 text-center text-sm text-stone-500">
              Select a menu item to view {isOwner ? 'or configure ' : ''}its recipe ingredients per portion.
            </div>
          ) : detailLoading ? (
            <p className="py-12 text-center text-sm text-stone-500">Loading recipe details…</p>
          ) : !selectedRecipe ? (
            <p className="py-12 text-center text-sm text-stone-500">Recipe details unavailable.</p>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-200 pb-3">
                <div>
                  <h2 className="text-lg font-bold text-stone-900">
                    {selectedRecipe.menuItemName}
                    {selectedRecipe.active === false && (
                      <span className="ml-2 rounded bg-stone-200 px-2 py-0.5 align-middle text-xs font-semibold text-stone-700">
                        Inactive
                      </span>
                    )}
                  </h2>
                  <p className="mt-0.5 text-xs text-stone-600">
                    {selectedRecipe.categoryName || 'Uncategorized'}
                    {selectedRecipe.autoSoldOut ? ' · Auto Sold Out (insufficient/inactive ingredient)' : ''}
                  </p>
                </div>
                {isOwner && !editMode && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={startEditing}
                      className="rounded-lg bg-amber-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
                    >
                      {selectedRecipe.isConfigured ? 'Edit Recipe' : '+ Configure Recipe'}
                    </button>
                    {selectedRecipe.isConfigured && (
                      <button
                        type="button"
                        onClick={() => setClearModal({ open: true, saving: false, error: '' })}
                        className="rounded-lg border border-red-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                      >
                        Clear Recipe
                      </button>
                    )}
                  </div>
                )}
              </div>

              {isOwner && !editMode && selectedRecipe.isConfigured && (
                <div className="rounded-lg border border-purple-200 bg-purple-50 px-3.5 py-2 text-xs text-purple-900">
                  Estimated Recipe Cost (per portion):{' '}
                  <strong className="font-mono text-sm">{money(selectedRecipe.estimatedRecipeCost)}</strong>
                </div>
              )}

              {editMode ? (
                <form onSubmit={handleSaveRecipe} className="space-y-3">
                  {saveError && (
                    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                      {saveError}
                    </div>
                  )}

                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-stone-800">Ingredients per Portion</span>
                    <button
                      type="button"
                      onClick={handleAddRow}
                      className="rounded border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                    >
                      + Add Ingredient
                    </button>
                  </div>

                  <div className="space-y-2">
                    {draftItems.map((row, idx) => {
                      const selectedIng = ingredientById.get(String(row.ingredientId));
                      const unitLabel = selectedIng?.unit || row.fallbackUnit || '';
                      return (
                        <div key={idx} className="grid gap-2 rounded-lg border border-stone-200 bg-stone-50 p-3 sm:grid-cols-12">
                          <select
                            required
                            aria-label={`Ingredient row ${idx + 1}`}
                            value={row.ingredientId}
                            onChange={(e) =>
                              setDraftItems((prev) => {
                                const next = [...prev];
                                next[idx] = { ...next[idx], ingredientId: e.target.value, existingInactive: false };
                                return next;
                              })
                            }
                            className="rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs sm:col-span-6"
                          >
                            <option value="">Select ingredient…</option>
                            {row.existingInactive && row.ingredientId && (
                              <option value={row.ingredientId}>
                                {row.fallbackName} ({row.fallbackUnit}) [INACTIVE]
                              </option>
                            )}
                            {ingredients
                              .filter((i) => i.active)
                              .map((ing) => (
                                <option key={ing.id} value={ing.id}>
                                  {ing.name} ({ing.unit})
                                </option>
                              ))}
                          </select>
                          <div className="flex items-center gap-1.5 sm:col-span-4">
                            <input
                              required
                              inputMode="decimal"
                              aria-label={`Quantity row ${idx + 1}`}
                              placeholder="Qty"
                              value={row.quantity}
                              onChange={(e) =>
                                setDraftItems((prev) => {
                                  const next = [...prev];
                                  next[idx] = { ...next[idx], quantity: e.target.value };
                                  return next;
                                })
                              }
                              className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 font-mono text-xs"
                            />
                            {unitLabel && <span className="text-xs font-medium text-stone-600">{unitLabel}</span>}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveRow(idx)}
                            className="rounded px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 sm:col-span-2"
                          >
                            Remove
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleCancelEditing}
                      className="rounded-lg border border-stone-300 px-4 py-2 text-xs font-medium text-stone-700"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="rounded-lg bg-amber-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      {saving ? 'Saving…' : 'Save Recipe'}
                    </button>
                  </div>
                </form>
              ) : (selectedRecipe.items || []).length === 0 ? (
                <div className="rounded-lg border border-dashed border-stone-300 p-8 text-center text-sm text-stone-500">
                  No recipe configured yet. Orders for this menu item will continue working normally without stock deduction.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[480px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-stone-200 uppercase text-stone-500">
                        <th className="py-2 pr-2">Ingredient</th>
                        <th className="px-2 py-2 text-right">Qty / Portion</th>
                        <th className="px-2 py-2 text-right">On Hand</th>
                        <th className="px-2 py-2">Status</th>
                        {isOwner && <th className="py-2 pl-2 text-right">Est. Line Cost</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {selectedRecipe.items.map((it) => (
                        <tr key={it.id}>
                          <td className="py-2.5 pr-2 font-medium text-stone-900">
                            {it.ingredientName}
                            {!it.ingredientActive && (
                              <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                Inactive
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono font-semibold text-stone-900">
                            {it.quantity} {it.unit}
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono text-stone-600">
                            {it.currentQty} {it.unit}
                          </td>
                          <td className="px-2 py-2.5">
                            {it.isShortfall ? (
                              <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700">
                                Shortfall
                              </span>
                            ) : (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                                OK
                              </span>
                            )}
                          </td>
                          {isOwner && (
                            <td className="py-2.5 pl-2 text-right font-mono text-purple-900">
                              {money(it.estimatedLineCost)}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Clear Recipe Confirmation Modal */}
      {clearModal.open && selectedRecipe && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md space-y-4 rounded-xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-stone-900">Clear recipe for {selectedRecipe.menuItemName}?</h3>
            <p className="text-sm text-stone-600">
              All {selectedRecipe.ingredientCount} recipe ingredient(s) will be removed. Future orders for this item will
              not deduct stock, and any auto-sold-out status will be cleared. Historical stock movements are preserved.
            </p>
            {clearModal.error && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {clearModal.error}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={clearModal.saving}
                onClick={() => setClearModal({ open: false, saving: false, error: '' })}
                className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearModal.saving}
                onClick={handleConfirmClear}
                className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {clearModal.saving ? 'Clearing…' : 'Confirm Clear'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
