import { readFileSync } from 'node:fs'
import { releaseNotes } from './latest-json.mjs'

// Both release runners read the draft body and the updater notes from the
// CHANGELOG section named after the package version, and a pushed tag is never
// moved. A bump without that section failed four minutes into a tag job before
// this check existed; now it fails in the gate.
const [manifestPath = 'package.json', changelogPath = 'CHANGELOG.md'] =
  process.argv.slice(2)

const version = readVersion()

let notes
try {
  notes = releaseNotes(readFileSync(changelogPath, 'utf8'), version)
} catch (failure) {
  console.error(failure.message)
  console.error(
    `Move the ${changelogPath} entries under \`## [Unreleased]\` into ` +
      `\`## [${version}] - YYYY-MM-DD\` before the tag.`
  )
  process.exit(1)
}

if (notes === '') {
  console.error(`${changelogPath} has a ${version} section with no entries`)
  process.exit(1)
}

const lines = notes.split('\n').filter((line) => line !== '').length
console.log(`${changelogPath} names ${version} with ${lines} note line(s)`)

function readVersion() {
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    if (typeof manifest.version === 'string' && manifest.version !== '') {
      return manifest.version
    }
    console.error(`${manifestPath} has no version`)
  } catch (failure) {
    console.error(`${manifestPath} is not readable JSON: ${failure.message}`)
  }
  process.exit(1)
}
