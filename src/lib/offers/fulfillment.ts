import { encodeFunctionData } from 'viem'
import { offerEconomics } from '@/lib/offers/instant-sell'
import type { CollectionOffer, SellTarget } from '@/lib/offers/instant-sell'
import type { OfferFulfillmentTransaction } from '@/lib/opensea/index'
import { parseOrderComponents } from '@/lib/opensea/seaport'

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000'
const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/
const BYTES32_PATTERN = /^0x[0-9a-fA-F]{64}$/
const HEX_BYTES_PATTERN = /^0x([0-9a-fA-F]{2})*$/
const CALLDATA_SUFFIX_PATTERN = /^0x([0-9a-fA-F]{2})+$/

const ADVANCED_ORDER_COMPONENTS = [
  {
    components: [
      { internalType: 'address', name: 'offerer', type: 'address' },
      { internalType: 'address', name: 'zone', type: 'address' },
      {
        components: [
          { internalType: 'enum ItemType', name: 'itemType', type: 'uint8' },
          { internalType: 'address', name: 'token', type: 'address' },
          {
            internalType: 'uint256',
            name: 'identifierOrCriteria',
            type: 'uint256',
          },
          { internalType: 'uint256', name: 'startAmount', type: 'uint256' },
          { internalType: 'uint256', name: 'endAmount', type: 'uint256' },
        ],
        internalType: 'struct OfferItem[]',
        name: 'offer',
        type: 'tuple[]',
      },
      {
        components: [
          { internalType: 'enum ItemType', name: 'itemType', type: 'uint8' },
          { internalType: 'address', name: 'token', type: 'address' },
          {
            internalType: 'uint256',
            name: 'identifierOrCriteria',
            type: 'uint256',
          },
          { internalType: 'uint256', name: 'startAmount', type: 'uint256' },
          { internalType: 'uint256', name: 'endAmount', type: 'uint256' },
          {
            internalType: 'address payable',
            name: 'recipient',
            type: 'address',
          },
        ],
        internalType: 'struct ConsiderationItem[]',
        name: 'consideration',
        type: 'tuple[]',
      },
      { internalType: 'enum OrderType', name: 'orderType', type: 'uint8' },
      { internalType: 'uint256', name: 'startTime', type: 'uint256' },
      { internalType: 'uint256', name: 'endTime', type: 'uint256' },
      { internalType: 'bytes32', name: 'zoneHash', type: 'bytes32' },
      { internalType: 'uint256', name: 'salt', type: 'uint256' },
      { internalType: 'bytes32', name: 'conduitKey', type: 'bytes32' },
      {
        internalType: 'uint256',
        name: 'totalOriginalConsiderationItems',
        type: 'uint256',
      },
    ],
    internalType: 'struct OrderParameters',
    name: 'parameters',
    type: 'tuple',
  },
  { internalType: 'uint120', name: 'numerator', type: 'uint120' },
  { internalType: 'uint120', name: 'denominator', type: 'uint120' },
  { internalType: 'bytes', name: 'signature', type: 'bytes' },
  { internalType: 'bytes', name: 'extraData', type: 'bytes' },
] as const

const CRITERIA_RESOLVER_COMPONENTS = [
  { internalType: 'uint256', name: 'orderIndex', type: 'uint256' },
  { internalType: 'enum Side', name: 'side', type: 'uint8' },
  { internalType: 'uint256', name: 'index', type: 'uint256' },
  { internalType: 'uint256', name: 'identifier', type: 'uint256' },
  { internalType: 'bytes32[]', name: 'criteriaProof', type: 'bytes32[]' },
] as const

const FULFILLMENT_COMPONENT_COMPONENTS = [
  { internalType: 'uint256', name: 'orderIndex', type: 'uint256' },
  { internalType: 'uint256', name: 'itemIndex', type: 'uint256' },
] as const

export const FULFILL_ADVANCED_ABI = [
  {
    inputs: [
      {
        components: ADVANCED_ORDER_COMPONENTS,
        internalType: 'struct AdvancedOrder',
        name: 'advancedOrder',
        type: 'tuple',
      },
      {
        components: CRITERIA_RESOLVER_COMPONENTS,
        internalType: 'struct CriteriaResolver[]',
        name: 'criteriaResolvers',
        type: 'tuple[]',
      },
      { internalType: 'bytes32', name: 'fulfillerConduitKey', type: 'bytes32' },
      { internalType: 'address', name: 'recipient', type: 'address' },
    ],
    name: 'fulfillAdvancedOrder',
    outputs: [{ internalType: 'bool', name: 'fulfilled', type: 'bool' }],
    stateMutability: 'payable',
    type: 'function',
  },
] as const

