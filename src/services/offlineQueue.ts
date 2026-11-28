import type { AttendanceRecord, BusRoute, QueuedScanPayload, Student } from '../types/transit';

const DB_NAME = 'saferide_offline_db';
const DB_VERSION = 1;
const QUEUE_STORE = 'pending_scans';
const CACHE_STORE = 'entity_cache';
const FALLBACK_QUEUE_KEY = 'saferide_fallback_queue_v1';
const FALLBACK_CACHE_KEY = 'saferide_fallback_cache_v1';

interface CachedSnapshot {
  id: 'snapshot';
  students: Student[];
  buses: BusRoute[];
  attendance: AttendanceRecord[];
  updatedAtIso: string;
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(QUEUE_STORE)) {
        db.createObjectStore(QUEUE_STORE, { keyPath: 'queueId' });
      }
      if (!db.objectStoreNames.contains(CACHE_STORE)) {
        db.createObjectStore(CACHE_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function saveOfflineSnapshot(
  students: Student[],
  buses: BusRoute[],
  attendance: AttendanceRecord[]
): Promise<void> {
  const payload: CachedSnapshot = {
    id: 'snapshot',
    students: students.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest),
    buses: buses.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest),
    attendance: attendance.map(({ createdAt: _c, ...rest }) => rest),
    updatedAtIso: new Date().toISOString(),
  };

  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, 'readwrite');
      tx.objectStore(CACHE_STORE).put(payload);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    try {
      localStorage.setItem(FALLBACK_CACHE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }
}

export async function loadOfflineSnapshot(): Promise<CachedSnapshot | null> {
  try {
    const db = await openOfflineDb();
    const result = await new Promise<CachedSnapshot | undefined>((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, 'readonly');
      const req = tx.objectStore(CACHE_STORE).get('snapshot');
      req.onsuccess = () => resolve(req.result as CachedSnapshot | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (result) return result;
  } catch {
    // Fallback to localStorage below
  }

  try {
    const raw = localStorage.getItem(FALLBACK_CACHE_KEY);
    return raw ? (JSON.parse(raw) as CachedSnapshot) : null;
  } catch {
    return null;
  }
}

export async function enqueueOfflineScan(item: QueuedScanPayload): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(QUEUE_STORE, 'readwrite');
      tx.objectStore(QUEUE_STORE).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    const existing = await listOfflineScans();
    const deduped = existing.filter((q) => q.queueId !== item.queueId);
    deduped.push(item);
    localStorage.setItem(FALLBACK_QUEUE_KEY, JSON.stringify(deduped));
  }
}

export async function listOfflineScans(): Promise<QueuedScanPayload[]> {
  try {
    const db = await openOfflineDb();
    const rows = await new Promise<QueuedScanPayload[]>((resolve, reject) => {
      const tx = db.transaction(QUEUE_STORE, 'readonly');
      const req = tx.objectStore(QUEUE_STORE).getAll();
      req.onsuccess = () => resolve((req.result as QueuedScanPayload[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows.sort((a, b) => a.queuedAtIso.localeCompare(b.queuedAtIso));
  } catch {
    try {
      const raw = localStorage.getItem(FALLBACK_QUEUE_KEY);
      return raw ? (JSON.parse(raw) as QueuedScanPayload[]) : [];
    } catch {
      return [];
    }
  }
}

export async function removeOfflineScan(queueId: string): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(QUEUE_STORE, 'readwrite');
      tx.objectStore(QUEUE_STORE).delete(queueId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    const existing = await listOfflineScans();
    const filtered = existing.filter((q) => q.queueId !== queueId);
    localStorage.setItem(FALLBACK_QUEUE_KEY, JSON.stringify(filtered));
  }
}
