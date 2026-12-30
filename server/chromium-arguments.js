export const SANDBOX_DISABLING_FLAGS = Object.freeze([
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-namespace-sandbox',
  '--disable-seccomp-filter-sandbox',
  '--disable-gpu-sandbox',
  '--single-process',
  '--no-zygote',
])

export const BROWSER_SECURITY_RELAXING_FLAGS = Object.freeze([
  '--disable-site-isolation-trials',
  '--disable-web-security',
  '--allow-running-insecure-content',
  '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist',
  '--in-process-gpu',
])

const RELAXING_DISABLED_FEATURES = Object.freeze([
  'IsolateOrigins',
  'site-per-process',
])
const RELAXING_ENABLED_FEATURES = Object.freeze(['SharedArrayBuffer'])

function isFlag(argument, flag) {
  return argument === flag || argument.startsWith(`${flag}=`)
}

function hasRelaxingFeature(argument, prefix, features) {
  return argument.startsWith(prefix)
    && argument.slice(prefix.length).split(',').some((feature) => features.includes(feature))
}

function removeRelaxingFeatures(argument, prefix, features) {
  if (!argument.startsWith(prefix)) return argument

  const remaining = argument.slice(prefix.length)
    .split(',')
    .filter((feature) => !features.includes(feature))
  return remaining.length > 0 ? `${prefix}${remaining.join(',')}` : null
}

function isBrowserSecurityRelaxingArgument(argument) {
  return BROWSER_SECURITY_RELAXING_FLAGS.some((flag) => isFlag(argument, flag))
    || hasRelaxingFeature(
      argument,
      '--disable-features=',
      RELAXING_DISABLED_FEATURES,
    )
    || hasRelaxingFeature(
      argument,
      '--enable-features=',
      RELAXING_ENABLED_FEATURES,
    )
}

export function areSandboxDisablingFlagsAbsent(argumentsList) {
  if (!Array.isArray(argumentsList)
    || !argumentsList.every((argument) => typeof argument === 'string')) {
    throw new TypeError('Chromium arguments must be an array of strings.')
  }

  return argumentsList.every((argument) => (
    !SANDBOX_DISABLING_FLAGS.some((flag) => isFlag(argument, flag))
  ))
}

export function areBrowserSecurityRelaxingFlagsAbsent(argumentsList) {
  if (!Array.isArray(argumentsList)
    || !argumentsList.every((argument) => typeof argument === 'string')) {
    throw new TypeError('Chromium arguments must be an array of strings.')
  }

  return argumentsList.every((argument) => !isBrowserSecurityRelaxingArgument(argument))
}

export function getIsolatedChromiumArguments(argumentsList, proxyPort) {
  if (!Array.isArray(argumentsList)
    || !argumentsList.every((argument) => typeof argument === 'string')) {
    throw new TypeError('Chromium arguments must be an array of strings.')
  }
  if (!Number.isInteger(proxyPort) || proxyPort < 1 || proxyPort > 65535) {
    throw new TypeError('The isolated proxy port must be a valid TCP port.')
  }

  const sanitizedArguments = []
  for (const argument of argumentsList) {
    if (argument.startsWith('--proxy-server=')
      || argument.startsWith('--proxy-bypass-list=')
      || SANDBOX_DISABLING_FLAGS.some((flag) => isFlag(argument, flag))
      || BROWSER_SECURITY_RELAXING_FLAGS.some((flag) => isFlag(argument, flag))) {
      continue
    }

    const withoutRelaxingDisabledFeatures = removeRelaxingFeatures(
      argument,
      '--disable-features=',
      RELAXING_DISABLED_FEATURES,
    )
    const sanitized = withoutRelaxingDisabledFeatures === null
      ? null
      : removeRelaxingFeatures(
        withoutRelaxingDisabledFeatures,
        '--enable-features=',
        RELAXING_ENABLED_FEATURES,
      )
    if (sanitized !== null) sanitizedArguments.push(sanitized)
  }

  return [
    ...sanitizedArguments,
    `--proxy-server=http://127.0.0.1:${proxyPort}`,
    '--proxy-bypass-list=<-loopback>',
    '--disable-quic',
  ]
}