export const MATCH_ADVANCED_ORDERS_ABI = [
  {
    inputs: [
      {
        components: ADVANCED_ORDER_COMPONENTS,
        internalType: 'struct AdvancedOrder[]',
        name: 'orders',
        type: 'tuple[]',
      },
      {
        components: CRITERIA_RESOLVER_COMPONENTS,
        internalType: 'struct CriteriaResolver[]',
        name: 'criteriaResolvers',
        type: 'tuple[]',
      },
      {
        components: [
          {
            components: FULFILLMENT_COMPONENT_COMPONENTS,
            internalType: 'struct FulfillmentComponent[]',
            name: 'offerComponents',
            type: 'tuple[]',
          },
          {
            components: FULFILLMENT_COMPONENT_COMPONENTS,
            internalType: 'struct FulfillmentComponent[]',
            name: 'considerationComponents',
            type: 'tuple[]',
          },
        ],
        internalType: 'struct Fulfillment[]',
        name: 'fulfillments',
        type: 'tuple[]',
      },
      { internalType: 'address', name: 'recipient', type: 'address' },
    ],
    name: 'matchAdvancedOrders',
    outputs: [
      {
        components: [
          {
            components: [
              { internalType: 'enum ItemType', name: 'itemType', type: 'uint8' },
              { internalType: 'address', name: 'token', type: 'address' },
              { internalType: 'uint256', name: 'identifier', type: 'uint256' },
              { internalType: 'uint256', name: 'amount', type: 'uint256' },
              {
                internalType: 'address payable',
                name: 'recipient',
                type: 'address',
              },
            ],
            internalType: 'struct ReceivedItem',
            name: 'item',
            type: 'tuple',
          },
          { internalType: 'address', name: 'offerer', type: 'address' },
          { internalType: 'bytes32', name: 'conduitKey', type: 'bytes32' },
        ],
        internalType: 'struct Execution[]',
        name: 'executions',
        type: 'tuple[]',
      },
    ],
    stateMutability: 'payable',
    type: 'function',
  },
] as const

export type FulfillmentCall = {
  to: `0x${string}`
  data: `0x${string}`
  value: 0n
  fulfillerConduitKey: `0x${string}`
}

function record(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`Unexpected fulfillment data: ${field} is missing`)
  }
  return value as Record<string, unknown>
}

function address(value: unknown, field: string): `0x${string}` {
  if (typeof value !== 'string' || !ADDRESS_PATTERN.test(value)) {
    throw new Error(`Unexpected fulfillment data: ${field} is not an address`)
  }
  return value as `0x${string}`
}

function bytes32(value: unknown, field: string): `0x${string}` {
  if (typeof value !== 'string' || !BYTES32_PATTERN.test(value)) {
    throw new Error(`Unexpected fulfillment data: ${field} is not a bytes32 value`)
  }
  return value as `0x${string}`
}

function bytes(value: unknown, field: string): `0x${string}` {
  if (typeof value !== 'string' || !HEX_BYTES_PATTERN.test(value)) {
    throw new Error(`Unexpected fulfillment data: ${field} is not hex data`)
  }
  return value as `0x${string}`
}

function uint(value: unknown, field: string): bigint {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error(
        `Unexpected fulfillment data: ${field} is not an unsigned integer`
      )
    }
    return BigInt(value)
  }
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    return BigInt(value)
  }
  throw new Error(
    `Unexpected fulfillment data: ${field} is not an unsigned integer`
  )
}

function wireUint(value: unknown): unknown {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
    return String(value)
  }
  if (typeof value === 'string' && /^0x[0-9a-fA-F]+$/.test(value)) {
    return BigInt(value).toString()
  }
  return value
}

