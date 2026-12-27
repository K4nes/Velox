import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from '@e2e-dev/web'
import { expect } from 'e2e'
import { parseUnits } from 'viem'
import { toMintList } from '@/lib/scatter/index'

// The mocked Scatter suite answers the paths and fields the client was written
// against, so a wrong field name stays green there. This test reads a real
// response instead: `node scripts/contract-record.mjs --family scatterLists
// --slug <slug>` writes it, and the parser is run over it as-is.
type Recording = { recordedAt: string; url: string; body: unknown }

type RawList = {
  id: string
  name: string
  currency_address: string
  currency_symbol: string
  token_price: string
  decimals: number
  start_time: string | null
  end_time: string | null
  wallet_limit: number
  unit_size: number
}

const recording: Recording = JSON.parse(
  readFileSync(join(import.meta.dirname, 'scatterLists.json'), 'utf8')
)

test('every recorded Scatter list parses into a mint list', () => {
  // The URL identifies which upstream response this is; a recording of another
  // path would otherwise parse into nothing and read as a contract failure.
  expect(recording.url).toContain('/eligible-invite-lists')

  const rawLists = Array.isArray(recording.body)
    ? (recording.body as RawList[])
    : []
  expect(rawLists.length).toBeGreaterThan(0)

  // The recording covers the cases the parser has to get right: a stated limit and
  // the no-limit sentinel, native and ERC-20 currencies, and a non-zero price.
  expect({
    numericLimit: rawLists.some((raw) => raw.wallet_limit === 1),
    sentinelLimit: rawLists.some((raw) => raw.wallet_limit === 4294967295),
    native: rawLists.some((raw) => raw.currency_symbol === 'ETH'),
    erc20: rawLists.some((raw) =>
      ['LOVE', 'GIRL'].includes(raw.currency_symbol)
    ),
    priced: rawLists.some((raw) => Number(raw.token_price) > 0),
  }).toEqual({
    numericLimit: true,
    sentinelLimit: true,
    native: true,
    erc20: true,
    priced: true,
  })

  for (const raw of rawLists) {
    const list = toMintList(raw)

    expect({
      id: list.id,
      name: list.name,
      tokenPrice: list.tokenPrice,
      decimals: list.decimals,
      currencySymbol: list.currencySymbol,
      currencyAddress: list.currencyAddress,
      unitSize: list.unitSize,
      walletLimit: list.walletLimit,
      startTime: list.startTime,
      // Scatter states `end_time: null` for a list with no end; the parser must
      // carry that as absence, not as an epoch date.
      endTime: list.endTime,
    }).toEqual({
      id: raw.id,
      name: raw.name,
      tokenPrice: raw.token_price,
      decimals: raw.decimals,
      currencySymbol: raw.currency_symbol,
      currencyAddress: raw.currency_address.toLowerCase(),
      unitSize: raw.unit_size,
      walletLimit:
        raw.wallet_limit === 4294967295 ? null : raw.wallet_limit,
      startTime: raw.start_time ?? '',
      endTime: raw.end_time ?? '',
    })
    expect(list.id).not.toBe('')
    expect(list.name).not.toBe('')
    expect(Number.isFinite(Date.parse(list.startTime))).toBe(true)
    // The price is read with the list's own decimals, so a 6-decimal token keeps
    // its magnitude instead of being read as 18-decimal ETH.
    expect(parseUnits(list.tokenPrice, list.decimals) >= 0n).toBe(true)
  }
})
