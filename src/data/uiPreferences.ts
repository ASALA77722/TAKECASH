export type InterfaceDensity = 'comfortable' | 'compact';

export type UiPreferences = {
  reducedMotion: boolean;
  density: InterfaceDensity;
};

export const UI_PREFERENCES_KEY = 'takecash-ui-preferences-v1';

export function parseUiPreferences(value: string | null, systemPrefersReducedMotion = false): UiPreferences {
  const fallback: UiPreferences = { reducedMotion: systemPrefersReducedMotion, density: 'comfortable' };
  if (!value) return fallback;

  try {
    const parsed = JSON.parse(value) as Partial<UiPreferences>;
    return {
      reducedMotion: typeof parsed.reducedMotion === 'boolean' ? parsed.reducedMotion : fallback.reducedMotion,
      density: parsed.density === 'compact' || parsed.density === 'comfortable' ? parsed.density : fallback.density,
    };
  } catch {
    return fallback;
  }
}

export function serializeUiPreferences(preferences: UiPreferences) {
  return JSON.stringify({
    reducedMotion: Boolean(preferences.reducedMotion),
    density: preferences.density === 'compact' ? 'compact' : 'comfortable',
  } satisfies UiPreferences);
}