function proof(value: unknown, field: string): `0x${string}`[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) {
    throw new Error(`Unexpected fulfillment data: ${field} is not an array`)
  }
  return value.map((entry, index) => {
    if (typeof entry !== 'string' || !BYTES32_PATTERN.test(entry)) {
      throw new Error(
        `Unexpected fulfillment data: ${field}[${index}] is not a bytes32 value`
      )
    }
    return entry as `0x${string}`
  })
}

type ParsedAdvancedOrder = {
  leaf: ReturnType<typeof parseOrderComponents>
  totalOriginal: bigint
  numerator: bigint
  denominator: bigint
  signature: `0x${string}`
  extraData: `0x${string}`
}

type EncodedFulfillmentComponent = {
  orderIndex: bigint
  itemIndex: bigint
}

type EncodedFulfillment = {
  offerComponents: EncodedFulfillmentComponent[]
  considerationComponents: EncodedFulfillmentComponent[]
}

function normalizeWireItem(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return value
  }
  const item = value as Record<string, unknown>
  return {
    ...item,
    identifierOrCriteria: wireUint(item.identifierOrCriteria),
    startAmount: wireUint(item.startAmount),
    endAmount: wireUint(item.endAmount),
  }
}

function parseAdvancedOrder(value: unknown, field: string): ParsedAdvancedOrder {
  const advancedOrder = record(value, field)
  const parameters = record(advancedOrder.parameters, `${field}.parameters`)
  const numerator = uint(advancedOrder.numerator, `${field}.numerator`)
  const denominator = uint(advancedOrder.denominator, `${field}.denominator`)
  const signature = bytes(advancedOrder.signature, `${field}.signature`)
  const extraData = bytes(advancedOrder.extraData, `${field}.extraData`)
  const totalOriginal = uint(
    parameters.totalOriginalConsiderationItems,
    `${field}.parameters.totalOriginalConsiderationItems`
  )

  // OrderParameters has no counter; the signer's leaf does, and the parse needs
  // one to read the rest of the same struct.
  const leaf = parseOrderComponents({
    ...parameters,
    offer: Array.isArray(parameters.offer)
      ? parameters.offer.map(normalizeWireItem)
      : parameters.offer,
    consideration: Array.isArray(parameters.consideration)
      ? parameters.consideration.map(normalizeWireItem)
      : parameters.consideration,
    counter: wireUint(parameters.counter ?? '0'),
    startTime: wireUint(parameters.startTime),
    endTime: wireUint(parameters.endTime),
    salt: wireUint(parameters.salt),
  })

  return { leaf, totalOriginal, numerator, denominator, signature, extraData }
}

function toAdvancedOrderArg(parsed: ParsedAdvancedOrder) {
  const { leaf, totalOriginal, numerator, denominator, signature, extraData } =
    parsed
  return {
    parameters: {
      offerer: leaf.offerer as `0x${string}`,
      zone: leaf.zone as `0x${string}`,
      offer: leaf.offer.map((item) => ({
        itemType: item.itemType,
        token: item.token as `0x${string}`,
        identifierOrCriteria: BigInt(item.identifierOrCriteria),
        startAmount: BigInt(item.startAmount),
        endAmount: BigInt(item.endAmount),
      })),
      consideration: leaf.consideration.map((item) => ({
        itemType: item.itemType,
        token: item.token as `0x${string}`,
        identifierOrCriteria: BigInt(item.identifierOrCriteria),
        startAmount: BigInt(item.startAmount),
        endAmount: BigInt(item.endAmount),
        recipient: item.recipient as `0x${string}`,
      })),
      orderType: leaf.orderType,
      startTime: BigInt(leaf.startTime),
      endTime: BigInt(leaf.endTime),
      zoneHash: leaf.zoneHash as `0x${string}`,
      salt: BigInt(leaf.salt),
      conduitKey: leaf.conduitKey as `0x${string}`,
      totalOriginalConsiderationItems: totalOriginal,
    },
    numerator,
    denominator,
    signature,
    extraData,
  }
}

function criteriaNftIndexes(leaf: ReturnType<typeof parseOrderComponents>): number[] {
  return leaf.consideration.flatMap((item, index) =>
    item.itemType === 4 || item.itemType === 5 ? [index] : []
  )
}

