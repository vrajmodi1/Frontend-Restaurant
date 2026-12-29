import { useCallback, useEffect, useMemo, useState } from 'react';
import AboutSection from '../components/customer/AboutSection.jsx';
import AmbientBackdrop from '../components/customer/AmbientBackdrop.jsx';
import CustomerContactSection from '../components/customer/CustomerContactSection.jsx';
import CustomerFooter from '../components/customer/CustomerFooter.jsx';
import CustomerNavbar from '../components/customer/CustomerNavbar.jsx';
import FeaturesSection from '../components/customer/FeaturesSection.jsx';
import FoodPhotographyBanner from '../components/customer/FoodPhotographyBanner.jsx';
import GallerySection from '../components/customer/GallerySection.jsx';
import HeroSlideshow from '../components/customer/HeroSlideshow.jsx';
import SignatureDishesSection from '../components/customer/SignatureDishesSection.jsx';
import TastingMenuSection from '../components/customer/TastingMenuSection.jsx';
import { apiUrl } from '../utils/config.js';
import { selectSignatureDishes } from '../utils/menuSelection.js';

export default function HomePage() {
  const [restaurant, setRestaurant] = useState(null);
  const [categories, setCategories] = useState([]);
  const [featured, setFeatured] = useState([]);
  const [fallbackCatalog, setFallbackCatalog] = useState([]);
  const [featuredError, setFeaturedError] = useState('');
  const [overviewReloadTick, setOverviewReloadTick] = useState(0);

  // Menu catalog & filters
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [dietFilter, setDietFilter] = useState('all'); // 'all' | 'veg' | 'nonveg'
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [sortBy, setSortBy] = useState('name');
  const [sortOrder, setSortOrder] = useState('asc');
  const [page, setPage] = useState(1);
  const [menuError, setMenuError] = useState('');
  const [menuReloadTick, setMenuReloadTick] = useState(0);

  const [initialLoading, setInitialLoading] = useState(true);
  const [menuLoading, setMenuLoading] = useState(true);
  const [error, setError] = useState('');

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Load restaurant info, active categories, and featured/popular dishes once (or on retry)
  useEffect(() => {
    let active = true;
    async function loadOverview() {
      setInitialLoading(true);
      setFeaturedError('');
      try {
        const [restRes, catRes, featRes] = await Promise.all([
          fetch(apiUrl('/api/menu/public/restaurant')),
          fetch(apiUrl('/api/menu/public/categories')),
          fetch(apiUrl('/api/menu/public/featured?limit=6')),
        ]);
        const [restData, catData, featData] = await Promise.all([
          restRes.json(),
          catRes.json(),
          featRes.json(),
        ]);
        if (!active) return;

        if (restRes.ok) setRestaurant(restData.restaurant);
        if (catRes.ok) setCategories(catData.categories || []);

        const rawFeatured = featRes.ok ? featData.items || [] : [];
        setFeatured(rawFeatured);

        const availableFeaturedCount = rawFeatured.filter(
          (item) => item && item.active !== false && item.categoryActive !== false && item.available
        ).length;

        // If featured endpoint fails or has fewer than 6 available dishes, fall back cleanly to active available catalog items
        if (!featRes.ok || availableFeaturedCount < 6) {
          try {
            const catItemsRes = await fetch(
              apiUrl('/api/menu/public/items?page=1&limit=12&available=true')
            );
            const catItemsData = await catItemsRes.json();
            if (active && catItemsRes.ok) {
              setFallbackCatalog(catItemsData.items || []);
            } else if (active && !featRes.ok) {
              setFeaturedError(
                featData?.error?.message || 'Unable to reach Spice Courtyard menu service.'
              );
            }
          } catch {
            if (active && !featRes.ok) {
              setFeaturedError('Unable to reach Spice Courtyard menu service.');
            }
          }
        }

        if (!restRes.ok || !catRes.ok) {
          setError('Some restaurant details could not be loaded right now.');
        } else {
          setError('');
        }
      } catch {
        if (active) {
          setError('Unable to reach Spice Courtyard menu service.');
          setFeaturedError('Unable to reach Spice Courtyard menu service.');
        }
      } finally {
        if (active) setInitialLoading(false);
      }
    }
    loadOverview();
    return () => {
      active = false;
    };
  }, [overviewReloadTick]);

  const handleRetryOverview = useCallback(() => {
    setOverviewReloadTick((n) => n + 1);
  }, []);

  const signatureDishes = useMemo(
    () =>
      selectSignatureDishes({
        featuredItems: featured,
        fallbackItems: fallbackCatalog,
        limit: 6,
      }),
    [featured, fallbackCatalog]
  );

  // Load filtered menu items whenever query changes
  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    async function loadMenu() {
      setMenuLoading(true);
      setMenuError('');
      try {
        const params = new URLSearchParams();
        params.set('page', String(page));
        params.set('limit', '12');
        params.set('sortBy', sortBy);
        params.set('sortOrder', sortOrder);
        if (debouncedSearch) params.set('search', debouncedSearch);
        if (selectedCategory) params.set('categoryId', selectedCategory);
        if (dietFilter === 'veg') params.set('isVeg', 'true');
        if (dietFilter === 'nonveg') params.set('isVeg', 'false');
        if (onlyAvailable) params.set('available', 'true');

        const res = await fetch(apiUrl(`/api/menu/public/items?${params.toString()}`), {
          signal: controller.signal,
        });
        const data = await res.json();
        if (!active) return;
        if (res.ok) {
          setItems(data.items || []);
          setPagination(data.pagination || { page: 1, totalPages: 1, total: 0 });
        } else {
          setMenuError(data?.error?.message || 'Unable to load menu items.');
        }
      } catch (err) {
        if (err?.name !== 'AbortError' && active) {
          setMenuError('Unable to load menu items.');
        }
      } finally {
        if (active) setMenuLoading(false);
      }
    }
    loadMenu();
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    debouncedSearch,
    selectedCategory,
    dietFilter,
    onlyAvailable,
    sortBy,
    sortOrder,
    page,
    menuReloadTick,
  ]);

  function handleSearchChange(value) {
    setSearchInput(value);
    setPage(1);
    if (value === '') {
      setDebouncedSearch('');
    }
  }

  function handleSortChange(value) {
    setPage(1);
    if (value === 'name-asc') {
      setSortBy('name');
      setSortOrder('asc');
    } else if (value === 'price-asc') {
      setSortBy('price');
      setSortOrder('asc');
    } else if (value === 'price-desc') {
      setSortBy('price');
      setSortOrder('desc');
    } else if (value === 'popular-desc') {
      setSortBy('popular');
      setSortOrder('desc');
    }
  }

  function clearFilters() {
    setSearchInput('');
    setDebouncedSearch('');
    setSelectedCategory('');
    setDietFilter('all');
    setOnlyAvailable(false);
    setSortBy('name');
    setSortOrder('asc');
    setPage(1);
  }

  const brandName = restaurant?.restaurantName || 'Spice Courtyard';

  useEffect(() => {
    document.title = `${brandName} — Contemporary Indian Dining`;
  }, [brandName]);

  return (
    <div className="relative min-h-screen bg-[#090908] text-[#F5EFE6]">
      <AmbientBackdrop />

      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-[#D4AF63] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-[#090908]"
      >
        Skip to main content
      </a>

      <CustomerNavbar brandName={brandName} restaurant={restaurant} />

      {/* Full-Screen Centered Hero Carousel matching Dark Luxury reference */}
      <section
        id="top"
        className="relative z-10 flex min-h-[100svh] w-full flex-col justify-center overflow-hidden border-b border-[#9F783C]/25 bg-[#161718]"
      >
        <HeroSlideshow />
      </section>

      <main id="main-content" className="relative z-10">
        {error && (
          <div className="mx-auto mt-8 max-w-6xl px-4 sm:px-6">
            <div
              role="alert"
              className="rounded-2xl border border-red-400/40 bg-red-950/70 px-5 py-4 text-sm font-medium text-red-100"
            >
              {error}
            </div>
          </div>
        )}

        {/* Signature Dishes */}
        <SignatureDishesSection
          dishes={signatureDishes}
          loading={initialLoading}
          errorMessage={featuredError}
          onRetry={handleRetryOverview}
        />

        {/* Wide Bright Culinary Banner 1: Royal Dum Biryani */}
        <FoodPhotographyBanner
          src="/images/dish-biryani.jpg"
          alt="Steaming saffron dum biryani in a clay handi with cooling raita and brass spoon"
          eyebrow="Slow-Sealed Clay Handis"
          title="Saffron Dum"
          accentTitle="Biryani"
          description="Aged basmati steamed over caramelized onions, saffron milk, and toasted whole spices."
          ctaLabel="Browse Tasting Menu"
          ctaHref="/#menu"
          objectPosition="object-[65%_center]"
        />

        {/* Full Interactive Menu */}
        <TastingMenuSection
          categories={categories}
          selectedCategory={selectedCategory}
          onSelectCategory={(catId) => {
            setSelectedCategory(catId);
            setPage(1);
          }}
          searchInput={searchInput}
          onSearchChange={handleSearchChange}
          dietFilter={dietFilter}
          onDietChange={(diet) => {
            setDietFilter(diet);
            setPage(1);
          }}
          sortBy={sortBy}
          sortOrder={sortOrder}
          onSortChange={(e) => handleSortChange(e.target.value)}
          onlyAvailable={onlyAvailable}
          onOnlyAvailableChange={(checked) => {
            setOnlyAvailable(checked);
            setPage(1);
          }}
          items={items}
          pagination={pagination}
          page={page}
          onPageChange={setPage}
          loading={menuLoading}
          errorMessage={menuError}
          onRetry={() => setMenuReloadTick((tick) => tick + 1)}
          onClearFilters={clearFilters}
          gstRate={restaurant?.gstRate || '5.00'}
        />

        {/* Wide Bright Culinary Banner 2: Charcoal Tandoor Craft */}
        <FoodPhotographyBanner
          src="/images/dish-tandoor.jpg"
          alt="Charcoal-grilled tandoori skewers with mint chutney and warm spices on dark slate"
          eyebrow="Live Wood-Charcoal Grill"
          title="Clay-Oven"
          accentTitle="Signatures"
          description="Hung-curd marinades and Kashmiri chilli seared to order in glowing terracotta tandoor ovens."
          ctaLabel="Reserve a Table"
          ctaHref="/#contact"
          objectPosition="object-[60%_center]"
        />

        <AboutSection brandName={brandName} restaurant={restaurant} />
        <FeaturesSection />
        <GallerySection brandName={brandName} />
        <CustomerContactSection restaurant={restaurant} />
      </main>

      <CustomerFooter brandName={brandName} restaurant={restaurant} />
    </div>
  );
}
