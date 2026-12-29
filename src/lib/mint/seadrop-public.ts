import { toHex } from 'viem'
import type { PublicClient } from 'viem'
import type { DropInfo, DropStage, MintTransaction } from '@/lib/opensea/index'
import {
  SEADROP_PUBLIC_ABI,
  SEADROP_V1_ADDRESS,
  encodeSeaDropPublicMint,
} from '@/lib/mint/seadrop-public-abi'
import type {
  SeaDropMintStats,
  SeaDropPublicDrop,
} from '@/lib/mint/seadrop-public-abi'

export { SEADROP_PUBLIC_ABI, SEADROP_V1_ADDRESS, encodeSeaDropPublicMint }
export type { SeaDropMintStats, SeaDropPublicDrop }

const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/
const NON_PUBLIC_STAGE = /allowlist|allow list|presale|pre-sale|signed|guaranteed/

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function normalizePublicDrop(raw: unknown): SeaDropPublicDrop | null {
  const record = asRecord(raw)
  if (record) {
    const pick = (name: string): bigint | null => {
      const value = record[name]
      return typeof value === 'bigint' || typeof value === 'number'
        ? BigInt(value)
        : null
    }
    const mintPrice = pick('mintPrice')
    const maxTotalMintableByWallet = pick('maxTotalMintableByWallet')
    if (mintPrice === null || maxTotalMintableByWallet === null) return null
    const restrict = record.restrictFeeRecipients
    return {
      mintPrice,
      startTime: pick('startTime') ?? 0n,
      endTime: pick('endTime') ?? 0n,
      maxTotalMintableByWallet,
      feeBps: pick('feeBps') ?? 0n,
      restrictFeeRecipients:
        typeof restrict === 'boolean' ? restrict : restrict === true,
    }
  }
  if (Array.isArray(raw) && raw.length >= 4) {
    try {
      return {
        mintPrice: BigInt(raw[0]),
        startTime: BigInt(raw[1]),
        endTime: BigInt(raw[2]),
        maxTotalMintableByWallet: BigInt(raw[3]),
        feeBps: raw[4] !== undefined ? BigInt(raw[4]) : 0n,
        restrictFeeRecipients: raw[5] === true,
      }
    } catch {
      return null
    }
  }
  return null
}

function normalizeMintStats(raw: unknown): SeaDropMintStats | null {
  if (Array.isArray(raw) && raw.length >= 3) {
    try {
      return {
        minterNumMinted: BigInt(raw[0]),
        currentTotalSupply: BigInt(raw[1]),
        maxSupply: BigInt(raw[2]),
      }
    } catch {
      return null
    }
  }
  const record = asRecord(raw)
  if (!record) return null
  const read = (name: string): bigint | null => {
    const value = record[name]
    return typeof value === 'bigint' || typeof value === 'number'
      ? BigInt(value)
      : null
  }
  const minterNumMinted = read('minterNumMinted')
  const currentTotalSupply = read('currentTotalSupply')
  const maxSupply = read('maxSupply')
  if (
    minterNumMinted === null ||
    currentTotalSupply === null ||
    maxSupply === null
  ) {
    return null
  }
  return { minterNumMinted, currentTotalSupply, maxSupply }
}

function normalizeFeeRecipients(raw: unknown): `0x${string}`[] {
  if (!Array.isArray(raw)) return []
  return raw.filter(
    (entry): entry is `0x${string}` =>
      typeof entry === 'string' && ADDRESS_PATTERN.test(entry)
  )
}

// SeaDrop v1 `mintPublic` needs no signature: the contract state alone decides the
// answer. The stage must be public; allowlist and signed stages stay on OpenSea.
function isPublicStage(stage: DropStage): boolean {
  const stageType = stage.stageType.toLowerCase()
  const label = stage.label.toLowerCase()
  if (NON_PUBLIC_STAGE.test(`${stageType} ${label}`)) return false
  return stageType === 'public' || label.includes('public')
}