function verifyOfferOrder(
  parsed: ParsedAdvancedOrder,
  offer: CollectionOffer,
  target: SellTarget
) {
  const { leaf, numerator, denominator } = parsed

  if (leaf.offerer.toLowerCase() !== offer.parameters.offerer.toLowerCase()) {
    throw new Error('Offerer changed since the offer was loaded')
  }
  if (BigInt(leaf.salt) !== BigInt(offer.parameters.salt)) {
    throw new Error('Offer salt changed since the offer was loaded')
  }
  if (BigInt(leaf.endTime) !== BigInt(offer.parameters.endTime)) {
    throw new Error('Offer expiry changed since the offer was loaded')
  }
  if (leaf.conduitKey.toLowerCase() !== offer.parameters.conduitKey.toLowerCase()) {
    throw new Error('Offer conduit changed since the offer was loaded')
  }

  const economics = offerEconomics({
    leaf,
    remaining: offer.remaining,
    currency: offer.currency,
  })
  if (
    !economics ||
    economics.currency.address !== offer.currency.address.toLowerCase() ||
    economics.grossWei !== offer.grossWei ||
    economics.feeWei !== offer.feeWei ||
    economics.netWei !== offer.netWei
  ) {
    throw new Error('Offer terms changed since the offer was loaded')
  }

  const nftIndexes = criteriaNftIndexes(leaf)
  if (nftIndexes.length !== 1) {
    throw new Error('Offer does not name exactly one criteria NFT')
  }

  const nftIndex = nftIndexes[0]
  const nft = leaf.consideration[nftIndex]
  if (nft.token.toLowerCase() !== target.contract.toLowerCase()) {
    throw new Error('Offer is for a different collection')
  }
  if (nft.identifierOrCriteria !== '0') {
    throw new Error('Offer is not a collection-wide bid')
  }

  if (numerator <= 0n || denominator <= 0n) {
    throw new Error('Offer fill fraction must be positive')
  }
  // The fraction has to cover exactly the units this fill was planned for: the
  // whole order when the bid's depth met the balance, less when it did not.
  if (BigInt(nft.startAmount) * numerator !== denominator * BigInt(target.units)) {
    throw new Error(
      `Offer fulfillment does not fill ${target.units} unit${target.units === 1 ? '' : 's'}`
    )
  }

  return { nftIndex, nft }
}

function parseCriteriaResolver(input: {
  criteriaResolvers: unknown
  expectedOrderIndex: bigint
  nftIndex: number
  target: SellTarget
}) {
  const { criteriaResolvers, expectedOrderIndex, nftIndex, target } = input
  if (!Array.isArray(criteriaResolvers)) {
    throw new Error('Unexpected fulfillment data: criteriaResolvers is missing')
  }
  if (criteriaResolvers.length !== 1) {
    throw new Error(
      'Offer fulfillment does not resolve exactly one NFT criteria'
    )
  }

  const resolver = record(criteriaResolvers[0], 'criteriaResolvers[0]')
  const orderIndex = uint(resolver.orderIndex, 'criteriaResolvers[0].orderIndex')
  const side = uint(resolver.side, 'criteriaResolvers[0].side')
  const resolverIndex = uint(resolver.index, 'criteriaResolvers[0].index')
  const identifier = uint(
    resolver.identifier,
    'criteriaResolvers[0].identifier'
  )
  const expectedIdentifier = uint(target.tokenId, 'target.tokenId')

  if (
    orderIndex !== expectedOrderIndex ||
    side !== 1n ||
    resolverIndex !== BigInt(nftIndex)
  ) {
    throw new Error('Offer fulfillment resolves a different consideration item')
  }
  if (identifier !== expectedIdentifier) {
    throw new Error('Offer fulfillment resolves a different token')
  }

  return {
    orderIndex,
    side: 1 as const,
    index: BigInt(nftIndex),
    identifier,
    criteriaProof: proof(
      resolver.criteriaProof,
      'criteriaResolvers[0].criteriaProof'
    ),
  }
}

function verifyRecipient(recipient: `0x${string}`, target: SellTarget) {
  if (
    recipient.toLowerCase() !== target.address.toLowerCase() &&
    recipient.toLowerCase() !== ZERO_ADDRESS
  ) {
    throw new Error('Offer fulfillment pays a different recipient')
  }
}

