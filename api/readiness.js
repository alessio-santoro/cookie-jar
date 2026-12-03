import { getBrowserNetworkReadiness } from '../server/browser-network.js'

function sendJson(response, status, body) {
  response.statusCode = status
  response.end(JSON.stringify(body))
}

export function createReadinessHandler({
  environment = process.env,
  inspectNetwork = getBrowserNetworkReadiness,
} = {}) {
  if (environment === null || typeof environment !== 'object'
    || Array.isArray(environment)) {
    throw new TypeError('environment must be an environment object.')
  }
  if (typeof inspectNetwork !== 'function') {
    throw new TypeError('inspectNetwork must be a function.')
  }

  return function readiness(request, response) {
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

    const checks = inspectNetwork()
    const available = Object.values(checks).every((check) => check === true)
    sendJson(response, available ? 200 : 503, { available, checks })
  }
}

export default createReadinessHandler()
