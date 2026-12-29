import { spawn } from 'node:child_process'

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

const started = performance.now()
const results = await Promise.all(
  STEPS.map(async (step) => {
    const result = await run(NPM, ['run', step], { detached: true })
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

console.log(`verify: ${STEPS.length} steps, ${seconds(performance.now() - started)}s`)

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
  if (text.length > 0 && (result.code !== 0 || name !== 'test:e2e')) {
    console.log(text)
  } else if (text.length > 0) {
    console.log(text.split('\n').slice(-8).join('\n'))
  }
}

function seconds(ms) {
  return (ms / 1000).toFixed(1)
}