function parseFulfillmentComponents(
  value: unknown,
  field: string,
  orders: readonly ParsedAdvancedOrder[],
  side: 'offer' | 'consideration'
): EncodedFulfillmentComponent[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`Unexpected fulfillment data: ${field} is missing`)
  }
  return value.map((entry, index) => {
    const component = record(entry, `${field}[${index}]`)
    const orderIndex = uint(component.orderIndex, `${field}[${index}].orderIndex`)
    const itemIndex = uint(component.itemIndex, `${field}[${index}].itemIndex`)
    const order = orders[Number(orderIndex)]
    if (!order) {
      throw new Error(
        `Unexpected fulfillment data: ${field}[${index}].orderIndex out of range`
      )
    }
    const items = side === 'offer' ? order.leaf.offer : order.leaf.consideration
    if (itemIndex >= BigInt(items.length)) {
      throw new Error(
        `Unexpected fulfillment data: ${field}[${index}].itemIndex out of range`
      )
    }
    return { orderIndex, itemIndex }
  })
}

function parseFulfillments(
  value: unknown,
  orders: readonly ParsedAdvancedOrder[]
): EncodedFulfillment[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error('Unexpected fulfillment data: fulfillments is missing')
  }
  return value.map((entry, index) => {
    const fulfillment = record(entry, `fulfillments[${index}]`)
    return {
      offerComponents: parseFulfillmentComponents(
        fulfillment.offerComponents,
        `fulfillments[${index}].offerComponents`,
        orders,
        'offer'
      ),
      considerationComponents: parseFulfillmentComponents(
        fulfillment.considerationComponents,
        `fulfillments[${index}].considerationComponents`,
        orders,
        'consideration'
      ),
    }
  })
}

function verifyCounterOrder(input: {
  counterOrder: ParsedAdvancedOrder
  offer: CollectionOffer
  target: SellTarget
  criteriaItemType: number
  field: string
}): `0x${string}` {
  const { counterOrder, offer, target, criteriaItemType, field } = input
  const { leaf, numerator, denominator } = counterOrder

  if (leaf.offerer.toLowerCase() !== target.address.toLowerCase()) {
    throw new Error('Counter-order offerer does not match seller wallet')
  }
  if (numerator <= 0n || denominator <= 0n) {
    throw new Error('Counter-order fill fraction must be positive')
  }
  if (leaf.offer.length !== 1) {
    throw new Error('Counter-order must offer only the target token')
  }

  const expectedItemType = criteriaItemType === 4 ? 2 : 3
  const expectedIdentifier = uint(target.tokenId, 'target.tokenId')
  const offered = leaf.offer[0]
  if (
    offered.itemType !== expectedItemType ||
    offered.token.toLowerCase() !== target.contract.toLowerCase() ||
    uint(offered.identifierOrCriteria, `${field}.parameters.offer[0].identifierOrCriteria`) !==
      expectedIdentifier ||
    offered.startAmount !== offered.endAmount
  ) {
    throw new Error('Counter-order offers a different token')
  }
  if (BigInt(offered.startAmount) * numerator !== denominator * BigInt(target.units)) {
    throw new Error(
      `Counter-order does not offer ${target.units} unit${target.units === 1 ? '' : 's'}`
    )
  }

  // Every consideration item on the seller's mirror order must pay the seller
  // in the offer's currency so no third-party fee can be smuggled into the match.
  for (const item of leaf.consideration) {
    if (
      (item.itemType !== 0 && item.itemType !== 1) ||
      item.token.toLowerCase() !== offer.currency.address.toLowerCase() ||
      item.startAmount !== item.endAmount ||
      item.recipient.toLowerCase() !== target.address.toLowerCase()
    ) {
      throw new Error(
        'Counter-order consideration pays a different recipient or currency'
      )
    }
  }

  return bytes32(leaf.conduitKey, `${field}.parameters.conduitKey`)
}

