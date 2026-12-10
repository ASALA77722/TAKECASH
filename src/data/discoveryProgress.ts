import { DISCOVERY_STORAGE_KEY } from './discoveryTracks';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function resolveStorage(storage?: StorageLike): StorageLike | null {
  if (storage) return storage;
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function isDiscoveryComplete(storage?: StorageLike): boolean {
  try {
    return resolveStorage(storage)?.getItem(DISCOVERY_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function markDiscoveryComplete(storage?: StorageLike): void {
  try {
    resolveStorage(storage)?.setItem(DISCOVERY_STORAGE_KEY, 'true');
  } catch {
    // Keep the guide usable when browser storage is unavailable.
  }
}

export function clearDiscoveryComplete(storage?: StorageLike): void {
  try {
    resolveStorage(storage)?.removeItem(DISCOVERY_STORAGE_KEY);
  } catch {
    // Restarting still works on the current page when browser storage is unavailable.
  }
}
