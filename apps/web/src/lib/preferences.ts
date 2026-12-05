import { useSyncExternalStore } from 'react';

// The sheet-wide "Show all explanations" switch, kept in this browser only.
// `revision` counts changes in this page, so a card's own choice ends whenever the switch is used.
type Explanations = { showAll: boolean; revision: number };
const key = 'folio-explanations';
const listeners = new Set<() => void>();
let snapshot: Explanations | undefined;

function read() {
  if (!snapshot) {
    let saved = false;
    try { saved = localStorage.getItem(key) === 'all'; } catch { /* Off when storage is unavailable. */ }
    snapshot = { showAll: saved, revision: 0 };
  }
  return snapshot;
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => { listeners.delete(onChange); };
}

const off: Explanations = { showAll: false, revision: 0 };
export function useShowAllExplanations() {
  return useSyncExternalStore(subscribe, read, () => off);
}

export function setShowAllExplanations(value: boolean) {
  snapshot = { showAll: value, revision: read().revision + 1 };
  try {
    if (value) localStorage.setItem(key, 'all'); else localStorage.removeItem(key);
  } catch { /* Keep the choice for this page when storage is unavailable. */ }
  listeners.forEach(listener => listener());
}