export function buildFulfillmentCall(input: {
  transaction: OfferFulfillmentTransaction
  offer: CollectionOffer
  target: SellTarget
  chainId: number
  nowSec: number
}): FulfillmentCall {
  const { transaction, offer, target } = input

  if (
    transaction.functionName !== 'fulfillAdvancedOrder' &&
    transaction.functionName !== 'matchAdvancedOrders'
  ) {
    throw new Error(`Unsupported fulfillment call: ${transaction.functionName}`)
  }

  if (transaction.chainId !== input.chainId) {
    throw new Error(
      `Fulfillment is for chain ${transaction.chainId}, not ${input.chainId}`
    )
  }

  if (transaction.to.toLowerCase() !== offer.protocolAddress.toLowerCase()) {
    throw new Error(
      `Fulfillment targets ${transaction.to}, not the offer protocol ${offer.protocolAddress}`
    )
  }

  if (uint(transaction.value, 'transaction.value') !== 0n) {
    throw new Error('Offer fulfillment must not send value')
  }

  if (offer.expiresAtSec <= input.nowSec) {
    throw new Error('Offer expired before it could be filled')
  }

  const suffix = transaction.calldataSuffix
  if (suffix !== null && !CALLDATA_SUFFIX_PATTERN.test(suffix)) {
    throw new Error('Unexpected fulfillment calldata suffix')
  }

  const inputData = record(transaction.inputData, 'input_data')
  const recipient = address(inputData.recipient, 'recipient')
  verifyRecipient(recipient, target)

  if (transaction.functionName === 'fulfillAdvancedOrder') {
    const fulfillerConduitKey = bytes32(
      inputData.fulfillerConduitKey,
      'fulfillerConduitKey'
    )
    const parsed = parseAdvancedOrder(inputData.advancedOrder, 'advancedOrder')
    const { nftIndex } = verifyOfferOrder(parsed, offer, target)
    const resolver = parseCriteriaResolver({
      criteriaResolvers: inputData.criteriaResolvers,
      expectedOrderIndex: 0n,
      nftIndex,
      target,
    })

    const data = encodeFunctionData({
      abi: FULFILL_ADVANCED_ABI,
      functionName: 'fulfillAdvancedOrder',
      args: [toAdvancedOrderArg(parsed), [resolver], fulfillerConduitKey, recipient],
    })

    return {
      to: transaction.to,
      data: (suffix ? `${data}${suffix.slice(2)}` : data) as `0x${string}`,
      value: 0n,
      fulfillerConduitKey,
    }
  }

  // OpenSea routes collection offers with ERC-20 fees through matchAdvancedOrders
  // with a mirror order from the seller so the seller does not need pre-approved
  // ERC-20 balance to cover fees.
  const rawOrders = inputData.orders
  if (!Array.isArray(rawOrders)) {
    throw new Error('Unexpected fulfillment data: orders is missing')
  }
  if (rawOrders.length !== 2) {
    throw new Error(
      'Unexpected fulfillment data: matchAdvancedOrders must contain two orders'
    )
  }

  const parsedOrders = [
    parseAdvancedOrder(rawOrders[0], 'orders[0]'),
    parseAdvancedOrder(rawOrders[1], 'orders[1]'),
  ] as const

  const firstHasCriteria = criteriaNftIndexes(parsedOrders[0].leaf).length > 0
  const secondHasCriteria = criteriaNftIndexes(parsedOrders[1].leaf).length > 0
  if (firstHasCriteria === secondHasCriteria) {
    throw new Error('Offer does not name exactly one criteria NFT')
  }

  const offerOrderIndex = firstHasCriteria ? 0 : 1
  const counterOrderIndex = firstHasCriteria ? 1 : 0
  const { nftIndex, nft } = verifyOfferOrder(
    parsedOrders[offerOrderIndex],
    offer,
    target
  )
  const fulfillerConduitKey = verifyCounterOrder({
    counterOrder: parsedOrders[counterOrderIndex],
    offer,
    target,
    criteriaItemType: nft.itemType,
    field: `orders[${counterOrderIndex}]`,
  })
  const resolver = parseCriteriaResolver({
    criteriaResolvers: inputData.criteriaResolvers,
    expectedOrderIndex: BigInt(offerOrderIndex),
    nftIndex,
    target,
  })
  const fulfillments = parseFulfillments(inputData.fulfillments, parsedOrders)

  const data = encodeFunctionData({
    abi: MATCH_ADVANCED_ORDERS_ABI,
    functionName: 'matchAdvancedOrders',
    args: [
      parsedOrders.map(toAdvancedOrderArg),
      [resolver],
      fulfillments,
      recipient,
    ],
  })

  return {
    to: transaction.to,
    data: (suffix ? `${data}${suffix.slice(2)}` : data) as `0x${string}`,
    value: 0n,
    fulfillerConduitKey,
  }
}
