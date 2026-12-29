import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'

// Local iteration only: `npm run verify:changed` narrows the browser suite to
// the tests a diff can reach. The full `npm run verify` remains the gate. A
// change outside the rules below runs every test, so a miss costs time, never
// coverage.
const RUNTIME_FILES = new Set([
  'e2e.config.ts',
  'vite.config.ts',
  'index.html',
  'package.json',
  'package-lock.json',
])

const GLOBAL_PREFIXES = [
  'server/',
  'tests/support/',
  'src/components/',
  'src/config/',
  'src/hooks/',
  'src/lib/db/',
  'src/lib/navigation/',
  'src/lib/utils',
]

const GLOBAL_FILES = new Set([
  'src/App.tsx',
  'src/main.tsx',
  'src/router.tsx',
  'src/index.css',
])

// Page entry files and their directory map to the test folder that drives
// them. `mint/eligibility` is its own route with its own suite.
const PAGE_GROUPS = {
  'bulk-sell': ['bulk-sell'],
  'instant-sell': ['instant-sell'],
  eligibility: ['eligibility'],
  mint: ['mint'],
  pnl: ['pnl'],
  portfolio: ['portfolio'],
  settings: ['settings'],
  swap: ['swap'],
  transfer: ['transfer'],
  'wallet-profiles': ['wallet-profiles'],
  'not-found': ['shell'],
}

const IGNORED_PREFIXES = ['docs/', '.e2e/', 'dist/', 'src-tauri/']

export function affectedTests({ root, changedFiles }) {
  const tests = findTests(root)
  const all = tests.map((test) => test.file).sort()
  const changed = changedFiles.map(toPosix)
  const relevant = changed.filter(isRelevant)

  if (relevant.length === 0) {
    return { files: [], skipped: true }
  }

  if (relevant.some(isGlobal)) {
    return { files: all, skipped: false }
  }

  const closures = new Map()
  for (const test of tests) {
    closures.set(test.file, importClosure(root, test.absolute))
  }

  const selected = new Set()
  const unmatched = []
  for (const file of relevant) {
    const before = selected.size
    for (const test of tests) {
      if (matches(root, test, file, closures.get(test.file))) {
        selected.add(test.file)
      }
    }
    if (selected.size === before) unmatched.push(file)
  }

  // A changed source file no test reaches statically can still be loaded by
  // the app bundle through a route, so the selector gives up and runs all.
  if (unmatched.length > 0) {
    return { files: all, skipped: false, unmatched }
  }

  return { files: [...selected].sort(), skipped: false }
}

export function importClosure(root, entry) {
  const seen = new Set()
  const queue = [resolve(entry)]
  while (queue.length > 0) {
    const absolute = queue.pop()
    const rel = toPosix(relative(root, absolute))
    if (seen.has(rel)) continue
    if (!existsSync(absolute) || !statSync(absolute).isFile()) continue
    seen.add(rel)
    let source
    try {
      source = readFileSync(absolute, 'utf8')
    } catch {
      continue
    }
    for (const specifier of importSpecifiers(source)) {
      const target = resolveSpecifier(root, absolute, specifier)
      if (target !== null && !seen.has(toPosix(relative(root, target)))) {
        queue.push(target)
      }
    }
  }
  return seen
}

export function importSpecifiers(source) {
  const found = []
  const statement =
    /\b(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g
  for (const match of source.matchAll(statement)) {
    found.push(match[1])
  }
  for (const match of source.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    found.push(match[1])
  }
  return found
}

function matches(root, test, file, closure) {
  if (closure.has(file)) return true
  const page = pageGroupOf(file)
  if (page !== null && page === test.group) return true
  if (file.startsWith(`tests/${test.group}/`)) return true
  return false
}

function pageGroupOf(file) {
  if (file === 'src/pages/mint/eligibility.tsx') return 'eligibility'
  const match = file.match(/^src\/pages\/([^/]+)(?:\.tsx|\/)/)
  if (match === null) return null
  const groups = PAGE_GROUPS[match[1]]
  return groups === undefined ? null : groups[0]
}

function isRelevant(file) {
  if (IGNORED_PREFIXES.some((prefix) => file.startsWith(prefix))) return false
  if (RUNTIME_FILES.has(file)) return true
  return (
    file.startsWith('src/') ||
    file.startsWith('tests/') ||
    file.startsWith('server/')
  )
}

function isGlobal(file) {
  if (RUNTIME_FILES.has(file) || GLOBAL_FILES.has(file)) return true
  if (/^tsconfig[^/]*\.json$/.test(file)) return true
  if (GLOBAL_PREFIXES.some((prefix) => file.startsWith(prefix))) return true
  return false
}

function findTests(root) {
  const tests = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(path)
        continue
      }
      if (!entry.name.endsWith('.e2e.ts')) continue
      const file = toPosix(relative(root, path))
      tests.push({ file, absolute: path, group: file.split('/')[1] })
    }
  }
  const testsDir = join(root, 'tests')
  if (existsSync(testsDir)) walk(testsDir)
  return tests
}

function resolveSpecifier(root, fromFile, specifier) {
  let base
  if (specifier.startsWith('@/')) {
    base = join(root, 'src', specifier.slice(2))
  } else if (specifier.startsWith('.')) {
    base = resolve(dirname(fromFile), specifier)
  } else {
    return null
  }
  const candidates = [
    base,
    base + '.ts',
    base + '.tsx',
    base + '.mts',
    join(base, 'index.ts'),
    join(base, 'index.tsx'),
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return candidate
    }
  }
  return null
}

function toPosix(path) {
  return path.split(sep).join('/')
}
