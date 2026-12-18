// L'extrait importé est gardé dans le téléphone, dans IndexedDB : un seul à la fois, remplacé à chaque import.
// Pourquoi pas localStorage ni sessionStorage : ~5 Mo de TEXTE au plus (un extrait de 30 s en mono fait 5,3 Mo
// en binaire, 7 Mo en base64), et sessionStorage est vidé à la fermeture de l'onglet. IndexedDB stocke du binaire
// (Float32Array) et dispose de centaines de Mo. Rien ne quitte le téléphone.
import type { Ltas } from "../dsp/analyzer";

/** À augmenter quand l'analyse change : le spectre mémorisé est alors recalculé. */
export const ANALYSIS_VERSION = 1;

export interface StoredClip {
  name: string;
  sampleRate: number;
  samples: Float32Array;
  /** Début du passage dans le fichier d'origine (s). */
  start: number;
  importedAt: number;
  ltas: Ltas;
  analysisVersion: number;
}

const DB = "whatthefreq";
const STORE = "extrait";
const KEY = "courant";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = run(t.objectStore(STORE));
      t.oncomplete = () => resolve(req.result as T);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

export async function loadClip(): Promise<StoredClip | null> {
  try {
    const c = await tx<StoredClip | undefined>("readonly", (s) => s.get(KEY));
    return c && c.samples instanceof Float32Array ? c : null;
  } catch {
    return null;
  }
}

export function saveClip(c: StoredClip): Promise<unknown> {
  return tx("readwrite", (s) => s.put(c, KEY));
}

export function deleteClip(): Promise<unknown> {
  return tx("readwrite", (s) => s.delete(KEY));
}
