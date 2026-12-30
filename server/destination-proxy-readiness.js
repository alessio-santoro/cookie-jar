import { mkdtemp, rm } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import { connect as connectTcp } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDestinationProxy } from './destination-proxy.js'

const PUBLIC_TEST_ADDRESS = '93.184.216.34'
const PRIVATE_TEST_ADDRESS = '127.0.0.1'

const FAILED_CHECKS = Object.freeze({
  fixtureRequestAllowed: false,
  redirectRevalidated: false,
  offFixtureBlocked: false,
  webSocketBlocked: false,
  privateDnsBlocked: false,
  connectPolicyEnforced: false,
  nonDefaultPortBlocked: false,
})

function responseStatus(response) {
  return Number(response.match(/^HTTP\/1\.\d (\d{3})/m)?.[1] ?? 0)
}

function requestProxy(socketPath, requestText, { waitForHeader = false } = {}) {
  return new Promise((resolve, reject) => {
    const socket = connectTcp(socketPath)
    const chunks = []
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      resolve({
        response: Buffer.concat(chunks).toString('latin1'),
        socket,
      })
    }

    socket.once('error', reject)
    socket.on('data', (chunk) => {
      chunks.push(chunk)
      if (waitForHeader
        && Buffer.concat(chunks).toString('latin1').includes('\r\n\r\n')) {
        finish()
      }
    })
    socket.once('end', finish)
    socket.once('close', finish)
    socket.write(requestText)
  })
}

function closeHttpServer(server, sockets) {
  if (!server.listening) return Promise.resolve()
  server.closeAllConnections()
  for (const socket of sockets) socket.destroy()
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  })
}

