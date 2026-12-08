export const ERP_CONTROL_SELECTOR = [
  'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="file"]):not([disabled]):not([readonly])',
  'select:not([disabled])',
  'textarea:not([disabled]):not([readonly])',
  '[data-erp-control="true"]:not([disabled])',
].join(', ');

export function getScopeRoot(el: HTMLElement | null): HTMLElement {
  if (!el) return document.body;
  const dialog = el.closest<HTMLElement>('[role="dialog"], [data-erp-modal="true"]');
  if (dialog) return dialog;
  const fixedModal = el.closest<HTMLElement>('.fixed.inset-0');
  if (fixedModal) return fixedModal;
  return (
    el.closest<HTMLElement>('form') ||
    el.closest<HTMLElement>('main') ||
    document.body
  );
}

export function isControlVisible(el: HTMLElement): boolean {
  if (el.closest('[data-enter-ignore="true"]')) return false;
  if (el.closest('[data-erp-dropdown="true"]')) return false;
  if (el.closest('[aria-hidden="true"]')) return false;
  if (el.hasAttribute('disabled')) return false;
  if (el.offsetParent === null) {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    if (style.position !== 'fixed') return false;
  }
  return true;
}

export function getFocusableControls(scopeRoot: HTMLElement): HTMLElement[] {
  return Array.from(scopeRoot.querySelectorAll<HTMLElement>(ERP_CONTROL_SELECTOR)).filter(
    isControlVisible
  );
}

export function focusControlElement(el: HTMLElement | null | undefined): boolean {
  if (!el) return false;
  el.focus();
  if (
    el instanceof HTMLInputElement &&
    typeof el.select === 'function' &&
    el.type !== 'checkbox' &&
    el.type !== 'radio' &&
    el.type !== 'date'
  ) {
    el.select();
  }
  return true;
}

export function focusNextControl(currentEl: HTMLElement | null): boolean {
  if (!currentEl) return false;
  const controlEl = (
    currentEl.matches(ERP_CONTROL_SELECTOR)
      ? currentEl
      : currentEl.closest('[data-erp-control="true"]')
  ) as HTMLElement | null;
  if (!controlEl) return false;

  const scopeRoot = getScopeRoot(controlEl);
  const candidates = getFocusableControls(scopeRoot);
  const idx = candidates.indexOf(controlEl);
  if (idx === -1 || idx + 1 >= candidates.length) return false;

  return focusControlElement(candidates[idx + 1]);
}
