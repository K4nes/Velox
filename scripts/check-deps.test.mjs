import assert from 'node:assert/strict'
import test from 'node:test'
import { classifyOutdated } from './check-deps.mjs'

test('classifyOutdated separates safe minor/patch, E2E, Tauri, and major holds', () => {
  const buckets = classifyOutdated({
    viem: { current: '2.57.13', wanted: '2.58.15', latest: '2.58.15' },
    e2e: { current: '0.23.1', wanted: '0.23.1', latest: '0.26.1' },
    '@e2e-dev/web': { current: '0.16.0', wanted: '0.16.1', latest: '0.17.2' },
    '@tauri-apps/api': { current: '2.12.4', wanted: '2.13.0', latest: '2.13.0' },
    motion: { current: '14.3.1', wanted: '14.14.0', latest: '15.0.3' },
    typescript: { current: '6.0.3', wanted: '6.0.3', latest: '7.1.2' },
  })

  assert.deepEqual(
    buckets.safe.map((e) => e.name),
    ['viem', 'motion']
  )
  assert.deepEqual(
    buckets.e2e.map((e) => e.name),
    ['e2e', '@e2e-dev/web']
  )
  assert.deepEqual(
    buckets.tauri.map((e) => e.name),
    ['@tauri-apps/api']
  )
  assert.deepEqual(
    buckets.major.map((e) => e.name),
    ['motion', 'typescript']
  )
})
