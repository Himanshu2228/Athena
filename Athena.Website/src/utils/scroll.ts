/**
 * Measure sticky top navigation bar height so scrolled routes and anchor sections
 * land flush below the fixed header rather than hidden underneath it.
 */
export function getStickyHeaderHeight(): number {
  if (typeof document === 'undefined') return 70;
  const header = document.querySelector<HTMLElement>('.site-header');
  return header ? Math.round(header.getBoundingClientRect().height) : 70;
}

export function scrollToTop(behavior: ScrollBehavior = 'auto'): void {
  if (typeof window === 'undefined') return;
  window.scrollTo({ top: 0, left: 0, behavior });
}

export function scrollToSectionId(rawId: string, behavior: ScrollBehavior = 'smooth'): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;
  const cleanId = rawId.replace(/^#/, '').trim();
  const targetId = cleanId === 'features' ? 'pillars' : cleanId;

  if (!targetId || targetId === 'hero') {
    scrollToTop(behavior);
    return true;
  }

  const el = document.getElementById(targetId);
  if (!el) return false;

  const headerOffset = getStickyHeaderHeight();
  const top = Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY - headerOffset));
  window.scrollTo({ top, left: 0, behavior });
  return true;
}
