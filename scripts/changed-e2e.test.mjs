// No runtime `@/` imports: node --test loads this file without a bundler.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { affectedTests, importSpecifiers } from './changed-e2e.mjs'

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'velox-changed-'))
  for (const [path, content] of Object.entries(files)) {
    const absolute = join(root, path)
    mkdirSync(join(absolute, '..'), { recursive: true })
    writeFileSync(absolute, content)
  }
  return root
}

const BASE = {
  'tests/bulk-sell/bulk-sell.e2e.ts':
    "import { x } from '@/lib/bulk'\ntest('a', async () => {})\n",
  'tests/mint/scatter.e2e.ts':
    "import { x } from '@/lib/mint/tasks'\ntest('b', async () => {})\n",
  'tests/portfolio/portfolio.e2e.ts':
    "import { x } from '@/lib/portfolio'\ntest('c', async () => {})\n",
  'src/lib/bulk.ts': 'export const x = 1\n',
  'src/lib/mint/tasks.ts': "import { y } from '../shared'\nexport const x = y\n",
  'src/lib/shared.ts': 'export const y = 2\n',
  'src/lib/portfolio.ts': 'export const x = 3\n',
  'src/pages/mint/tasks.tsx': 'export function Tasks() { return null }\n',
  'src/pages/portfolio.tsx': 'export function Portfolio() { return null }\n',
  'src/components/layout/app-header.tsx': 'export function Header() { return null }\n',
  'docs/ci-speed-plan.md': '# plan\n',
}

test('importSpecifiers reads static and dynamic imports', () => {
  const source =
    "import { a } from './a'\nexport { b } from '../b'\nconst c = import('@/c')\n"
  assert.deepEqual(importSpecifiers(source), ['./a', '../b', '@/c'])
})

test('a changed library runs only the tests that import it transitively', () => {
  const root = fixture(BASE)
  const result = affectedTests({ root, changedFiles: ['src/lib/shared.ts'] })
  assert.deepEqual(result.files, ['tests/mint/scatter.e2e.ts'])
  rmSync(root, { recursive: true, force: true })
})

test('a changed page runs the matching test folder', () => {
  const root = fixture(BASE)
  const result = affectedTests({ root, changedFiles: ['src/pages/mint/tasks.tsx'] })
  assert.deepEqual(result.files, ['tests/mint/scatter.e2e.ts'])
  rmSync(root, { recursive: true, force: true })
})

test('a shared component or test support change runs every test', () => {
  const root = fixture(BASE)
  for (const file of [
    'src/components/layout/app-header.tsx',
    'package.json',
  ]) {
    const result = affectedTests({ root, changedFiles: [file] })
    assert.equal(result.files.length, 3, file)
  }
  rmSync(root, { recursive: true, force: true })
})

test('a change outside the app skips the browser suite', () => {
  const root = fixture(BASE)
  const result = affectedTests({ root, changedFiles: ['docs/ci-speed-plan.md'] })
  assert.equal(result.skipped, true)
  assert.deepEqual(result.files, [])
  rmSync(root, { recursive: true, force: true })
})

test('a source file no test reaches falls back to every test', () => {
  const root = fixture(BASE)
  const result = affectedTests({ root, changedFiles: ['src/lib/unreferenced.ts'] })
  assert.deepEqual(result.unmatched, ['src/lib/unreferenced.ts'])
  assert.equal(result.files.length, 3)
  rmSync(root, { recursive: true, force: true })
})
