import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const TAURI_PREFIX = '@tauri-apps/'
const E2E_PACKAGES = new Set(['e2e', '@e2e-dev/web'])

function majorOf(version) {
  if (typeof version !== 'string') return null
  const match = /^(\d+)\./.exec(version.trim())
  return match ? Number(match[1]) : null
}

export function classifyOutdated(outdated) {
  const buckets = {
    safe: [],
    e2e: [],
    tauri: [],
    major: [],
  }

  for (const [name, info] of Object.entries(outdated ?? {})) {
    const current = info?.current ?? 'missing'
    const wanted = info?.wanted ?? current
    const latest = info?.latest ?? wanted
    const entry = { name, current, wanted, latest }

    if (name.startsWith(TAURI_PREFIX)) {
      buckets.tauri.push(entry)
      continue
    }
    if (E2E_PACKAGES.has(name) || name.startsWith('@e2e-dev/')) {
      buckets.e2e.push(entry)
      continue
    }

    const currentMajor = majorOf(current)
    const wantedMajor = majorOf(wanted)
    const latestMajor = majorOf(latest)

    if (wanted !== current && currentMajor === wantedMajor) {
      buckets.safe.push(entry)
    }
    if (latest !== wanted && latestMajor !== currentMajor) {
      buckets.major.push(entry)
    }
  }

  return buckets
}

function readOutdatedJson() {
  try {
    const stdout = execFileSync('npm', ['outdated', '--json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return stdout.trim() ? JSON.parse(stdout) : {}
  } catch (error) {
    // `npm outdated` exits 1 whenever at least one package is outdated.
    const stdout = typeof error?.stdout === 'string' ? error.stdout.trim() : ''
    if (stdout.startsWith('{')) {
      return JSON.parse(stdout)
    }
    throw error
  }
}

function printBucket(title, entries, formatter) {
  if (entries.length === 0) return
  console.log(`\n${title} (${entries.length}):`)
  for (const entry of entries) {
    console.log(`  - ${formatter(entry)}`)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const outdated = readOutdatedJson()
  const buckets = classifyOutdated(outdated)
  const total =
    buckets.safe.length +
    buckets.e2e.length +
    buckets.tauri.length +
    buckets.major.length

  if (total === 0) {
    console.log('All dependencies are up to date.')
    process.exit(0)
  }

  printBucket(
    'Safe minor/patch (batch in one chore(deps) PR; run npm run verify)',
    buckets.safe,
    (e) => `${e.name}: ${e.current} -> ${e.wanted}`
  )
  printBucket(
    'E2E harness 0.x (upgrade together; run npm run verify)',
    buckets.e2e,
    (e) => `${e.name}: ${e.current} -> ${e.latest}`
  )
  printBucket(
    'Tauri-coupled (sync with src-tauri/Cargo.toml; run cargo test + npm run verify)',
    buckets.tauri,
    (e) => `${e.name}: ${e.current} -> ${e.latest}`
  )
  printBucket(
    'Major / held (one PR per major with targeted checks)',
    buckets.major,
    (e) => `${e.name}: ${e.current} -> ${e.latest}`
  )
}
