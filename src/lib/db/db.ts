import { migrations } from '@/lib/db/db-migrations'

export type StoreName =
  | 'folders'
  | 'wallets'
  | 'snapshots'
  | 'pnl-records'
  | 'connections'

const DB_NAME = 'velox'
const DB_VERSION = 7
// WebKitGTK fails the open with this message while another process still holds
// the database, as the updater's relaunch does when it spawns the new app
// before the old one exits. Retry briefly so the first launch after an update
// does not land on the storage error.
const IDB_OPEN_ATTEMPTS = 5
const IDB_OPEN_RETRY_MS = 150

let dbPromise: Promise<IDBDatabase> | undefined

export function openDb(): Promise<IDBDatabase> {
  if (dbPromise) {
    return dbPromise
  }

  const promise = openWithRetry()

  // A rejected open would otherwise be memoised forever and every later call
  // would inherit the same failure.
  void promise.catch(() => {
    dbPromise = undefined
  })
  dbPromise = promise

  return promise
}

async function openWithRetry(): Promise<IDBDatabase> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await openOnce()
    } catch (error) {
      if (attempt >= IDB_OPEN_ATTEMPTS || !isProcessLockedError(error)) {
        throw error
      }
      await new Promise((resolve) =>
        setTimeout(resolve, IDB_OPEN_RETRY_MS * 2 ** (attempt - 1))
      )
    }
  }
}

function isProcessLockedError(error: unknown): boolean {
  return (
    error instanceof Error &&
    /Unable to establish IDB database file/i.test(error.message)
  )
}

function openOnce(): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)

    request.onupgradeneeded = (event) => {
      const db = request.result
      const priorStores = new Set(Array.from(db.objectStoreNames))
      if (!db.objectStoreNames.contains('folders')) {
        db.createObjectStore('folders', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('wallets')) {
        const wallets = db.createObjectStore('wallets', { keyPath: 'id' })
        wallets.createIndex('folderId', 'folderId', { unique: false })
      }
      // A fresh profile never reads the legacy store, and nothing else deletes
      // it, so creating it there would only orphan an empty store.
      if (!db.objectStoreNames.contains('secrets') && event.oldVersion > 0) {
        db.createObjectStore('secrets', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('snapshots')) {
        db.createObjectStore('snapshots', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('pnl-records')) {
        db.createObjectStore('pnl-records', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('connections')) {
        db.createObjectStore('connections', { keyPath: 'id' })
      }

      const transaction = request.transaction
      if (transaction === null) {
        return
      }
      const context = { fromVersion: event.oldVersion, priorStores }
      // Integer-like keys enumerate in ascending order, so steps run oldest
      // first and each one sees the stores the previous ones wrote.
      for (const [target, step] of Object.entries(migrations)) {
        if (Number(target) > event.oldVersion) {
          step(transaction, context)
        }
      }
    }

    request.onerror = () => {
      reject(request.error ?? new Error('Failed to open the velox database'))
    }
    // Without this the version bump hangs forever on a profile with a second
    // tab holding the older database open.
    request.onblocked = () => {
      reject(
        new Error(
          'Another tab is holding the older velox database open. Close it and retry.'
        )
      )
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => {
        db.close()
        // The memoised handle is dead once closed; keep handing it out and
        // every later transaction throws InvalidStateError.
        dbPromise = undefined
      }
      // A close the browser forces, from cleared storage or a backing-store
      // error, fires `close` and not `versionchange`. Without this the dead
      // handle is handed out until the window reloads.
      db.onclose = () => {
        dbPromise = undefined
      }
      resolve(db)
    }
  })
}

function readRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      reject(request.error ?? new Error('IndexedDB request failed'))
    }
  })
}

function writeTransaction(
  db: IDBDatabase,
  stores: StoreName[],
  write: (transaction: IDBTransaction) => void
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(stores, 'readwrite')
    write(transaction)
    transaction.oncomplete = () => resolve()
    // A failed request bubbles to the transaction and aborts it, and only
    // `abort` carries the cause. Rejecting on `error` would report the generic
    // message and swallow a quota error.
    transaction.onabort = () => {
      reject(transaction.error ?? new Error('IndexedDB write failed'))
    }
  })
}

export async function getAll<T>(store: StoreName): Promise<T[]> {
  const db = await openDb()
  const transaction = db.transaction(store, 'readonly')
  return readRequest(transaction.objectStore(store).getAll() as IDBRequest<T[]>)
}

export async function get<T>(store: StoreName, id: string): Promise<T | undefined> {
  const db = await openDb()
  const transaction = db.transaction(store, 'readonly')
  return readRequest(transaction.objectStore(store).get(id) as IDBRequest<T | undefined>)
}

export async function put<T>(store: StoreName, value: T): Promise<void> {
  const db = await openDb()
  await writeTransaction(db, [store], (transaction) => {
    transaction.objectStore(store).put(value)
  })
}

// Several stores in one transaction, so a restore that fails part-way rolls
// back instead of leaving the profile holding some of the rows.
export async function putMany(
  entries: readonly { store: StoreName; rows: readonly unknown[] }[]
): Promise<void> {
  if (entries.length === 0) {
    return
  }

  const db = await openDb()
  const stores = [...new Set(entries.map((entry) => entry.store))]
  await writeTransaction(db, stores, (transaction) => {
    for (const entry of entries) {
      const objectStore = transaction.objectStore(entry.store)
      for (const row of entry.rows) {
        objectStore.put(row)
      }
    }
  })
}

export async function remove(store: StoreName, id: string): Promise<void> {
  const db = await openDb()
  await writeTransaction(db, [store], (transaction) => {
    transaction.objectStore(store).delete(id)
  })
}
