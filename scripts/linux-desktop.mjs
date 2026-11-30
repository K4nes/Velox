// Writes the Linux desktop entry and AppStream metadata for the AppImage.
// `tauri.linux.conf.json` runs this before bundling and copies both files into
// the AppDir, so the version in `package.json` is the one the AppImage advertises.
// The entry file name must equal the GTK app id (`identifier` in
// `tauri.conf.json`): KWin resolves the Wayland window icon by looking up
// `<app id>.desktop` in /usr/share/applications.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = join(import.meta.dirname, '..')
const OUT = join(ROOT, 'src-tauri', 'target', 'linux')

export const DESKTOP_ENTRY = 'com.k4nes.velox.desktop'

// The Desktop Entry Specification is at 1.5, but the validator on the release
// baseline is not: Ubuntu 22.04 ships desktop-file-utils 0.26, which knows up to
// 1.4 and failed the 0.4.0 job with `value "1.5" ... is not a known version`.
// 1.4 accepts every key this entry uses and every baseline accepts 1.4.
export const DESKTOP_SPEC_VERSION = '1.4'

export function desktopEntry({ version }) {
  return `[Desktop Entry]
Categories=Office;Finance;
Comment=NFT Desktop App Console
Exec=Velox
GenericName=NFT Operator Console
Icon=Velox
Keywords=NFT;wallet;portfolio;mint;EVM;
Name=Velox
StartupNotify=true
StartupWMClass=Velox
Terminal=false
Type=Application
Version=${DESKTOP_SPEC_VERSION}
X-AppImage-Name=Velox
X-AppImage-Version=${version}
`
}

export function appStreamMetadata({ version, date }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<component type="desktop-application">
  <id>com.k4nes.velox</id>
  <metadata_license>CC0-1.0</metadata_license>
  <project_license>MIT</project_license>
  <name>Velox</name>
  <summary>NFT Desktop App Console</summary>
  <description>
    <p>Velox is an operator console for NFT work across stored EVM wallets: mint, PnL, portfolio, bulk sell, instant sell, transfer and swap.</p>
  </description>
  <launchable type="desktop-id">${DESKTOP_ENTRY}</launchable>
  <provides>
    <binary>Velox</binary>
  </provides>
  <categories>
    <category>Office</category>
    <category>Finance</category>
  </categories>
  <url type="homepage">https://github.com/K4nes/Velox</url>
  <developer id="com.k4nes">
    <name>K4nes</name>
  </developer>
  <content_rating type="oars-1.1"/>
  <releases>
    <release version="${version}" date="${date}"/>
  </releases>
</component>
`
}

function main() {
  const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  const date = new Date().toISOString().slice(0, 10)

  mkdirSync(OUT, { recursive: true })
  writeFileSync(join(OUT, DESKTOP_ENTRY), desktopEntry({ version }))
  writeFileSync(
    join(OUT, 'com.k4nes.velox.metainfo.xml'),
    appStreamMetadata({ version, date })
  )
  console.log(`wrote Linux desktop metadata for Velox ${version}`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main()
