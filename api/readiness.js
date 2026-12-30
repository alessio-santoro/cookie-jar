import { getBrowserNetworkReadiness } from '../server/browser-network.js'
import { inspectBrowserSandbox } from '../server/browser-sandbox-readiness.js'
import { inspectDestinationProxyPolicy } from '../server/destination-proxy-readiness.js'

const PROXY_CHECK_NAMES = Object.freeze([
  'fixtureRequestAllowed',
  'redirectRevalidated',
  'offFixtureBlocked',
  'webSocketBlocked',
  'privateDnsBlocked',
  'connectPolicyEnforced',
  'nonDefaultPortBlocked',
])

const FAILED_PROXY_CHECKS = Object.freeze(
  Object.fromEntries(PROXY_CHECK_NAMES.map((name) => [name, false])),
)

function sendJson(response, status, body) {
  response.statusCode = status
  response.end(JSON.stringify(body))
}

export function createReadinessHandler({
  environment = process.env,
  inspectNetwork = getBrowserNetworkReadiness,
  inspectBrowser = inspectBrowserSandbox,
  inspectProxy = inspectDestinationProxyPolicy,
} = {}) {
  if (environment === null || typeof environment !== 'object'
    || Array.isArray(environment)) {
    throw new TypeError('environment must be an environment object.')
  }
  if (typeof inspectNetwork !== 'function') {
    throw new TypeError('inspectNetwork must be a function.')
  }
  if (typeof inspectBrowser !== 'function') {
    throw new TypeError('inspectBrowser must be a function.')
  }
  if (typeof inspectProxy !== 'function') {
    throw new TypeError('inspectProxy must be a function.')
  }

  return async function readiness(request, response) {
    response.setHeader('Content-Type', 'application/json; charset=utf-8')
    response.setHeader('Cache-Control', 'no-store')

    if (environment.VERCEL !== '1' || environment.VERCEL_ENV !== 'preview') {
      sendJson(response, 404, { error: 'Not found.' })
      return
    }

    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET')
      sendJson(response, 405, { error: 'Use GET to check preview readiness.' })
      return
    }

    const networkChecks = inspectNetwork()
    const checks = {
      ...networkChecks,
      chromiumSandboxActive: false,
      sandboxDisablingFlagsAbsent: false,
      browserSecurityFlagsAbsent: false,
      ...FAILED_PROXY_CHECKS,
    }
    if (!Object.values(networkChecks).every((check) => check === true)) {
      sendJson(response, 503, { available: false, checks })
      return
    }

    const proxyChecks = await inspectProxy()
    if (proxyChecks === null || typeof proxyChecks !== 'object'
      || Array.isArray(proxyChecks)
      || PROXY_CHECK_NAMES.some((name) => typeof proxyChecks[name] !== 'boolean')) {
      throw new TypeError('inspectProxy must return the fixed proxy readiness booleans.')
    }
    for (const name of PROXY_CHECK_NAMES) checks[name] = proxyChecks[name]

    const browserChecks = await inspectBrowser()
    if (browserChecks === null || typeof browserChecks !== 'object'
      || Array.isArray(browserChecks)
      || typeof browserChecks.chromiumSandboxActive !== 'boolean'
      || typeof browserChecks.sandboxDisablingFlagsAbsent !== 'boolean'
      || typeof browserChecks.browserSecurityFlagsAbsent !== 'boolean') {
      throw new TypeError('inspectBrowser must return the browser readiness booleans.')
    }
    Object.assign(checks, browserChecks)
    const available = Object.values(checks).every((check) => check === true)
    sendJson(response, available ? 200 : 503, { available, checks })
  }
}

export default createReadinessHandler()
