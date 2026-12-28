// Loaded directly by Node (scripts/check-seaport-abi.mjs and npm run test:release)
// without a bundler or the `@/` alias; keep runtime imports limited to bare packages.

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

export const SEAPORT_INFORMATION_ABI = [
  {
    type: 'function',
    name: 'information',
    stateMutability: 'view',
    inputs: [],
    outputs: [
      { internalType: 'string', name: 'version', type: 'string' },
      { internalType: 'bytes32', name: 'domainSeparator', type: 'bytes32' },
      { internalType: 'address', name: 'conduitController', type: 'address' },
    ],
  },
] as const

export const CONDUIT_CONTROLLER_ABI = [
  {
    type: 'function',
    name: 'getConduit',
    stateMutability: 'view',
    inputs: [{ internalType: 'bytes32', name: 'conduitKey', type: 'bytes32' }],
    outputs: [
      { internalType: 'address', name: 'conduit', type: 'address' },
      { internalType: 'bool', name: 'exists', type: 'bool' },
    ],
  },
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
