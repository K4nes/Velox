// No runtime `@/` import: `npm run test:release` loads this file with node type
// stripping. A type-only import is erased, so the alias never resolves at runtime.

import { encodeFunctionData, zeroAddress } from 'viem'

export const SEADROP_V1_ADDRESS =
  '0x00005EA00Ac477B1030CE78506496e8C2dE24bf5' as const

export const SEADROP_PUBLIC_ABI = [
  {
    name: 'mintPublic',
    type: 'function',
    stateMutability: 'payable',
    inputs: [
      { name: 'nftContract', type: 'address' },
      { name: 'feeRecipient', type: 'address' },
      { name: 'minterIfNotPayer', type: 'address' },
      { name: 'quantity', type: 'uint256' },
    ],
    outputs: [],
  },
  {
    name: 'getPublicDrop',
    type: 'function',
    stateMutability: 'view',
    inputs: [{ name: 'nftContract', type: 'address' }],
    outputs: [
      {
        name: 'publicDrop',
        type: 'tuple',
        components: [
          { name: 'mintPrice', type: 'uint80' },
          { name: 'startTime', type: 'uint48' },
          { name: 'endTime', type: 'uint48' },
          { name: 'maxTotalMintableByWallet', type: 'uint160' },
          { name: 'feeBps', type: 'uint160' },
          { name: 'restrictFeeRecipients', type: 'bool' },
        ],
      },
    ],
  },
  {
    name: 'getAllowedFeeRecipients',
    type: 'function',
    stateMutability: 'view',
    inputs: [{ name: 'nftContract', type: 'address' }],
    outputs: [{ name: 'feeRecipients', type: 'address[]' }],
  },
  {
    name: 'getMintStats',
    type: 'function',
    stateMutability: 'view',
    inputs: [
      { name: 'minter', type: 'address' },
      { name: 'nftContract', type: 'address' },
    ],
    outputs: [
      { name: 'minterNumMinted', type: 'uint256' },
      { name: 'currentTotalSupply', type: 'uint256' },
      { name: 'maxSupply', type: 'uint256' },
    ],
  },
  { name: 'NotActive', type: 'error', inputs: [] },
  { name: 'MintQuantityExceedsMaxSupply', type: 'error', inputs: [] },
  {
    name: 'MintQuantityExceedsMaxMintedPerWallet',
    type: 'error',
    inputs: [],
  },
  { name: 'IncorrectPayment', type: 'error', inputs: [] },
  { name: 'FeeRecipientNotAllowed', type: 'error', inputs: [] },
  { name: 'PayerNotAllowed', type: 'error', inputs: [] },
  { name: 'SignatureAlreadyUsed', type: 'error', inputs: [] },
] as const

export type SeaDropPublicDrop = {
  mintPrice: bigint
  startTime: bigint
  endTime: bigint
  maxTotalMintableByWallet: bigint
  feeBps: bigint
  restrictFeeRecipients: boolean
}

export type SeaDropMintStats = {
  minterNumMinted: bigint
  currentTotalSupply: bigint
  maxSupply: bigint
}

// `minterIfNotPayer` stays zero for public mints, so the calldata is identical
// across wallets and can be encoded once before the stage opens.
export function encodeSeaDropPublicMint(input: {
  nftContract: `0x${string}`
  feeRecipient: `0x${string}`
  quantity: number
  minterIfNotPayer?: `0x${string}`
}): `0x${string}` {
  return encodeFunctionData({
    abi: SEADROP_PUBLIC_ABI,
    functionName: 'mintPublic',
    args: [
      input.nftContract,
      input.feeRecipient,
      input.minterIfNotPayer ?? zeroAddress,
      BigInt(input.quantity),
    ],
  })
}
