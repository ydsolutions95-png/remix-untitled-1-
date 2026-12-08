import { useEffect } from 'react';
import { AppTab } from '../types/accounting';
import { dispatchShortcutAction } from '../utils/shortcuts';

interface UseErpKeyboardShortcutsOptions {
  shortcutsOpen: boolean;
  setShortcutsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  navigateToTab: (tab: AppTab) => void;
}

export function useErpKeyboardShortcuts({
  shortcutsOpen,
  setShortcutsOpen,
  navigateToTab,
}: UseErpKeyboardShortcutsOptions): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if (e.key === 'F1' || (e.ctrlKey && e.key === '/')) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }
      if (e.key === 'Escape') {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
        }
        dispatchShortcutAction('action:escape');
        return;
      }

      if ((e.ctrlKey && !e.altKey && !e.metaKey && e.key === 'Insert') || (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === '=' || e.key === '+'))) {
        e.preventDefault();
        dispatchShortcutAction('grid:add-row');
        return;
      }

      if ((e.ctrlKey && !e.altKey && !e.metaKey && e.key === 'Delete') || (e.altKey && !e.ctrlKey && !e.metaKey && e.key === '-')) {
        e.preventDefault();
        dispatchShortcutAction('grid:delete-row');
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === 'Backspace') {
          e.preventDefault();
          dispatchShortcutAction('nav:back');
          return;
        }
        const key = e.key.toLowerCase();
        const navMap: Record<string, AppTab> = {
          '1': 'invoices',
          '2': 'parties',
          '3': 'items',
          '4': 'units',
          '5': 'currencies',
          '6': 'account-groups',
          '7': 'customer-groups',
          '8': 'supplier-groups',
          '9': 'chart-of-accounts',
          '0': 'ledger',
          v: 'vouchers',
          j: 'journal-entries',
          k: 'journal-report',
          r: 'reports',
        };
        if (navMap[key]) {
          e.preventDefault();
          navigateToTab(navMap[key]);
          return;
        }
        if (key === 'n') {
          e.preventDefault();
          navigateToTab('invoices');
          setTimeout(() => dispatchShortcutAction('nav:new-invoice'), 50);
          return;
        }
        if (key === 'z') {
          e.preventDefault();
          dispatchShortcutAction('action:undo');
          return;
        }
        if (key === 'e') {
          e.preventDefault();
          dispatchShortcutAction('action:export');
          return;
        }
        if (key === 'c') {
          e.preventDefault();
          dispatchShortcutAction('quick:customer');
          return;
        }
        if (key === 'm') {
          e.preventDefault();
          dispatchShortcutAction('quick:supplier');
          return;
        }
        if (e.key === 'Home') {
          e.preventDefault();
          dispatchShortcutAction('record:first');
          return;
        }
        if (e.key === 'End') {
          e.preventDefault();
          dispatchShortcutAction('record:last');
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          dispatchShortcutAction('record:prev');
          return;
        }
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          dispatchShortcutAction('record:next');
          return;
        }
        if (e.key === 'PageDown') {
          e.preventDefault();
          dispatchShortcutAction('tab:next');
          return;
        }
        if (e.key === 'PageUp') {
          e.preventDefault();
          dispatchShortcutAction('tab:prev');
          return;
        }
      }

      if (e.key === 'F2') {
        e.preventDefault();
        dispatchShortcutAction('action:new');
      } else if (e.key === 'F3' || (e.ctrlKey && e.key.toLowerCase() === 'f')) {
        e.preventDefault();
        dispatchShortcutAction('action:search');
      } else if (e.key === 'F4') {
        e.preventDefault();
        dispatchShortcutAction('action:toggle-post');
      } else if (e.key === 'F6') {
        e.preventDefault();
        dispatchShortcutAction('action:edit');
      } else if (e.key === 'F7') {
        e.preventDefault();
        dispatchShortcutAction('action:browse');
      } else if (e.key === 'F8' || (e.ctrlKey && e.key.toLowerCase() === 'p')) {
        e.preventDefault();
        dispatchShortcutAction('action:print');
      } else if (e.key === 'F9' || (e.ctrlKey && e.key.toLowerCase() === 's')) {
        e.preventDefault();
        dispatchShortcutAction('action:save');
      } else if (e.key === 'F10') {
        e.preventDefault();
        dispatchShortcutAction('action:balance-journal');
      } else if (e.shiftKey && e.key === 'Delete' && !isInput) {
        e.preventDefault();
        dispatchShortcutAction('action:delete');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcutsOpen, setShortcutsOpen, navigateToTab]);
}

