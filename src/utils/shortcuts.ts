import { useEffect } from 'react';

export type ShortcutAction =
  | 'nav:invoices'
  | 'nav:parties'
  | 'nav:items'
  | 'nav:units'
  | 'nav:currencies'
  | 'nav:account-groups'
  | 'nav:customer-groups'
  | 'nav:supplier-groups'
  | 'nav:chart-of-accounts'
  | 'nav:ledger'
  | 'nav:vouchers'
  | 'nav:journal-entries'
  | 'nav:journal-report'
  | 'nav:reports'
  | 'nav:new-invoice'
  | 'nav:back'
  | 'action:help'
  | 'action:new'
  | 'action:search'
  | 'action:toggle-post'
  | 'action:edit'
  | 'action:browse'
  | 'action:print'
  | 'action:save'
  | 'action:balance-journal'
  | 'action:undo'
  | 'action:delete'
  | 'action:export'
  | 'action:escape'
  | 'grid:add-row'
  | 'grid:delete-row'
  | 'record:first'
  | 'record:prev'
  | 'record:next'
  | 'record:last'
  | 'tab:next'
  | 'tab:prev'
  | 'quick:customer'
  | 'quick:supplier';

export function dispatchShortcutAction(action: ShortcutAction) {
  window.dispatchEvent(new CustomEvent<ShortcutAction>('app:shortcut', { detail: action }));
}

export function useShortcutAction(handler: (action: ShortcutAction) => void) {
  useEffect(() => {
    const listener = (e: Event) => {
      const custom = e as CustomEvent<ShortcutAction>;
      if (custom.detail) {
        handler(custom.detail);
      }
    };
    window.addEventListener('app:shortcut', listener);
    return () => window.removeEventListener('app:shortcut', listener);
  }, [handler]);
}
