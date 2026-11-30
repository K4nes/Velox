import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const ROOT = join(import.meta.dirname, '..')
const { version: PACKAGE_VERSION } = JSON.parse(
  readFileSync(join(ROOT, 'package.json'), 'utf8'),
)

function writePair({ version, changelog }) {
  const directory = mkdtempSync(join(tmpdir(), 'velox-changelog-'))
  const manifestPath = join(directory, 'package.json')
  const changelogPath = join(directory, 'CHANGELOG.md')
  writeFileSync(manifestPath, JSON.stringify({ name: 'probe', version }))
  writeFileSync(changelogPath, changelog)
  return [manifestPath, changelogPath]
}

function run(paths) {
  return execFileSync('node', ['scripts/check-changelog-section.mjs', ...paths], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: 'pipe',
  })
}

test('the repo as it stands passes the command', () => {
  const expected = `names ${PACKAGE_VERSION.replace(/\./g, '\\.')} with`
  assert.match(run([]), new RegExp(expected))
})

test('a version with no section is refused', () => {
  const paths = writePair({
    version: '0.4.0',
    changelog: '# Changelog\n\n## [Unreleased]\n\n## [0.3.0] - 2026-11-14\n\n### Fixed\n\n- Old.\n',
  })

  assert.throws(() => run(paths), /no CHANGELOG section for 0\.4\.0/)
})

test('a section with no entries is refused', () => {
  const paths = writePair({
    version: '0.4.0',
    changelog: '# Changelog\n\n## [0.4.0] - 2026-11-30\n\n## [0.3.0] - 2026-11-14\n',
  })

  assert.throws(() => run(paths), /has a 0\.4\.0 section with no entries/)
})

test('a manifest with no version is refused by name', () => {
  const paths = writePair({ version: undefined, changelog: '# Changelog\n' })

  assert.throws(() => run(paths), /has no version/)
})
