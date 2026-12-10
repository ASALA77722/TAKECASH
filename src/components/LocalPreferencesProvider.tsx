import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { parseUiPreferences, serializeUiPreferences, UI_PREFERENCES_KEY, type InterfaceDensity, type UiPreferences } from '../data/uiPreferences';

type UiPreferencesContextValue = {
  preferences: UiPreferences;
  setReducedMotion: (value: boolean) => void;
  setDensity: (value: InterfaceDensity) => void;
  resetPreferences: () => void;
};

const UiPreferencesContext = createContext<UiPreferencesContextValue | null>(null);

function systemPrefersReducedMotion() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

function readPreferences(): UiPreferences {
  if (typeof window === 'undefined') return parseUiPreferences(null);
  try {
    return parseUiPreferences(window.localStorage.getItem(UI_PREFERENCES_KEY), systemPrefersReducedMotion());
  } catch {
    return parseUiPreferences(null, systemPrefersReducedMotion());
  }
}

export function LocalPreferencesProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState<UiPreferences>(readPreferences);

  useEffect(() => {
    document.documentElement.dataset.motion = preferences.reducedMotion ? 'reduced' : 'full';
    document.documentElement.dataset.density = preferences.density;
    try {
      window.localStorage.setItem(UI_PREFERENCES_KEY, serializeUiPreferences(preferences));
    } catch {
      // The current view still updates when private browsing blocks local storage.
    }
  }, [preferences]);

  const setReducedMotion = useCallback((value: boolean) => {
    setPreferences((current) => ({ ...current, reducedMotion: value }));
  }, []);
  const setDensity = useCallback((value: InterfaceDensity) => {
    setPreferences((current) => ({ ...current, density: value }));
  }, []);
  const resetPreferences = useCallback(() => {
    setPreferences(parseUiPreferences(null, systemPrefersReducedMotion()));
  }, []);

  const value = useMemo(() => ({ preferences, setReducedMotion, setDensity, resetPreferences }), [preferences, setReducedMotion, setDensity, resetPreferences]);
  return <UiPreferencesContext.Provider value={value}>{children}</UiPreferencesContext.Provider>;
}

export function useUiPreferences() {
  const context = useContext(UiPreferencesContext);
  if (!context) throw new Error('useUiPreferences doit être utilisé à l’intérieur de LocalPreferencesProvider.');
  return context;
}
