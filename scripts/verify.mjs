import { execFileSync, spawn } from 'node:child_process'
import { affectedTests } from './changed-e2e.mjs'

// The cheap guard scripts run first and alone: they read files, and a red one
// means the tree is not the one under review. Everything after them is
// independent, so it runs at the same time and the gate waits for the slowest.
const CHECKS = [
  'check-upstream-drift.mjs',
  'check-command-table.mjs',
  'check-version-literal.mjs',
  'check-collection-label.mjs',
  'check-lockfile.mjs',
  'check-changelog-section.mjs',
  'check-workflow-secrets.mjs',
  'check-workflow-width.mjs',
]

const STEPS = [
  'build',
  'typecheck:test',
  'lint',
  'test:release',
  'test:e2e',
]

const isWindows = process.platform === 'win32'
const NPM = isWindows ? 'npm.cmd' : 'npm'
const children = new Set()
const changedMode = process.argv.includes('--changed')

for (const check of CHECKS) {
  const result = await run(process.execPath, ['scripts/' + check], {
    detached: false,
  })
  if (result.code !== 0) {
    report(check, result)
    process.exit(1)
  }
}

// Detached steps do not see the terminal's Ctrl+C, so the parent forwards it.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    stopOthers()
    process.exit(signal === 'SIGINT' ? 130 : 143)
  })
}

let selected = null
if (changedMode) {
  selected = pickChangedTests()
}

const started = performance.now()
const tasks = STEPS.filter((step) => step !== 'test:e2e' || selected === null || selected.length > 0)
const results = await Promise.all(
  tasks.map(async (step) => {
    const args =
      step === 'test:e2e' && selected !== null
        ? ['run', step, '--', ...selected]
        : ['run', step]
    const result = await run(NPM, args, { detached: true })
    if (result.code !== 0) stopOthers()
    return { step, ...result }
  })
)

let failed = false
for (const result of results) {
  report(result.step, result)
  if (result.code !== 0) failed = true
}

if (failed) {
  process.exit(1)
}

if (selected !== null) {
  console.log(
    selected.length === 0
      ? 'verify: test:e2e skipped, no test is affected'
      : `verify: test:e2e ran ${selected.length} file(s): ${selected.join(', ')}`
  )
}
console.log(`verify: ${tasks.length} steps, ${seconds(performance.now() - started)}s`)

// A red step ends the run early: waiting minutes for the browser suite after
// the typecheck already failed is the cost this gate exists to avoid. The
// whole process group goes down, because `npm run` and `e2e` each fork.
function stopOthers() {
  if (isWindows) {
    for (const child of children) {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
      })
    }
    return
  }
  for (const child of children) {
    if (child.exitCode === null && !child.killed) {
      try {
        process.kill(-child.pid, 'SIGTERM')
      } catch {
        // The group already exited.
      }
    }
  }
}


// Uncommitted, staged and untracked files count, so a change is judged
// before it is committed. VELOX_CHANGED_BASE overrides the compare point.
function pickChangedTests() {
  const base = process.env.VELOX_CHANGED_BASE ?? 'origin/main'
  const mergeBase = git(['merge-base', 'HEAD', base]).trim()
  const tracked = git(['diff', '--name-only', mergeBase]).trim()
  const untracked = git(['ls-files', '--others', '--exclude-standard']).trim()
  const changedFiles = [tracked, untracked].filter(Boolean).join('\n').split('\n').filter(Boolean)
  const result = affectedTests({ root: process.cwd(), changedFiles })
  if (result.skipped) return []
  return result.files
}

function git(args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (error) {
    console.error(`verify --changed: git ${args.join(' ')} failed: ${error.message}`)
    process.exit(1)
  }
}

function run(command, args, options) {
  return new Promise((resolve) => {
    const at = performance.now()
    const child = spawn(command, args, {
      detached: options.detached,
      shell: isWindows && command === NPM,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    children.add(child)
    let output = ''
    child.stdout.on('data', (chunk) => (output += chunk))
    child.stderr.on('data', (chunk) => (output += chunk))
    child.on('error', (error) => {
      children.delete(child)
      resolve({ code: 1, output: `${output}${error.message}\n`, ms: performance.now() - at })
    })
    child.on('close', (code, signal) => {
      children.delete(child)
      resolve({
        code: code ?? (signal ? 1 : 0),
        output,
        ms: performance.now() - at,
      })
    })
  })
}

function report(name, result) {
  const state = result.code === 0 ? 'ok' : `failed (${result.code})`
  console.log(`\n=== ${name} ${state} in ${seconds(result.ms)}s ===`)
  const text = result.output.trimEnd()
  if (text.length > 0) console.log(text)
}

function seconds(ms) {
  return (ms / 1000).toFixed(1)
}
