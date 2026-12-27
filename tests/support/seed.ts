export type FolderRow = { id: string; name: string; createdAt: number }

export type WalletRow = {
  id: string
  folderId: string
  label: string
  address: string
  privateKey: string
  createdAt: number
}

/** The versioned split the PnL pages read (`src/lib/pnl/pnl-records.ts`). */
export type SeedPnlBreakdown = {
  v: 2
  realized: string
  spent: string
  basis: string
  held: number
  sold: number
}

/** One `pnl-records` row, keyed by `<contract>|<day>`. */
export type SeedPnlRecord = {
  id: string
  createdAt: number
  day: string
  slug: string
  name: string
  imageUrl: string
  chain: string
  contract: string
  wallets: string[]
  netPnl: string
  ethPriceUsd: number | null
  truncated: boolean
  unpriced: boolean
  breakdown?: SeedPnlBreakdown
}

export type Seed = {
  folders?: FolderRow[]
  wallets?: WalletRow[]
  connections?: Record<string, unknown>[]
  pnlRecords?: SeedPnlRecord[]
  snapshots?: unknown[]
}

export type SeedStore =
  | 'folders'
  | 'wallets'
  | 'connections'
  | 'pnl-records'
  | 'snapshots'

export const ALL_SEED_STORES: readonly SeedStore[] = [
  'folders',
  'wallets',
  'connections',
  'pnl-records',
  'snapshots',
]

export type SeedOptions = {
  clear?: boolean | readonly SeedStore[]
}

type Evaluator = {
  evaluate<T, A>(fn: (arg: A) => T | Promise<T>, arg: A): Promise<T>
}

export async function seedVelox(
  page: Evaluator,
  seed: Seed,
  options: SeedOptions = {},
): Promise<void> {
  // `evaluate` serializes the callback, so the clear list travels in the argument.
  const clear: readonly SeedStore[] =
    options.clear === true
      ? ALL_SEED_STORES
      : Array.isArray(options.clear)
        ? options.clear
        : []

  await page.evaluate(
    async (data) => {
      const opened = Promise.withResolvers<IDBDatabase>()
      const request = indexedDB.open('velox')
      request.onsuccess = () => opened.resolve(request.result)
      request.onerror = () => opened.reject(request.error)
      const db = await opened.promise

      try {
        if (db.objectStoreNames.length === 0) {
          throw new Error('velox has no stores; call app.open() before seeding')
        }

        const stores = Array.from(db.objectStoreNames)
        const rowsToWrite: [string, unknown[]][] = []
        if (data.seed.folders !== undefined) {
          rowsToWrite.push(['folders', data.seed.folders])
        }
        if (data.seed.wallets !== undefined) {
          rowsToWrite.push(['wallets', data.seed.wallets])
        }
        if (data.seed.connections !== undefined) {
          rowsToWrite.push(['connections', data.seed.connections])
        }
        if (data.seed.pnlRecords !== undefined) {
          rowsToWrite.push(['pnl-records', data.seed.pnlRecords])
        }
        if (data.seed.snapshots !== undefined) {
          rowsToWrite.push(['snapshots', data.seed.snapshots])
        }

        const clearTargets = data.clear.filter((name) => stores.includes(name))
        if (clearTargets.length > 0) {
          const names = Array.from(
            new Set([
              ...clearTargets,
              ...rowsToWrite.map(([name]) => name),
            ]),
          )
          const done = Promise.withResolvers<void>()
          const tx = db.transaction(names, 'readwrite')
          for (const name of clearTargets) tx.objectStore(name).clear()
          for (const [name, rows] of rowsToWrite) {
            const store = tx.objectStore(name)
            for (const row of rows) store.put(row)
          }
          tx.oncomplete = () => done.resolve()
          tx.onerror = () => done.reject(tx.error)
          tx.onabort = () => done.reject(tx.error)
          await done.promise
          return
        }

        const write = (store: string, rows: unknown[]) => {
          const done = Promise.withResolvers<void>()
          const tx = db.transaction(store, 'readwrite')
          for (const row of rows) tx.objectStore(store).put(row)
          tx.oncomplete = () => done.resolve()
          tx.onerror = () => done.reject(tx.error)
          tx.onabort = () => done.reject(tx.error)
          return done.promise
        }

        for (const [name, rows] of rowsToWrite) await write(name, rows)
      } finally {
        db.close()
      }
    },
    { seed, clear },
  )
}

/** Clean-slate seed: clears every Velox store before writing the rows. */
export async function resetAndSeedVelox(
  page: Evaluator,
  seed: Seed,
): Promise<void> {
  await seedVelox(page, seed, { clear: true })
}