export async function inspectDestinationProxyPolicy({
  createProxy = createDestinationProxy,
  connect = connectTcp,
  resolveHost,
  logFailure = (code) => process.stderr.write(`${JSON.stringify({ code })}\n`),
} = {}) {
  if (typeof createProxy !== 'function'
    || typeof connect !== 'function'
    || (resolveHost !== undefined && typeof resolveHost !== 'function')
    || typeof logFailure !== 'function') {
    throw new TypeError('Destination proxy probe dependencies are invalid.')
  }

  const directory = await mkdtemp(join(tmpdir(), 'cookiejar-proxy-readiness-'))
  const serverSockets = new Set()
  const origin = createHttpServer((request, response) => {
    if (request.url === '/redirect') {
      response.writeHead(302, { Location: 'http://redirect.test/next' }).end()
      return
    }
    response.writeHead(200, {
      'Content-Type': 'text/plain',
      Connection: 'close',
    }).end('fixed proxy fixture')
  })
  origin.on('connection', (socket) => {
    serverSockets.add(socket)
    socket.once('close', () => serverSockets.delete(socket))
  })

  let proxy
  let restrictedProxy
  try {
    await new Promise((resolve, reject) => {
      origin.once('error', reject)
      origin.listen(0, '127.0.0.1', resolve)
    })
    const proxyPath = join(directory, 'proxy.sock')
    let redirectResolutions = 0
    const connections = []
    const resolveFixedHost = resolveHost ?? (async (hostname) => {
      if (hostname === 'redirect.test') {
        redirectResolutions += 1
        return [{
          address: redirectResolutions === 1
            ? PUBLIC_TEST_ADDRESS
            : PRIVATE_TEST_ADDRESS,
          family: 4,
        }]
      }
      if (hostname === 'private.test') {
        return [{ address: PRIVATE_TEST_ADDRESS, family: 4 }]
      }
      return [{ address: PUBLIC_TEST_ADDRESS, family: 4 }]
    })
    proxy = await createProxy({
      socketPath: proxyPath,
      resolveHost: resolveFixedHost,
      connect: (options) => {
        connections.push(options)
        return connect({ host: '127.0.0.1', port: origin.address().port })
      },
    })

    const fixtureResponse = await requestProxy(
      proxyPath,
      'GET http://fixture.test/ HTTP/1.1\r\n'
        + 'Host: fixture.test\r\nConnection: close\r\n\r\n',
    )
    const fixtureRequestAllowed = responseStatus(fixtureResponse.response) === 200

    const redirect = await requestProxy(
      proxyPath,
      'GET http://redirect.test/redirect HTTP/1.1\r\n'
        + 'Host: redirect.test\r\nConnection: close\r\n\r\n',
    )
    const redirectedRequest = await requestProxy(
      proxyPath,
      'GET http://redirect.test/next HTTP/1.1\r\n'
        + 'Host: redirect.test\r\nConnection: close\r\n\r\n',
    )
    const redirectRevalidated = responseStatus(redirect.response) === 302
      && responseStatus(redirectedRequest.response) === 403
      && redirectResolutions === 2
      && connections.length === 2

    const privateDns = await requestProxy(
      proxyPath,
      'GET http://private.test/ HTTP/1.1\r\n'
        + 'Host: private.test\r\nConnection: close\r\n\r\n',
    )
    const privateDnsBlocked = responseStatus(privateDns.response) === 403
      && connections.length === 2

    const allowedConnect = await requestProxy(
      proxyPath,
      'CONNECT fixture.test:443 HTTP/1.1\r\nHost: fixture.test:443\r\n\r\n',
      { waitForHeader: true },
    )
    const connectAllowed = responseStatus(allowedConnect.response) === 200
    allowedConnect.socket.destroy()

    const httpPort = await requestProxy(
      proxyPath,
      'GET http://fixture.test:8080/ HTTP/1.1\r\n'
        + 'Host: fixture.test:8080\r\nConnection: close\r\n\r\n',
    )
    const connectPort = await requestProxy(
      proxyPath,
      'CONNECT fixture.test:8443 HTTP/1.1\r\nHost: fixture.test:8443\r\n\r\n',
    )
    const nonDefaultPortBlocked = responseStatus(httpPort.response) === 400
      && responseStatus(connectPort.response) === 400
      && connections.length === 3

    const restrictedPath = join(directory, 'restricted-proxy.sock')
    let restrictedResolutions = 0
    const restrictedConnections = []
    restrictedProxy = await createProxy({
      socketPath: restrictedPath,
      allowedOrigin: 'https://fixture.test',
      resolveHost: async () => {
        restrictedResolutions += 1
        return [{ address: PUBLIC_TEST_ADDRESS, family: 4 }]
      },
      connect: (options) => {
        restrictedConnections.push(options)
        return connect({ host: '127.0.0.1', port: origin.address().port })
      },
    })

    const offFixture = await requestProxy(
      restrictedPath,
      'GET http://tracker.test/ HTTP/1.1\r\n'
        + 'Host: tracker.test\r\nConnection: close\r\n\r\n',
    )
    const offFixtureConnect = await requestProxy(
      restrictedPath,
      'CONNECT tracker.test:443 HTTP/1.1\r\nHost: tracker.test:443\r\n\r\n',
    )
    const offFixtureBlocked = responseStatus(offFixture.response) === 403
      && responseStatus(offFixtureConnect.response) === 403
      && restrictedResolutions === 0
      && restrictedConnections.length === 0

    const webSocket = await requestProxy(
      restrictedPath,
      'GET wss://tracker.test/socket HTTP/1.1\r\n'
        + 'Host: tracker.test\r\n'
        + 'Connection: Upgrade\r\n'
        + 'Upgrade: websocket\r\n\r\n',
    )
    const webSocketBlocked = responseStatus(webSocket.response) === 403
      && restrictedResolutions === 0
      && restrictedConnections.length === 0

    return {
      fixtureRequestAllowed,
      redirectRevalidated,
      offFixtureBlocked,
      webSocketBlocked,
      privateDnsBlocked,
      connectPolicyEnforced: connectAllowed && offFixtureBlocked,
      nonDefaultPortBlocked,
    }
  } catch {
    logFailure('DESTINATION_PROXY_PROBE_FAILED')
    return { ...FAILED_CHECKS }
  } finally {
    try {
      await restrictedProxy?.close()
    } finally {
      try {
        await proxy?.close()
      } finally {
        try {
          await closeHttpServer(origin, serverSockets)
        } finally {
          await rm(directory, { recursive: true, force: true })
        }
      }
    }
  }
}
