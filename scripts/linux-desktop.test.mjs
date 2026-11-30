import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import {
  DESKTOP_ENTRY,
  DESKTOP_SPEC_VERSION,
  appStreamMetadata,
  desktopEntry,
} from './linux-desktop.mjs'

const ROOT = join(import.meta.dirname, '..')

function readJson(path) {
  return JSON.parse(readFileSync(join(ROOT, path), 'utf8'))
}

test('the entry states a spec version the release baseline accepts', () => {
  // Ubuntu 22.04 validates with desktop-file-utils 0.26, which knows up to 1.4.
  assert.match(desktopEntry({ version: '0.4.1' }), /^Version=1\.[0-4]$/m)
  assert.equal(DESKTOP_SPEC_VERSION, '1.4')
})

test('the entry advertises the package version', () => {
  const { version } = readJson('package.json')
  const entry = desktopEntry({ version })

  assert.match(entry, new RegExp(`^X-AppImage-Version=${version.replace(/\./g, '\\.')}$`, 'm'))
  assert.match(entry, /^Type=Application$/m)
  assert.match(entry, /^Exec=Velox$/m)
})

test('the entry name is the GTK app id from the Tauri config', () => {
  const { identifier } = readJson('src-tauri/tauri.conf.json')

  assert.equal(DESKTOP_ENTRY, `${identifier}.desktop`)
})

test('the AppStream metadata points at the entry that ships beside it', () => {
  const metadata = appStreamMetadata({ version: '0.4.1', date: '2026-12-01' })

  assert.match(
    metadata,
    new RegExp(`<launchable type="desktop-id">${DESKTOP_ENTRY.replace(/\./g, '\\.')}</launchable>`)
  )
  assert.match(metadata, /<release version="0\.4\.1" date="2026-12-01"\/>/)
  assert.match(metadata, /<metadata_license>CC0-1\.0<\/metadata_license>/)
})
