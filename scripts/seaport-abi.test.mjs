import assert from 'node:assert/strict'
import test from 'node:test'
import { toFunctionSelector } from 'viem'
import {
  CONDUIT_CONTROLLER_ABI,
  FULFILL_ADVANCED_ABI,
  MATCH_ADVANCED_ORDERS_ABI,
  SEAPORT_INFORMATION_ABI,
} from '../src/lib/opensea/seaport-abi.ts'

// Canonical 4-byte selectors from Seaport ConsiderationInterface and
// ConduitControllerInterface. Pinning them here stops an offline edit from
// introducing a non-existent selector that mocked RPC tests would mirror.
test('Seaport and ConduitController ABIs match canonical on-chain selectors', () => {
  assert.equal(toFunctionSelector(SEAPORT_INFORMATION_ABI[0]), '0xf47b7740')
  assert.equal(toFunctionSelector(CONDUIT_CONTROLLER_ABI[0]), '0x6e9bfd9f')
  assert.equal(toFunctionSelector(FULFILL_ADVANCED_ABI[0]), '0xe7acab24')
  assert.equal(toFunctionSelector(MATCH_ADVANCED_ORDERS_ABI[0]), '0xf2d12b12')
})
