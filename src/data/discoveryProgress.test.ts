import { describe, expect, it } from 'vitest';
import { DISCOVERY_STORAGE_KEY } from './discoveryTracks';
import { clearDiscoveryComplete, isDiscoveryComplete, markDiscoveryComplete } from './discoveryProgress';

function createStorage(initial?: [string, string][]) {
  const values = new Map(initial);
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

describe('persistance locale de la découverte', () => {
  it('marque la découverte terminée puis efface la clé quand le visiteur la rejoue', () => {
    const storage = createStorage();

    expect(isDiscoveryComplete(storage)).toBe(false);
    markDiscoveryComplete(storage);
    expect(storage.values.get(DISCOVERY_STORAGE_KEY)).toBe('true');
    expect(isDiscoveryComplete(storage)).toBe(true);
    clearDiscoveryComplete(storage);
    expect(storage.values.has(DISCOVERY_STORAGE_KEY)).toBe(false);
    expect(isDiscoveryComplete(storage)).toBe(false);
  });

  it('ignore les valeurs inconnues et reste utilisable si le stockage lève une erreur', () => {
    const storage = createStorage([[DISCOVERY_STORAGE_KEY, 'unexpected']]);
    const unavailableStorage = {
      getItem: () => { throw new Error('storage unavailable'); },
      setItem: () => { throw new Error('storage unavailable'); },
      removeItem: () => { throw new Error('storage unavailable'); },
    };

    expect(isDiscoveryComplete(storage)).toBe(false);
    expect(isDiscoveryComplete(unavailableStorage)).toBe(false);
    expect(() => markDiscoveryComplete(unavailableStorage)).not.toThrow();
    expect(() => clearDiscoveryComplete(unavailableStorage)).not.toThrow();
  });
});
