import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inspectDestinationProxyPolicy } from '../server/destination-proxy-readiness.js'

test('verifies fixed proxy, redirect, DNS, CONNECT, WebSocket, and port cases', async () => {
  const checks = await inspectDestinationProxyPolicy({ logFailure() {} })

  assert.deepEqual(checks, {
    fixtureRequestAllowed: true,
    redirectRevalidated: true,
    offFixtureBlocked: true,
    webSocketBlocked: true,
    privateDnsBlocked: true,
    connectPolicyEnforced: true,
    nonDefaultPortBlocked: true,
  })
})
