export function MobileCarouselDots({
  items = [],
  activeIndex = 0,
  ariaLabel = 'Carousel',
  getItemLabel = (item, index) => item?.name || item?.title || item?.caption || `Slide ${index + 1}`,
  onSelect,
  onKeyDown,
}) {
  const total = items.length;
  if (total <= 1) return null;

  return (
    <div className="mt-4 flex flex-col items-center gap-2 sm:hidden" aria-label="Carousel navigation">
      <div className="flex items-center gap-1.5" role="tablist" aria-label={`${ariaLabel} slides`}>
        {items.map((item, index) => {
          const isActive = index === activeIndex;
          return (
            <button
              key={item.id ?? item.title ?? item.src ?? index}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-label={`View ${getItemLabel(item, index)} (${index + 1} of ${total})`}
              onClick={() => onSelect(index)}
              onKeyDown={(e) => onKeyDown(e, index)}
              className={`h-2 rounded-full transition-all duration-300 ${
                isActive ? 'w-6 bg-[#E4C590]' : 'w-2 bg-[#9F783C]/40 hover:bg-[#E4C590]/65'
              }`}
            />
          );
        })}
      </div>
      <p className="font-[family-name:var(--font-hero-sans)] text-[10px] font-medium tracking-[1.6px] text-[#CFC6B8]/80 uppercase">
        Swipe to explore · {activeIndex + 1} / {total}
      </p>
    </div>
  );
}
