import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  BROWSER_SECURITY_RELAXING_FLAGS,
} from '../server/chromium-arguments.js'
import { inspectBrowserSandbox } from '../server/browser-sandbox-readiness.js'

const FIXTURE_URL = 'https://cookiejar-audit-fixture.vercel.app/'
const ENVIRONMENT = {
  VERCEL_ENV: 'preview',
  COOKIEJAR_PREVIEW_FIXTURE_URL: FIXTURE_URL,
}

function createMockBrowser({
  argumentsList = ['--headless'],
  processInfo = [
    { type: 'browser', id: 10 },
    { type: 'renderer', id: 11 },
  ],
} = {}) {
  const visited = []
  return {
    visited,
    browser: {
      async newBrowserCDPSession() {
        return {
          async send(method) {
            if (method === 'Browser.getBrowserCommandLine') {
              return { arguments: argumentsList }
            }
            assert.equal(method, 'SystemInfo.getProcessInfo')
            return { processInfo }
          },
          async detach() {},
        }
      },
      async newContext() {
        return {
          async newPage() {
            return {
              async evaluate() {
                visited.push('about:blank')
              },
            }
          },
          async close() {},
        }
      },
      async close() {},
    },
  }
}

test('reports sanitized kernel and flag checks through the fixture-constrained boundary', async () => {
  const mock = createMockBrowser()
  let networkOptions
  let launchOptions
  const inspectedProcessIds = []
  const checks = await inspectBrowserSandbox({
    environment: ENVIRONMENT,
    getChromiumPath: async () => '/test/chromium',
    createNetworkBoundary: async (options) => {
      networkOptions = options
      return {
        executablePath: '/test/isolated-chromium',
        environment: {},
        async close() {},
      }
    },
    launchBrowser: async (options) => {
      launchOptions = options
      return mock.browser
    },
    readProcessStatus: async (processId) => {
      inspectedProcessIds.push(processId)
      return { seccomp: 2, noNewPrivs: 1 }
    },
  })

  assert.deepEqual(checks, {
    chromiumSandboxActive: true,
    sandboxDisablingFlagsAbsent: true,
    browserSecurityFlagsAbsent: true,
  })
  assert.equal(networkOptions.allowedOrigin, 'https://cookiejar-audit-fixture.vercel.app')
  assert.equal(launchOptions.chromiumSandbox, true)
  assert.deepEqual(launchOptions.args, ['--enable-automation'])
  assert.deepEqual(mock.visited, ['about:blank'])
  assert.deepEqual(inspectedProcessIds, [11])
})

test('fails checks when Chromium is single-process or reports relaxed security flags', async () => {
  const mock = createMockBrowser({
    argumentsList: ['--headless', '--single-process', ...BROWSER_SECURITY_RELAXING_FLAGS],
    processInfo: [
      { type: 'browser', id: 10 },
      { type: 'renderer', id: 10 },
    ],
  })
  const checks = await inspectBrowserSandbox({
    environment: ENVIRONMENT,
    getChromiumPath: async () => '/test/chromium',
    createNetworkBoundary: async () => ({
      executablePath: '/test/isolated-chromium',
      environment: {},
      async close() {},
    }),
    launchBrowser: async () => mock.browser,
  })

  assert.deepEqual(checks, {
    chromiumSandboxActive: false,
    sandboxDisablingFlagsAbsent: false,
    browserSecurityFlagsAbsent: false,
  })
})

test('requires Linux seccomp and no-new-privileges on a separate renderer', async () => {
  const mock = createMockBrowser()
  const checks = await inspectBrowserSandbox({
    environment: ENVIRONMENT,
    getChromiumPath: async () => '/test/chromium',
    createNetworkBoundary: async () => ({
      executablePath: '/test/isolated-chromium',
      environment: {},
      async close() {},
    }),
    launchBrowser: async () => mock.browser,
    readProcessStatus: async () => ({ seccomp: 0, noNewPrivs: 0 }),
  })

  assert.deepEqual(checks, {
    chromiumSandboxActive: false,
    sandboxDisablingFlagsAbsent: true,
    browserSecurityFlagsAbsent: true,
  })
})

test('does not start the browser when the preview fixture is invalid', async () => {
  let boundaryCalls = 0
  const checks = await inspectBrowserSandbox({
    environment: { VERCEL_ENV: 'preview' },
    logFailure() {},
    createNetworkBoundary: async () => {
      boundaryCalls += 1
      throw new Error('The browser boundary must not start.')
    },
  })

  assert.deepEqual(checks, {
    chromiumSandboxActive: false,
    sandboxDisablingFlagsAbsent: false,
    browserSecurityFlagsAbsent: false,
  })
  assert.equal(boundaryCalls, 0)
})
