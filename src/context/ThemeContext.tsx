import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

export type ThemeId = 'mineral' | 'warm-paper' | 'botanical-sage' | 'eye-night';

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  subtitle: string;
  isDark: boolean;
  themeColor: string;
  accentHex: string;
  swatches: [string, string, string]; // [canvas, surface, accent]
}

export const THEME_STORAGE_KEY = 'farmer_trust_erp_theme';

export const THEMES: ThemeDefinition[] = [
  {
    id: 'mineral',
    name: 'المعدني الهادئ',
    subtitle: 'توازن نهاري نقي بألوان زمردية هادئة',
    isDark: false,
    themeColor: '#047857',
    accentHex: '#047857',
    swatches: ['#f6f8f7', '#ffffff', '#047857'],
  },
  {
    id: 'warm-paper',
    name: 'الورق الدافئ',
    subtitle: 'مقلّل للضوء الأزرق ومريح للقراءة الطويلة',
    isDark: false,
    themeColor: '#1c6b54',
    accentHex: '#1c6b54',
    swatches: ['#f5f1e8', '#fcf9f2', '#1c6b54'],
  },
  {
    id: 'botanical-sage',
    name: 'نسيم المريمية',
    subtitle: 'درجات خضراء ناعمة لتقليل إجهاد الشبكية',
    isDark: false,
    themeColor: '#0b6b63',
    accentHex: '#0b6b63',
    swatches: ['#ecf2ee', '#f7faf8', '#0b6b63'],
  },
  {
    id: 'eye-night',
    name: 'الوضع الليلي المريح',
    subtitle: 'داكن متوازن بدون تباين قاسٍ للإضاءة الخافتة',
    isDark: true,
    themeColor: '#0a110f',
    accentHex: '#10b981',
    swatches: ['#0d1513', '#14201d', '#10b981'],
  },
];

function isValidThemeId(val: string | null): val is ThemeId {
  return val === 'mineral' || val === 'warm-paper' || val === 'botanical-sage' || val === 'eye-night';
}

export function applyThemeToDom(themeId: ThemeId) {
  if (typeof document === 'undefined') return;
  const def = THEMES.find((t) => t.id === themeId) || THEMES[0];
  const root = document.documentElement;
  root.setAttribute('data-theme', def.id);
  root.classList.toggle('dark', def.isDark);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', def.themeColor);
  }
}

interface ThemeContextValue {
  theme: ThemeId;
  activeTheme: ThemeDefinition;
  isDark: boolean;
  setTheme: (id: ThemeId) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeId>(() => {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(THEME_STORAGE_KEY) : null;
      return isValidThemeId(saved) ? saved : 'mineral';
    } catch {
      return 'mineral';
    }
  });

  useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  const setTheme = useCallback((id: ThemeId) => {
    setThemeState(id);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, id);
    } catch {
      // Ignore storage failures
    }
    applyThemeToDom(id);
  }, []);

  const activeTheme = THEMES.find((t) => t.id === theme) || THEMES[0];

  return (
    <ThemeContext.Provider
      value={{
        theme,
        activeTheme,
        isDark: activeTheme.isDark,
        setTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
