import chromium from '@sparticuz/chromium'
import { readFile } from 'node:fs/promises'
import { chromium as playwright } from 'playwright-core'
import {
  BrowserAuditError,
  getPreviewFixtureUrl,
} from './browser-audit.js'
import { createBrowserEnvironment } from './browser-environment.js'
import { BrowserNetworkBoundaryError, createBrowserNetworkBoundary } from './browser-network.js'
import {
  areBrowserSecurityRelaxingFlagsAbsent,
  areSandboxDisablingFlagsAbsent,
} from './chromium-arguments.js'

const FAILED_CHECKS = Object.freeze({
  chromiumSandboxActive: false,
  sandboxDisablingFlagsAbsent: false,
  browserSecurityFlagsAbsent: false,
})

function logProbeFailure(code) {
  process.stderr.write(`${JSON.stringify({ code })}\n`)
}

async function readLinuxProcessStatus(processId) {
  const statusText = await readFile(`/proc/${processId}/status`, 'utf8')
  const seccomp = statusText.match(/^Seccomp:\s*(\d+)$/m)?.[1]
  const noNewPrivs = statusText.match(/^NoNewPrivs:\s*(\d+)$/m)?.[1]
  return {
    seccomp: seccomp === undefined ? null : Number(seccomp),
    noNewPrivs: noNewPrivs === undefined ? null : Number(noNewPrivs),
  }
}

async function chromiumSandboxIsActive(processInfo, readProcessStatus) {
  if (!Array.isArray(processInfo)) return false

  const browserProcessId = processInfo.find((entry) => entry.type === 'browser')?.id
  if (!Number.isSafeInteger(browserProcessId) || browserProcessId < 1) return false

  const rendererProcessIds = [...new Set(
    processInfo
      .filter((entry) => (
        entry.type === 'renderer'
        && Number.isSafeInteger(entry.id)
        && entry.id > 0
        && entry.id !== browserProcessId
      ))
      .map((entry) => entry.id),
  )]
  if (rendererProcessIds.length === 0) return false

  for (const processId of rendererProcessIds) {
    const status = await readProcessStatus(processId)
    if (status?.seccomp !== 2 || status?.noNewPrivs !== 1) return false
  }
  return true
}

export async function inspectBrowserSandbox({
  createNetworkBoundary = createBrowserNetworkBoundary,
  getChromiumPath = () => chromium.executablePath(),
  launchBrowser = (options) => playwright.launch(options),
  environment = process.env,
  logFailure = logProbeFailure,
  readProcessStatus = readLinuxProcessStatus,
} = {}) {
  if (typeof createNetworkBoundary !== 'function'
    || typeof getChromiumPath !== 'function'
    || typeof launchBrowser !== 'function'
    || typeof logFailure !== 'function'
    || typeof readProcessStatus !== 'function') {
    throw new TypeError('Browser sandbox probe dependencies must be functions.')
  }
  if (environment === null || typeof environment !== 'object'
    || Array.isArray(environment)) {
    throw new TypeError('environment must be an environment object.')
  }

  let fixtureUrl
  try {
    fixtureUrl = getPreviewFixtureUrl(environment)
  } catch (error) {
    if (!(error instanceof BrowserAuditError)) throw error
    logFailure('BROWSER_SANDBOX_PROBE_FIXTURE_UNAVAILABLE')
    return { ...FAILED_CHECKS }
  }
  if (!fixtureUrl) {
    logFailure('BROWSER_SANDBOX_PROBE_FIXTURE_UNAVAILABLE')
    return { ...FAILED_CHECKS }
  }

  let chromiumPath
  try {
    chromiumPath = await getChromiumPath()
  } catch {
    logFailure('BROWSER_SANDBOX_PROBE_CHROMIUM_UNAVAILABLE')
    return { ...FAILED_CHECKS }
  }

  let network
  try {
    network = await createNetworkBoundary({
      chromiumPath,
      environment: createBrowserEnvironment(environment),
      allowedOrigin: new URL(fixtureUrl).origin,
    })
  } catch (error) {
    if (!(error instanceof BrowserNetworkBoundaryError)) throw error
    logFailure('BROWSER_SANDBOX_PROBE_NETWORK_UNAVAILABLE')
    return { ...FAILED_CHECKS }
  }

  let browser
  let context
  try {
    try {
      browser = await launchBrowser({
        executablePath: network.executablePath,
        args: ['--enable-automation'],
        env: network.environment,
        headless: true,
        chromiumSandbox: true,
        timeout: 15000,
      })
    } catch {
      logFailure('BROWSER_SANDBOX_PROBE_LAUNCH_FAILED')
      return { ...FAILED_CHECKS }
    }

    let browserArguments
    let processInfo
    let inspectionFailed = false
    const cdp = await browser.newBrowserCDPSession()
    try {
      try {
        const commandLine = await cdp.send('Browser.getBrowserCommandLine')
        browserArguments = commandLine.arguments

        context = await browser.newContext({ locale: 'en-US', serviceWorkers: 'block' })
        const page = await context.newPage()
        await page.evaluate('document.readyState')

        const processList = await cdp.send('SystemInfo.getProcessInfo')
        processInfo = processList.processInfo
      } catch {
        inspectionFailed = true
        logFailure('BROWSER_SANDBOX_PROBE_INSPECTION_FAILED')
      }
    } finally {
      await cdp.detach()
    }

    let chromiumSandboxActive = false
    let sandboxDisablingFlagsAbsent = false
    let browserSecurityFlagsAbsent = false
    if (!inspectionFailed) {
      try {
        chromiumSandboxActive = await chromiumSandboxIsActive(
          processInfo,
          readProcessStatus,
        )
        sandboxDisablingFlagsAbsent = areSandboxDisablingFlagsAbsent(browserArguments)
        browserSecurityFlagsAbsent = areBrowserSecurityRelaxingFlagsAbsent(browserArguments)
      } catch {
        logFailure('BROWSER_SANDBOX_PROBE_STATUS_UNAVAILABLE')
      }
    }

    return {
      chromiumSandboxActive,
      sandboxDisablingFlagsAbsent,
      browserSecurityFlagsAbsent,
    }
  } finally {
    try {
      await context?.close()
    } finally {
      try {
        await browser?.close()
      } finally {
        await network.close()
      }
    }
  }
}
