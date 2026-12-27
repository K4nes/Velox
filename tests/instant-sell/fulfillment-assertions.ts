import { expect } from 'e2e'
import { decodeFunctionData, parseTransaction, toFunctionSelector } from 'viem'
import type { TransactionSerialized } from 'viem'
import {
  FULFILL_ADVANCED_ABI,
  MATCH_ADVANCED_ORDERS_ABI,
} from '@/lib/offers/fulfillment'
import type { CollectionOfferFixture } from '../support/fixtures/offers'
import type { RpcMock } from '../support/rpc'

export type FulfillmentRequest = {
  offer: { hash: string; chain: string; protocol_address: string }
  fulfiller: { address: string }
  consideration: { asset_contract_address: string; token_id: string }
  units_to_fill: number
  include_optional_creator_fees: boolean
}

export const FULFILL_SELECTOR = toFunctionSelector(FULFILL_ADVANCED_ABI[0])
export const MATCH_SELECTOR = toFunctionSelector(MATCH_ADVANCED_ORDERS_ABI[0])

export type DecodedOrderItem = {
  itemType: number
  token: string
  identifierOrCriteria: bigint
  startAmount: bigint
  endAmount: bigint
  recipient?: string
}

export type DecodedAdvancedOrder = {
  parameters: {
    offerer: string
    zone: string
    offer: DecodedOrderItem[]
    consideration: (DecodedOrderItem & { recipient: string })[]
    orderType: number
    startTime: bigint
    endTime: bigint
    zoneHash: string
    salt: bigint
    conduitKey: string
    totalOriginalConsiderationItems: bigint
  }
  numerator: bigint
  denominator: bigint
  signature: string
  extraData: string
}

export type DecodedResolver = {
  orderIndex: bigint
  side: number
  index: bigint
  identifier: bigint
  criteriaProof: string[]
}

export type DecodedFulfillment = {
  offerComponents: { orderIndex: bigint; itemIndex: bigint }[]
  considerationComponents: { orderIndex: bigint; itemIndex: bigint }[]
}

export type DecodedCall = {
  selector: string
  functionName: 'fulfillAdvancedOrder' | 'matchAdvancedOrders'
  orders: DecodedAdvancedOrder[]
  criteriaResolvers: DecodedResolver[]
  fulfillments: DecodedFulfillment[]
  fulfillerConduitKey: string | null
  recipient: string
}

export function sentTransactions(rpc: RpcMock) {
  return rpc.calls
    .filter((call) => call.method === 'eth_sendRawTransaction')
    .map((call) => {
      const raw = call.params[0]
      if (typeof raw !== 'string') {
        throw new Error(
          'eth_sendRawTransaction carried no serialized transaction'
        )
      }
      return parseTransaction(raw as TransactionSerialized)
    })
}

export function expectFulfillmentBody(
  body: FulfillmentRequest | undefined,
  expected: {
    offer: CollectionOfferFixture
    fulfiller: string
    contract: string
    tokenId: string
    units: number
  }
): void {
  expect(body).toEqual({
    offer: {
      hash: expected.offer.order_hash.toLowerCase(),
      chain: expected.offer.chain,
      protocol_address: expected.offer.protocol_address.toLowerCase(),
    },
    fulfiller: { address: expected.fulfiller.toLowerCase() },
    consideration: {
      asset_contract_address: expected.contract.toLowerCase(),
      token_id: expected.tokenId,
    },
    units_to_fill: expected.units,
    include_optional_creator_fees: false,
  })
}

export function decodeFulfillmentCall(
  tx: ReturnType<typeof parseTransaction>,
  calldataSuffix?: string
): DecodedCall {
  const rawData = (tx.data ?? '0x') as `0x${string}`
  let payload = rawData
  if (calldataSuffix !== undefined) {
    const suffixHex = calldataSuffix.slice(2).toLowerCase()
    expect(rawData.toLowerCase().endsWith(suffixHex)).toBe(true)
    payload = rawData.slice(
      0,
      rawData.length - suffixHex.length
    ) as `0x${string}`
  }

  const selector = payload.slice(0, 10).toLowerCase()
  if (selector === FULFILL_SELECTOR.toLowerCase()) {
    const decoded = decodeFunctionData({
      abi: FULFILL_ADVANCED_ABI,
      data: payload,
    })
    if (decoded.functionName !== 'fulfillAdvancedOrder') {
      throw new Error(`unexpected function ${decoded.functionName}`)
    }
    const [advancedOrder, criteriaResolvers, fulfillerConduitKey, recipient] =
      decoded.args as unknown as [
        DecodedAdvancedOrder,
        DecodedResolver[],
        string,
        string,
      ]
    return {
      selector,
      functionName: 'fulfillAdvancedOrder',
      orders: [advancedOrder],
      criteriaResolvers,
      fulfillments: [],
      fulfillerConduitKey,
      recipient,
    }
  }

  if (selector === MATCH_SELECTOR.toLowerCase()) {
    const decoded = decodeFunctionData({
      abi: MATCH_ADVANCED_ORDERS_ABI,
      data: payload,
    })
    if (decoded.functionName !== 'matchAdvancedOrders') {
      throw new Error(`unexpected function ${decoded.functionName}`)
    }
    const [orders, criteriaResolvers, fulfillments, recipient] =
      decoded.args as unknown as [
        DecodedAdvancedOrder[],
        DecodedResolver[],
        DecodedFulfillment[],
        string,
      ]
    return {
      selector,
      functionName: 'matchAdvancedOrders',
      orders,
      criteriaResolvers,
      fulfillments,
      fulfillerConduitKey: null,
      recipient,
    }
  }

  throw new Error(`unexpected fulfillment selector ${selector}`)
}
