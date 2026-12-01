const VESPER_PREF_PREFIXES = ['vesper.', 'quasar.', '55gms.'];

export function isVesperPrefKey(key: string): boolean {
  return VESPER_PREF_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export interface GameSaveSummary {
  localKeysCount: number;
  indexedDbCount: number;
}

export interface ExportedSaveBundle {
  version: 1;
  exportedAt: string;
  localStorage: Record<string, string>;
}

export async function getGameSaveSummary(): Promise<GameSaveSummary> {
  let localKeysCount = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && !isVesperPrefKey(key)) {
        localKeysCount++;
      }
    }
  } catch {
    // Ignore storage access errors
  }

  let indexedDbCount = 0;
  try {
    if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
      const dbs = await indexedDB.databases();
      indexedDbCount = dbs.filter((d) => Boolean(d?.name)).length;
    }
  } catch {
    // Safari / private browsing may omit indexedDB.databases()
  }

  return { localKeysCount, indexedDbCount };
}

export async function requestPersistentGameStorage(): Promise<boolean> {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore
  }
  return false;
}

export function exportGameSavesBundle(): ExportedSaveBundle {
  const entries: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || isVesperPrefKey(key)) continue;
    const val = localStorage.getItem(key);
    if (typeof val === 'string') {
      entries[key] = val;
    }
  }
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    localStorage: entries,
  };
}

export function importGameSavesBundle(rawJson: string): number {
  const parsed = JSON.parse(rawJson) as unknown;
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    (parsed as ExportedSaveBundle).version !== 1 ||
    !parsed ||
    typeof (parsed as ExportedSaveBundle).localStorage !== 'object' ||
    (parsed as ExportedSaveBundle).localStorage === null
  ) {
    throw new Error('Invalid Vesper save backup file.');
  }

  const entries = (parsed as ExportedSaveBundle).localStorage;
  let restored = 0;
  for (const [key, value] of Object.entries(entries)) {
    if (typeof key !== 'string' || typeof value !== 'string') continue;
    if (!key || isVesperPrefKey(key)) continue;
    localStorage.setItem(key, value);
    restored++;
  }
  return restored;
}
