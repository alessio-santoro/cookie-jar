import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createReadinessHandler,
} from '../api/readiness.js'
import {
  getBrowserNetworkReadiness,
} from '../server/browser-network.js'

async function invoke(handler, { method = 'GET', body } = {}) {
  const response = {
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value
    },
    end(value) {
      this.body = value
    },
  }
  await handler({ method, body }, response)
  return response
}

test('reports only namespace readiness booleans without exposing tool paths', () => {
  const calls = []
  const checks = getBrowserNetworkReadiness({
    platform: 'linux',
    findCommand: (command) => ({
      unshare: '/usr/bin/unshare',
      ip: '/usr/sbin/ip',
    })[command] ?? null,
    runCommand: (command, args) => {
      calls.push({ command, args })
      return true
    },
  })

  assert.deepEqual(checks, {
    linux: true,
    namespaceTools: true,
    userNetworkNamespace: true,
    loopbackSetup: true,
  })
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[1].args, [
    '--user',
    '--map-root-user',
    '--net',
    '--',
    '/usr/sbin/ip',
    'link',
    'set',
    'lo',
    'up',
  ])
})

test('keeps namespace details unavailable when the required tools are missing', () => {
  const checks = getBrowserNetworkReadiness({
    platform: 'linux',
    findCommand: () => null,
    runCommand: () => {
      throw new Error('Namespace command should not run without tools.')
    },
  })

  assert.deepEqual(checks, {
    linux: true,
    namespaceTools: false,
    userNetworkNamespace: false,
    loopbackSetup: false,
  })
})

test('reports bundled namespace tools separately from denied namespace operations', () => {
  const checks = getBrowserNetworkReadiness({
    platform: 'linux',
    findCommand: () => null,
    namespaceHelper: '/bundle/namespace-helper',
    runCommand: (command, args) => {
      assert.equal(command, '/bundle/namespace-helper')
      assert.deepEqual(args, ['--probe'])
      return {
        status: 1,
        stderr: 'COOKIEJAR_NS_ERROR=network_namespace:1\n',
      }
    },
  })

  assert.deepEqual(checks, {
    linux: true,
    namespaceTools: true,
    userNetworkNamespace: false,
    loopbackSetup: false,
  })
})

test('does not report bundled tools available when the helper cannot execute', () => {
  const checks = getBrowserNetworkReadiness({
    platform: 'linux',
    findCommand: () => null,
    namespaceHelper: '/bundle/namespace-helper',
    runCommand: () => ({
      error: Object.assign(new Error('Exec format error'), { code: 'ENOEXEC' }),
      status: null,
      stderr: '',
    }),
  })

  assert.deepEqual(checks, {
    linux: true,
    namespaceTools: false,
    userNetworkNamespace: false,
    loopbackSetup: false,
  })
})

test('reports loopback failure after successful namespace creation', () => {
  const checks = getBrowserNetworkReadiness({
    platform: 'linux',
    findCommand: () => null,
    namespaceHelper: '/bundle/namespace-helper',
    runCommand: () => ({
      status: 1,
      stderr: 'COOKIEJAR_NS_ERROR=loopback_setup:1\n',
    }),
  })

  assert.deepEqual(checks, {
    linux: true,
    namespaceTools: true,
    userNetworkNamespace: true,
    loopbackSetup: false,
  })
})

test('fails readiness if the isolated namespace has an external interface or route', () => {
  const checks = getBrowserNetworkReadiness({
    platform: 'linux',
    findCommand: () => null,
    namespaceHelper: '/bundle/namespace-helper',
    runCommand: () => ({
      status: 1,
      stderr: 'COOKIEJAR_NS_ERROR=interfaces:101\n',
    }),
  })

  assert.deepEqual(checks, {
    linux: true,
    namespaceTools: true,
    userNetworkNamespace: false,
    loopbackSetup: true,
  })
})

