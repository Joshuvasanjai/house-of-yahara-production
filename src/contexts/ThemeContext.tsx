import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useCallback,
  type ReactNode,
} from 'react';
import { useSiteSettings } from '@/contexts/SiteSettingsContext';

export type ThemeMode = 'light' | 'dark' | 'system';

type ThemeContextValue = {
  mode: ThemeMode;
  resolvedTheme: 'light' | 'dark';
  darkModeEnabled: boolean;
  setMode: (mode: ThemeMode) => void;
};

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);
const STORAGE_KEY = 'yahara-theme';

function getSystemTheme(): 'light' | 'dark' {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { settings, initialized } = useSiteSettings();
  const [mode, setModeState] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === 'light' || saved === 'dark' || saved === 'system'
      ? saved
      : 'system';
  });
  const [systemTheme, setSystemTheme] = useState(getSystemTheme);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => setSystemTheme(media.matches ? 'dark' : 'light');
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  const defaultMode = settings.themeManagement.defaultTheme;
  const activeMode = mode === 'system' ? defaultMode : mode;
  const resolvedTheme =
    activeMode === 'system' ? systemTheme : activeMode;
  const themeMode = resolvedTheme === 'dark' && !settings.themeManagement.darkModeEnabled
    ? 'light'
    : resolvedTheme;

  useEffect(() => {
    if (mode === 'dark' && !settings.themeManagement.darkModeEnabled) {
      setModeState('light');
      localStorage.setItem(STORAGE_KEY, 'light');
    }
  }, [mode, settings.themeManagement.darkModeEnabled]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = themeMode;
    root.style.colorScheme = themeMode;
  }, [themeMode]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const palette = settings.themeManagement[themeMode];
    root.style.setProperty('--color-background', palette.background);
    root.style.setProperty('--color-background-dark', palette.secondaryBackground);
    root.style.setProperty('--color-primary', palette.text);
    root.style.setProperty('--color-primary-background', palette.footerBackground);
    root.style.setProperty('--color-secondary', palette.secondaryBackground);
    root.style.setProperty('--color-heading', palette.heading);
    root.style.setProperty('--color-button', palette.buttonBackground);
    root.style.setProperty('--color-button-text', palette.buttonText);
    root.style.setProperty('--color-navigation', palette.navigationBackground);
    root.style.setProperty('--color-footer', palette.footerBackground);
    root.style.setProperty('--color-footer-text', palette.text);
    root.style.setProperty('--color-card', palette.cardBackground);
    root.style.setProperty(
      '--color-foreground',
      themeMode === 'light' ? settings.theme.foreground : palette.heading
    );
    root.style.setProperty('--color-accent', palette.accent);
    root.style.setProperty('--color-muted', themeMode === 'dark' ? '#B8B1A5' : settings.theme.muted);
    root.style.setProperty('--color-border', palette.border);
  }, [themeMode, settings.themeManagement, settings.theme.muted, settings.theme.foreground]);

  useLayoutEffect(() => {
    document.documentElement.dataset.themeReady = initialized ? 'true' : 'false';
  }, [initialized]);

  const setMode = useCallback((nextMode: ThemeMode) => {
    if (nextMode === 'dark' && !settings.themeManagement.darkModeEnabled) return;
    setModeState(nextMode);
    localStorage.setItem(STORAGE_KEY, nextMode);
  }, [settings.themeManagement.darkModeEnabled]);

  const value = useMemo(
    () => ({
      mode,
      resolvedTheme: themeMode,
      darkModeEnabled: settings.themeManagement.darkModeEnabled,
      setMode,
    }),
    [mode, themeMode, settings.themeManagement.darkModeEnabled, setMode]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used within ThemeProvider');
  return context;
}
