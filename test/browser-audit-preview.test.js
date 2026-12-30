import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBrowserAuditExecutor } from '../server/browser-audit.js'

const FIXTURE_URL = 'https://cookiejar-audit-fixture.vercel.app/'
const PREVIEW_ENVIRONMENT = {
  VERCEL_ENV: 'preview',
  COOKIEJAR_PREVIEW_FIXTURE_URL: FIXTURE_URL,
}

function createMockBrowser() {
  const decisions = []
  let requestHandler
  let websocketHandler
  let websocketClosed = false
  let currentUrl = FIXTURE_URL
  const page = {
    on() {},
    mainFrame() {
      return {}
    },
    async goto(url) {
      currentUrl = url
      if (requestHandler) {
        await requestHandler({
          request: () => ({ url: () => url }),
          async continue() {
            decisions.push(['continue', url])
          },
          async abort() {
            decisions.push(['abort', url])
          },
        })
      }
      if (requestHandler) {
        for (const blockedUrl of [
          'https://cookiejar-audit-fixture.vercel.app/favicon.ico',
          'https://tracker.example/pixel',
        ]) {
          await requestHandler({
            request: () => ({ url: () => blockedUrl }),
            async continue() {
              decisions.push(['continue', blockedUrl])
            },
            async abort() {
              decisions.push(['abort', blockedUrl])
            },
          })
        }
      }
      if (websocketHandler) {
        websocketHandler({
          close() {
            websocketClosed = true
          },
        })
      }
      return {
        url: () => url,
        status: () => 200,
      }
    },
    url: () => currentUrl,
    async waitForLoadState() {},
    async waitForTimeout() {},
  }
  const context = {
    on() {},
    async route(pattern, handler) {
      assert.equal(pattern, '**/*')
      requestHandler = handler
    },
    async routeWebSocket(pattern, handler) {
      assert.equal(pattern, '**/*')
      websocketHandler = handler
    },
    async newPage() {
      return page
    },
    async cookies() {
      return []
    },
    async close() {},
  }

  return {
    decisions,
    get websocketClosed() {
      return websocketClosed
    },
    browser: {
      async newContext() {
        return context
      },
      async close() {},
    },
  }
}

test('fails closed in preview when the fixture URL is missing or non-canonical', async (context) => {
  for (const environment of [
    { VERCEL_ENV: 'preview' },
    {
      VERCEL_ENV: 'preview',
      COOKIEJAR_PREVIEW_FIXTURE_URL: `${FIXTURE_URL}?token=value`,
    },
    {
      VERCEL_ENV: 'preview',
      COOKIEJAR_PREVIEW_FIXTURE_URL: 'http://cookiejar-audit-fixture.vercel.app/',
    },
  ]) {
    await context.test('rejects invalid fixture configuration', async () => {
      let validationCalls = 0
      const executor = createBrowserAuditExecutor({
        environment,
        validateTarget: async (url) => {
          validationCalls += 1
          return url
        },
        getChromiumPath: async () => '/test/chromium',
        createNetworkBoundary: async () => {
          throw new Error('The network boundary must not start.')
        },
      })

      await assert.rejects(
        executor(FIXTURE_URL),
        { code: 'BROWSER_RUNTIME_UNAVAILABLE', status: 503 },
      )
      assert.equal(validationCalls, 0)
    })
  }
})

test('routes only the exact fixture URL and constrains proxy egress to its origin', async () => {
  const mock = createMockBrowser()
  let networkOptions
  let launchOptions
  const executor = createBrowserAuditExecutor({
    environment: PREVIEW_ENVIRONMENT,
    validateTarget: async (url) => url,
    getChromiumPath: async () => '/test/chromium',
    createNetworkBoundary: async (options) => {
      networkOptions = options
      return {
        executablePath: '/test/isolated-chromium',
        environment: {},
        getRejectedRequests: () => [],
        async close() {},
      }
    },
    launchBrowser: async (options) => {
      launchOptions = options
      return mock.browser
    },
  })

  const report = await executor(FIXTURE_URL)

  assert.equal(report.finalUrl, FIXTURE_URL)
  assert.equal(networkOptions.allowedOrigin, 'https://cookiejar-audit-fixture.vercel.app')
  assert.equal(launchOptions.chromiumSandbox, true)
  assert.equal('args' in launchOptions, false)
  assert.deepEqual(mock.decisions, [
    ['continue', FIXTURE_URL],
    ['abort', 'https://cookiejar-audit-fixture.vercel.app/favicon.ico'],
    ['abort', 'https://tracker.example/pixel'],
  ])
  assert.equal(mock.websocketClosed, true)
  assert.ok(report.warnings.some((warning) => warning.includes('readiness fixture URL')))
})

test('does not apply the fixture restriction outside Vercel preview deployments', async () => {
  const mock = createMockBrowser()
  const requestedUrl = 'https://example.com/'
  const executor = createBrowserAuditExecutor({
    environment: { VERCEL_ENV: 'production' },
    validateTarget: async (url) => url,
    getChromiumPath: async () => '/test/chromium',
    createNetworkBoundary: async (options) => {
      assert.equal(options.allowedOrigin, undefined)
      return {
        executablePath: '/test/isolated-chromium',
        environment: {},
        getRejectedRequests: () => [],
        async close() {},
      }
    },
    launchBrowser: async () => mock.browser,
  })

  const report = await executor(requestedUrl)

  assert.equal(report.requestedUrl, requestedUrl)
  assert.equal(report.finalUrl, requestedUrl)
  assert.deepEqual(mock.decisions, [])
  assert.equal(mock.websocketClosed, false)
})
