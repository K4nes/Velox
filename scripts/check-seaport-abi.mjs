import { createPublicClient, http, toFunctionSelector } from 'viem'
import { chains } from '../src/config/chains.ts'
import { SEAPORT_VERSIONS } from '../src/lib/opensea/seaport.ts'
import {
  CONDUIT_CONTROLLER_ABI,
  FULFILL_ADVANCED_ABI,
  MATCH_ADVANCED_ORDERS_ABI,
  SEAPORT_INFORMATION_ABI,
} from '../src/lib/opensea/seaport-abi.ts'

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000'
const OPENSEA_CONDUIT_KEY =
  '0x0000007b02230091a7ed01230072f7006a004d60a8d4e71d599b8104250f0000'

const SEAPORT_FUNCTIONS = [
  SEAPORT_INFORMATION_ABI[0],
  FULFILL_ADVANCED_ABI[0],
  MATCH_ADVANCED_ORDERS_ABI[0],
]
const CONDUIT_CONTROLLER_FUNCTIONS = [CONDUIT_CONTROLLER_ABI[0]]

function assertSelectorsInBytecode(code, functions, label) {
  if (!code || code === '0x') {
    throw new Error(`${label} has no deployed bytecode`)
  }
  const lowered = code.toLowerCase()
  for (const fn of functions) {
    const selector = toFunctionSelector(fn).slice(2).toLowerCase()
    if (!lowered.includes(selector)) {
      throw new Error(
        `${label} bytecode is missing ${fn.name} (0x${selector})`
      )
    }
  }
}

async function verifyDeployment(client, chainSlug, address, expectedVersion) {
  const label = `${chainSlug} Seaport ${expectedVersion} (${address})`
  const code = await client.getCode({ address })
  if (!code || code === '0x') {
    if (expectedVersion === '1.6') {
      throw new Error(`${label} has no deployed bytecode`)
    }
    return null
  }

  assertSelectorsInBytecode(code, SEAPORT_FUNCTIONS, label)

  const [version, , controller] = await client.readContract({
    address,
    abi: SEAPORT_INFORMATION_ABI,
    functionName: 'information',
  })

  if (version !== expectedVersion) {
    throw new Error(
      `${label} information() returned version ${version}, expected ${expectedVersion}`
    )
  }
  if (controller.toLowerCase() === ZERO_ADDRESS) {
    throw new Error(`${label} information() returned the zero controller`)
  }

  const controllerCode = await client.getCode({ address: controller })
  assertSelectorsInBytecode(
    controllerCode,
    CONDUIT_CONTROLLER_FUNCTIONS,
    `${chainSlug} ConduitController (${controller})`
  )

  const [conduit, exists] = await client.readContract({
    address: controller,
    abi: CONDUIT_CONTROLLER_ABI,
    functionName: 'getConduit',
    args: [OPENSEA_CONDUIT_KEY],
  })

  if (typeof exists !== 'boolean' || conduit.toLowerCase() === ZERO_ADDRESS) {
    throw new Error(`${label} getConduit() returned an invalid response`)
  }

  return `${chainSlug}: Seaport ${version} -> controller ${controller} -> getConduit ok (exists=${String(exists)})`
}

const deployments = Object.entries(SEAPORT_VERSIONS)
const failures = []

const results = await Promise.all(
  chains.map(async (chain) => {
    const client = createPublicClient({ transport: http(chain.rpcUrl) })
    const lines = []
    for (const [address, expectedVersion] of deployments) {
      try {
        const line = await verifyDeployment(
          client,
          chain.slug,
          address,
          expectedVersion
        )
        if (line !== null) lines.push(line)
      } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error))
      }
    }
    return lines
  })
)

for (const line of results.flat()) {
  console.log(line)
}

if (failures.length > 0) {
  for (const failure of failures) {
    console.error(`FAIL: ${failure}`)
  }
  process.exit(1)
}
