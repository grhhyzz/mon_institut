/**
 * IndexedDB Storage Engine with automatic localStorage fallback.
 * Stores all business entities locally on the Android device.
 */
const DB_NAME = "AtelierBeauteProDB";
const DB_VERSION = 1;
const STORE_NAME = "app_state";
const FALLBACK_KEY = "atelier_beaute_pro_v2_fallback";

export class LocalDatabase {
  constructor() {
    this.db = null;
  }

  async init() {
    if (!("indexedDB" in window)) return false;
    return new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        req.onsuccess = (e) => {
          this.db = e.target.result;
          resolve(true);
        };
        req.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async load(defaultData) {
    if (this.db) {
      try {
        const data = await new Promise((resolve, reject) => {
          const tx = this.db.transaction(STORE_NAME, "readonly");
          const store = tx.objectStore(STORE_NAME);
          const req = store.get("root");
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        if (data && typeof data === "object") return data;
      } catch (e) {
        console.warn("IndexedDB read fallback:", e);
      }
    }

    try {
      const raw = localStorage.getItem(FALLBACK_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}

    const initial = structuredClone(defaultData);
    await this.save(initial);
    return initial;
  }

  async save(state) {
    state.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(FALLBACK_KEY, JSON.stringify(state));
    } catch {}

    if (!this.db) return;
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(STORE_NAME, "readwrite");
        const store = tx.objectStore(STORE_NAME);
        store.put(state, "root");
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }
}
