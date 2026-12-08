import { useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let globalDeferredPrompt: BeforeInstallPromptEvent | null = null;
let globalInstalled = false;
let globalOfflineReady = false;
let globalNeedRefresh = false;
let globalListenersAttached = false;
const subscribers = new Set<() => void>();

function notifySubscribers() {
  subscribers.forEach((cb) => cb());
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function detectIOS(): boolean {
  if (typeof window === 'undefined') return false;
  const userAgent = window.navigator.userAgent.toLowerCase();
  const isAppleTouchMac =
    userAgent.includes('macintosh') && typeof document !== 'undefined' && 'ontouchend' in document;
  return /iphone|ipad|ipod/.test(userAgent) || isAppleTouchMac;
}

export function initPWAGlobalListeners() {
  if (typeof window === 'undefined' || globalListenersAttached) return;
  globalListenersAttached = true;
  globalInstalled = detectStandalone();

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    globalDeferredPrompt = e as BeforeInstallPromptEvent;
    notifySubscribers();
  });

  window.addEventListener('appinstalled', () => {
    globalInstalled = true;
    globalDeferredPrompt = null;
    notifySubscribers();
  });

  window.addEventListener('pwa:offline-ready', () => {
    globalOfflineReady = true;
    notifySubscribers();
  });

  window.addEventListener('pwa:need-refresh', () => {
    globalNeedRefresh = true;
    notifySubscribers();
  });
}

initPWAGlobalListeners();

export function usePWAInstall() {
  const [, setTick] = useState(0);
  const [isIOS] = useState(() => detectIOS());

  useEffect(() => {
    initPWAGlobalListeners();
    const bump = () => setTick((t) => t + 1);
    subscribers.add(bump);

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const onDisplayChange = () => {
      globalInstalled = detectStandalone();
      notifySubscribers();
    };
    mediaQuery.addEventListener?.('change', onDisplayChange);

    return () => {
      subscribers.delete(bump);
      mediaQuery.removeEventListener?.('change', onDisplayChange);
    };
  }, []);

  const install = async (): Promise<boolean> => {
    if (!globalDeferredPrompt) return false;
    await globalDeferredPrompt.prompt();
    const { outcome } = await globalDeferredPrompt.userChoice;
    if (outcome === 'accepted') {
      globalInstalled = true;
      globalDeferredPrompt = null;
      notifySubscribers();
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(globalDeferredPrompt),
    isInstalled: globalInstalled,
    isIOS,
    offlineReady: globalOfflineReady,
    needRefresh: globalNeedRefresh,
    install,
  };
}