// Builds the public mint locally from chain state. Any read or validation failure
// answers null so the caller falls back to the OpenSea `/mint` endpoint.
export async function tryBuildLocalSeaDropPublicMint(input: {
  drop: DropInfo
  stage: DropStage
  minter: `0x${string}`
  quantity: number
  client: PublicClient
}): Promise<MintTransaction | null> {
  const { drop, stage, quantity, client } = input
  if (drop.source !== 'opensea' || drop.dropType !== 'seadrop_v1_erc721') {
    return null
  }
  if (!isPublicStage(stage)) return null
  if (!Number.isInteger(quantity) || quantity < 1) return null
  const nftContract = drop.contractAddress
  if (!ADDRESS_PATTERN.test(nftContract)) return null

  try {
    const [rawDrop, rawFeeRecipients, rawStats] = await Promise.all([
      client.readContract({
        address: SEADROP_V1_ADDRESS,
        abi: SEADROP_PUBLIC_ABI,
        functionName: 'getPublicDrop',
        args: [nftContract as `0x${string}`],
      }) as unknown as Promise<unknown>,
      client.readContract({
        address: SEADROP_V1_ADDRESS,
        abi: SEADROP_PUBLIC_ABI,
        functionName: 'getAllowedFeeRecipients',
        args: [nftContract as `0x${string}`],
      }) as unknown as Promise<unknown>,
      client.readContract({
        address: SEADROP_V1_ADDRESS,
        abi: SEADROP_PUBLIC_ABI,
        functionName: 'getMintStats',
        args: [input.minter, nftContract as `0x${string}`],
      }) as unknown as Promise<unknown>,
    ])

    const publicDrop = normalizePublicDrop(rawDrop)
    const stats = normalizeMintStats(rawStats)
    const feeRecipients = normalizeFeeRecipients(rawFeeRecipients)
    if (!publicDrop || !stats) return null
    if (feeRecipients.length === 0) return null
    if (publicDrop.maxTotalMintableByWallet <= 0n) return null

    const wanted = BigInt(quantity)
    if (stats.minterNumMinted > publicDrop.maxTotalMintableByWallet) return null
    if (wanted > publicDrop.maxTotalMintableByWallet - stats.minterNumMinted) {
      return null
    }
    if (stats.currentTotalSupply + wanted > stats.maxSupply) return null

    const statedPrice = stage.priceWei.trim()
    if (/^\d+$/.test(statedPrice) && publicDrop.mintPrice !== BigInt(statedPrice)) {
      return null
    }

    return {
      chain: drop.chain,
      to: SEADROP_V1_ADDRESS,
      data: encodeSeaDropPublicMint({
        nftContract: nftContract as `0x${string}`,
        feeRecipient: feeRecipients[0],
        quantity,
      }),
      value: (publicDrop.mintPrice * wanted).toString(),
      allowances: [],
    }
  } catch {
    return null
  }
}

type RawRpc = {
  request: (args: { method: string; params: unknown[] }) => Promise<unknown>
}

type SimulatedBlock = {
  calls?: {
    gasUsed?: string
    status?: string
    error?: unknown
  }[]
}

// Best-effort pre-open gas estimate. `eth_simulateV1` can run the call at a time
// past the stage start without waiting for the chain to reach it. A node without
// the method answers null and the caller keeps its pinned gas limit.
export async function simulateMintGasWithTimeOverride(input: {
  client: PublicClient
  from: `0x${string}`
  to: `0x${string}`
  data: `0x${string}`
  value: bigint
  startTimeSec?: number
}): Promise<bigint | null> {
  try {
    const blockOverrides: Record<string, string> = {}
    if (input.startTimeSec !== undefined && Number.isFinite(input.startTimeSec)) {
      blockOverrides.time = toHex(Math.floor(input.startTimeSec) + 60)
    }
    const calls = [
      {
        from: input.from,
        to: input.to,
        data: input.data,
        value: toHex(input.value),
      },
    ]
    const payload = {
      blockStateCalls: [
        {
          ...(Object.keys(blockOverrides).length > 0 ? { blockOverrides } : {}),
          calls,
        },
      ],
      validation: false,
      traceTransfers: false,
    }
    const raw = input.client as unknown as RawRpc
    const response = await raw.request({
      method: 'eth_simulateV1',
      params: [payload, 'latest'],
    })
    const blocks = Array.isArray(response)
      ? (response as SimulatedBlock[])
      : response && typeof response === 'object'
        ? [response as SimulatedBlock]
        : []
    const call = blocks[0]?.calls?.[0]
    if (!call?.gasUsed || call.error !== undefined || call.status === '0x0') {
      return null
    }
    const used = BigInt(call.gasUsed)
    if (used <= 0n) return null
    return (used * 125n) / 100n
  } catch {
    return null
  }
}
