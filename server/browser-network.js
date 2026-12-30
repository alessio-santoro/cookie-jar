import { execFileSync, spawnSync } from 'node:child_process'
import { accessSync, constants as fsConstants } from 'node:fs'
import { chmod, lstat, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { connect } from 'node:net'
import { constants as osConstants, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDestinationProxy } from './destination-proxy.js'

const SERVER_DIRECTORY = dirname(fileURLToPath(import.meta.url))
const BRIDGE_PATH = join(SERVER_DIRECTORY, 'browser-network-bridge.js')
const LAUNCHER_PATH = join(SERVER_DIRECTORY, 'browser-network-launcher.js')
const NAMESPACE_HELPER_PATH = join(SERVER_DIRECTORY, 'namespace-helper')

export class BrowserNetworkBoundaryError extends Error {
  constructor() {
    super('Live website checks are unavailable because isolated networking is not ready.')
    this.name = 'BrowserNetworkBoundaryError'
    this.code = 'BROWSER_NETWORK_UNAVAILABLE'
    this.status = 503
  }
}

function commandPath(command) {
  try {
    return execFileSync('which', [command], { encoding: 'utf8' }).trim()
  } catch {
    return null
  }
}

function runNamespaceCommand(command, args) {
  return spawnSync(command, args, {
    encoding: 'utf8',
    timeout: 5000,
  })
}

function isExecutable(path) {
  try {
    accessSync(path, fsConstants.X_OK)
    return true
  } catch {
    return false
  }
}

function commandSucceeded(result) {
  if (typeof result === 'boolean') return result
  return !result.error && result.status === 0
}

function commandCouldNotStart(result) {
  if (typeof result === 'boolean') return false
  return Boolean(result.error)
}

function namespaceFailureStage(result) {
  if (typeof result === 'boolean') return null
  return result.stderr?.match(/COOKIEJAR_NS_ERROR=([a-z_]+):\d+/)?.[1] ?? null
}

function namespaceProbeDiagnostics(result) {
  if (typeof result === 'boolean') {
    return {
      exitCode: result ? 0 : 1,
      stage: null,
      errno: null,
      spawnError: null,
    }
  }
  const marker = result.stderr?.match(/COOKIEJAR_NS_ERROR=([a-z_]+):(\d+)/)
  const errno = marker ? Number(marker[2]) : null
  const errnoName = errno === null
    ? null
    : Object.entries(osConstants.errno)
      .find(([, value]) => Math.abs(value) === errno)?.[0] ?? 'UNKNOWN'
  const spawnError = result.error?.code

  return {
    exitCode: result.status,
    stage: marker?.[1] ?? null,
    errno: errnoName,
    spawnError: typeof spawnError === 'string' && /^[A-Z0-9_]+$/.test(spawnError)
      ? spawnError
      : null,
  }
}

function shellQuote(value) {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

function inspectNetworkRequirements({
  platform = process.platform,
  findCommand = commandPath,
  runCommand = runNamespaceCommand,
  namespaceHelper = findCommand === commandPath && isExecutable(NAMESPACE_HELPER_PATH)
    ? NAMESPACE_HELPER_PATH
    : null,
} = {}) {
  const checks = {
    linux: platform === 'linux',
    namespaceTools: false,
    userNetworkNamespace: false,
    loopbackSetup: false,
  }
  if (!checks.linux) return { checks }

  const unsharePath = namespaceHelper ?? findCommand('unshare')
  const loopbackPath = namespaceHelper
    ?? findCommand('ip')
    ?? findCommand('busybox')
  if (!unsharePath || !loopbackPath) return { checks }

  const bundledHelper = Boolean(namespaceHelper && unsharePath === namespaceHelper)
  const loopbackArgs = bundledHelper
    ? ['--loopback']
    : loopbackPath.endsWith('/busybox')
      ? ['ifconfig', 'lo', 'up']
      : ['link', 'set', 'lo', 'up']
  if (bundledHelper) {
    const result = runCommand(unsharePath, ['--probe'])
    checks.namespaceTools = !commandCouldNotStart(result)
    const succeeded = commandSucceeded(result)
    const failureStage = namespaceFailureStage(result)
    checks.userNetworkNamespace = succeeded
      || ['loopback_socket', 'loopback_flags', 'loopback_setup']
        .includes(failureStage)
    checks.loopbackSetup = succeeded
      || ['interfaces', 'routes'].includes(failureStage)
    return {
      checks,
      unsharePath,
      loopbackPath,
      loopbackArgs,
      bundledHelper,
      namespaceProbe: namespaceProbeDiagnostics(result),
    }
  }

  const namespaceArgs = [
    '--user',
    '--map-root-user',
    '--net',
  ]
  checks.namespaceTools = true
  checks.userNetworkNamespace = commandSucceeded(runCommand(unsharePath, [
    ...namespaceArgs,
    '--',
    '/usr/bin/true',
  ]))
  if (checks.userNetworkNamespace) {
    checks.loopbackSetup = commandSucceeded(runCommand(unsharePath, [
      ...namespaceArgs,
      '--',
      loopbackPath,
      ...loopbackArgs,
    ]))
  }

  return {
    checks,
    unsharePath,
    loopbackPath,
    loopbackArgs,
    bundledHelper,
  }
}

export function getBrowserNetworkReadiness(options) {
  const requirements = inspectNetworkRequirements(options)
  if (process.env.VERCEL === '1'
    && process.env.VERCEL_ENV === 'preview'
    && requirements.namespaceProbe
    && !Object.values(requirements.checks).every(Boolean)) {
    process.stderr.write(`${JSON.stringify({
      code: 'NAMESPACE_READINESS_PROBE_FAILED',
      ...requirements.namespaceProbe,
    })}\n`)
  }
  return requirements.checks
}

function assertLinuxRequirements() {
  const requirements = inspectNetworkRequirements()
  if (!Object.values(requirements.checks).every(Boolean)) {
    throw new BrowserNetworkBoundaryError()
  }

  return {
    unsharePath: requirements.unsharePath,
    loopbackPath: requirements.loopbackPath,
    loopbackArgs: requirements.loopbackArgs,
    bundledHelper: requirements.bundledHelper,
  }
}

async function stopBridge(controlSocketPath) {
  try {
    await lstat(controlSocketPath)
  } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }

  await new Promise((resolvePromise, reject) => {
    const socket = connect(controlSocketPath)
    socket.once('error', (error) => {
      if (error.code === 'ENOENT' || error.code === 'ECONNREFUSED') {
        resolvePromise()
      } else {
        reject(error)
      }
    })
    socket.once('connect', () => socket.end('STOP', resolvePromise))
  })
}

export async function createBrowserNetworkBoundary({
  chromiumPath,
  environment = {},
  allowedOrigin,
} = {}) {
  if (typeof chromiumPath !== 'string' || chromiumPath.length === 0) {
    throw new TypeError('chromiumPath must be a non-empty executable path.')
  }
  if (environment === null || typeof environment !== 'object'
    || Array.isArray(environment)) {
    throw new TypeError('environment must be an environment object.')
  }

  const {
    unsharePath,
    loopbackPath,
    loopbackArgs,
    bundledHelper,
  } = assertLinuxRequirements()
  const directory = await mkdtemp(join(tmpdir(), 'cookiejar-browser-network-'))
  const proxySocketPath = join(directory, 'egress.sock')
  const controlSocketPath = join(directory, 'bridge-control.sock')
  const wrapperPath = join(directory, 'chromium-isolated')
  const rejectedRequests = []
  let proxy

  try {
    proxy = await createDestinationProxy({
      socketPath: proxySocketPath,
      allowedOrigin,
      onRejected: (rejection) => rejectedRequests.push(rejection),
      onSocketError: environment.VERCEL === '1'
        && environment.VERCEL_ENV === 'preview'
        ? ({ source, code }) => {
            process.stderr.write(`${JSON.stringify({
              code: `PROXY_${source}_${code}`,
            })}\n`)
          }
        : undefined,
    })
    const namespaceCommand = bundledHelper
      ? `${shellQuote(unsharePath)} --network --`
      : `${shellQuote(unsharePath)} --user --map-root-user --net --`
    const script = [
      '#!/bin/sh',
      `exec ${namespaceCommand} ${shellQuote(process.execPath)} ${shellQuote(LAUNCHER_PATH)} "$@"`,
      '',
    ].join('\n')
    await writeFile(wrapperPath, script, { mode: 0o700 })
    await chmod(wrapperPath, 0o700)

    return {
      executablePath: wrapperPath,
      environment: {
        ...environment,
        COOKIEJAR_BROWSER_PATH: resolve(chromiumPath),
        COOKIEJAR_BRIDGE_PATH: BRIDGE_PATH,
        COOKIEJAR_EGRESS_SOCKET: proxySocketPath,
        COOKIEJAR_BRIDGE_CONTROL: controlSocketPath,
        COOKIEJAR_LOOPBACK_TOOL: loopbackPath,
        COOKIEJAR_LOOPBACK_ARGS: JSON.stringify(loopbackArgs),
        COOKIEJAR_UNSHARE_PATH: unsharePath,
        COOKIEJAR_BROWSER_NAMESPACE_ARGS: JSON.stringify(
          bundledHelper ? ['--sandbox'] : ['--user', '--map-user', '1000'],
        ),
      },
      getRejectedRequests() {
        return [...rejectedRequests]
      },
      async close() {
        await stopBridge(controlSocketPath)
        await proxy.close()
        await rm(directory, { recursive: true, force: true })
      },
    }
  } catch (error) {
    await proxy?.close()
    await rm(directory, { recursive: true, force: true })
    throw error
  }
}
