"use client";

export type GpsRole = "RIDER" | "DRIVER";

export type QueuedGpsSample = {
  id: string;
  publicId: string;
  role: GpsRole;
  clientSampleId: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  speedMps: number | null;
  recordedAt: string;
  queuedAt: string;
  attempts: number;
};

const DATABASE_NAME = "corridor-gps-outbox";
const STORE_NAME = "samples";
const MAX_ACTIVE_RIDE_SAMPLES = 5_000;
const MAX_SAMPLE_AGE_MS = 25 * 60 * 60 * 1000;

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = window.indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("INDEXEDDB_UNAVAILABLE"));
  });
}

async function readAll() {
  const database = await openDatabase();
  try {
    return await new Promise<QueuedGpsSample[]>((resolve, reject) => {
      const request = database.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).getAll();
      request.onsuccess = () => resolve(request.result as QueuedGpsSample[]);
      request.onerror = () => reject(request.error ?? new Error("INDEXEDDB_READ_FAILED"));
    });
  } finally {
    database.close();
  }
}

async function write(sample: QueuedGpsSample) {
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).put(sample);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("INDEXEDDB_WRITE_FAILED"));
      transaction.onabort = () => reject(transaction.error ?? new Error("INDEXEDDB_WRITE_ABORTED"));
    });
  } finally {
    database.close();
  }
}

async function remove(ids: string[]) {
  if (ids.length === 0) return;
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      ids.forEach((id) => store.delete(id));
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("INDEXEDDB_DELETE_FAILED"));
      transaction.onabort = () => reject(transaction.error ?? new Error("INDEXEDDB_DELETE_ABORTED"));
    });
  } finally {
    database.close();
  }
}

export async function queueGpsSample(sample: Omit<QueuedGpsSample, "id" | "queuedAt" | "attempts">) {
  const queued: QueuedGpsSample = { ...sample, id: crypto.randomUUID(), queuedAt: new Date().toISOString(), attempts: 0 };
  await write(queued);
  const cutoff = Date.now() - MAX_SAMPLE_AGE_MS;
  const matching = (await readAll())
    .filter((item) => item.publicId === sample.publicId && item.role === sample.role)
    .sort((left, right) => new Date(left.recordedAt).getTime() - new Date(right.recordedAt).getTime());
  const stale = matching.filter((item) => new Date(item.recordedAt).getTime() < cutoff);
  const excess = matching.slice(0, Math.max(0, matching.length - MAX_ACTIVE_RIDE_SAMPLES));
  await remove([...new Set([...stale, ...excess].map((item) => item.id))]);
  return queued;
}

export async function pendingGpsSamples(publicId: string, role: GpsRole) {
  return (await readAll())
    .filter((sample) => sample.publicId === publicId && sample.role === role)
    .sort((left, right) => new Date(left.recordedAt).getTime() - new Date(right.recordedAt).getTime());
}

export async function markGpsSampleForRetry(sample: QueuedGpsSample) {
  await write({ ...sample, attempts: sample.attempts + 1 });
}

export async function acknowledgeGpsSample(id: string) {
  await remove([id]);
}

export async function clearRideGpsOutbox(publicId: string, role: GpsRole) {
  const records = await pendingGpsSamples(publicId, role);
  await remove(records.map((record) => record.id));
}
