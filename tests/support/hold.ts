import type { Browser } from '@e2e-dev/web'
import type { Locator } from 'e2e'

/** Presses and holds Space on a hold-to-confirm button for the full hold window. */
export async function holdButton(
  browser: Browser,
  button: Locator,
  durationMs = 1350,
): Promise<void> {
  await button.focus()
  await browser.keyboard.down('Space')
  await new Promise((resolve) => setTimeout(resolve, durationMs))
  await browser.keyboard.up('Space')
}
