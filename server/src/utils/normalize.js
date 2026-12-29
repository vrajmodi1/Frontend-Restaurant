/**
 * Normalize display strings into lookup/uniqueness keys matching MySQL utf8mb4_unicode_ci
 * without mutating original display values.
 *
 * Used for `categories.nameKey` and `menu_items.nameKey` (whose PostgreSQL columns also
 * carry the `public.app_case_accent_insensitive` ICU collation).
 *
 * @param {string} value
 * @returns {string}
 */
export function normalizeNameKey(value) {
  return String(value ?? '')
    .normalize('NFC')
    .trim()
    .toLowerCase();
}