test('serves readiness only in a Vercel preview and returns no environment details', async () => {
  let inspections = 0
  const handler = createReadinessHandler({
    environment: { VERCEL: '1', VERCEL_ENV: 'preview' },
    inspectNetwork: () => {
      inspections += 1
      return { linux: true, namespaceTools: true, userNetworkNamespace: true, loopbackSetup: true }
    },
    inspectBrowser: async () => ({
      chromiumSandboxActive: true,
      sandboxDisablingFlagsAbsent: true,
      browserSecurityFlagsAbsent: true,
    }),
    inspectProxy: async () => ({
      fixtureRequestAllowed: true,
      redirectRevalidated: true,
      offFixtureBlocked: true,
      webSocketBlocked: true,
      privateDnsBlocked: true,
      connectPolicyEnforced: true,
      nonDefaultPortBlocked: true,
    }),
  })
  const response = await invoke(handler)

  assert.equal(response.statusCode, 200)
  assert.equal(response.headers['Cache-Control'], 'no-store')
  assert.deepEqual(JSON.parse(response.body), {
    available: true,
    checks: {
      linux: true,
      namespaceTools: true,
      userNetworkNamespace: true,
      loopbackSetup: true,
      chromiumSandboxActive: true,
      sandboxDisablingFlagsAbsent: true,
      browserSecurityFlagsAbsent: true,
      fixtureRequestAllowed: true,
      redirectRevalidated: true,
      offFixtureBlocked: true,
      webSocketBlocked: true,
      privateDnsBlocked: true,
      connectPolicyEnforced: true,
      nonDefaultPortBlocked: true,
    },
  })
  assert.doesNotMatch(response.body, /\/usr\/|VERCEL/)
  assert.equal(inspections, 1)
})

test('does not inspect or run readiness outside a protected Vercel preview', async () => {
  const handler = createReadinessHandler({
    environment: { VERCEL: '1', VERCEL_ENV: 'production' },
    inspectNetwork: () => {
      throw new Error('Readiness must not run outside preview.')
    },
  })
  const response = await invoke(handler)

  assert.equal(response.statusCode, 404)
  assert.deepEqual(JSON.parse(response.body), { error: 'Not found.' })
})

test('does not run the browser probe when namespace readiness fails', async () => {
  let browserInspections = 0
  const handler = createReadinessHandler({
    environment: { VERCEL: '1', VERCEL_ENV: 'preview' },
    inspectNetwork: () => ({
      linux: true,
      namespaceTools: true,
      userNetworkNamespace: false,
      loopbackSetup: false,
    }),
    inspectBrowser: async () => {
      browserInspections += 1
      return {
        chromiumSandboxActive: true,
        sandboxDisablingFlagsAbsent: true,
        browserSecurityFlagsAbsent: true,
      }
    },
    inspectProxy: async () => ({
      fixtureRequestAllowed: true,
      redirectRevalidated: true,
      offFixtureBlocked: true,
      webSocketBlocked: true,
      privateDnsBlocked: true,
      connectPolicyEnforced: true,
      nonDefaultPortBlocked: true,
    }),
  })
  const response = await invoke(handler)

  assert.equal(response.statusCode, 503)
  assert.deepEqual(JSON.parse(response.body), {
    available: false,
    checks: {
      linux: true,
      namespaceTools: true,
      userNetworkNamespace: false,
      loopbackSetup: false,
      chromiumSandboxActive: false,
      sandboxDisablingFlagsAbsent: false,
      browserSecurityFlagsAbsent: false,
      fixtureRequestAllowed: false,
      redirectRevalidated: false,
      offFixtureBlocked: false,
      webSocketBlocked: false,
      privateDnsBlocked: false,
      connectPolicyEnforced: false,
      nonDefaultPortBlocked: false,
    },
  })
  assert.equal(browserInspections, 0)
})

test('does not accept an audit request through the readiness endpoint', async () => {
  let inspections = 0
  const handler = createReadinessHandler({
    environment: { VERCEL: '1', VERCEL_ENV: 'preview' },
    inspectNetwork: () => {
      inspections += 1
      return { linux: true }
    },
    inspectBrowser: async () => {
      throw new Error('Browser inspection must not run for a non-GET request.')
    },
  })
  const response = await invoke(handler, {
    method: 'POST',
    body: { url: 'https://example.com/' },
  })

  assert.equal(response.statusCode, 405)
  assert.equal(response.headers.Allow, 'GET')
  assert.equal(inspections, 0)
})
