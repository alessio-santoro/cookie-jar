import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  areBrowserSecurityRelaxingFlagsAbsent,
  areSandboxDisablingFlagsAbsent,
  getIsolatedChromiumArguments,
  SANDBOX_DISABLING_FLAGS,
} from '../server/chromium-arguments.js'

test('removes unsafe launch flags and preserves only safe feature toggles', () => {
  const input = [
    '--headless',
    '--proxy-server=http://attacker.invalid:8080',
    '--proxy-bypass-list=*',
    ...SANDBOX_DISABLING_FLAGS,
    '--disable-site-isolation-trials',
    '--disable-web-security',
    '--allow-running-insecure-content',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--in-process-gpu',
    '--disable-features=AudioServiceOutOfProcess,IsolateOrigins,site-per-process,Translate',
    '--enable-features=SharedArrayBuffer,SafeFeature',
  ]

  const args = getIsolatedChromiumArguments(input, 43210)

  assert.deepEqual(args, [
    '--headless',
    '--disable-features=AudioServiceOutOfProcess,Translate',
    '--enable-features=SafeFeature',
    '--proxy-server=http://127.0.0.1:43210',
    '--proxy-bypass-list=<-loopback>',
    '--disable-quic',
  ])
  assert.equal(areSandboxDisablingFlagsAbsent(args), true)
  assert.equal(areBrowserSecurityRelaxingFlagsAbsent(args), true)
})

test('detects sandbox-disabling flags in Chromium command-line arguments', () => {
  assert.equal(areSandboxDisablingFlagsAbsent(['--headless']), true)
  assert.equal(areSandboxDisablingFlagsAbsent(['--no-sandbox']), false)
  assert.equal(areSandboxDisablingFlagsAbsent(['--disable-setuid-sandbox=true']), false)
  assert.equal(areSandboxDisablingFlagsAbsent(['--single-process']), false)
})

test('detects switches and feature toggles that relax browser security', () => {
  assert.equal(areBrowserSecurityRelaxingFlagsAbsent(['--headless']), true)
  assert.equal(areBrowserSecurityRelaxingFlagsAbsent(['--disable-web-security']), false)
  assert.equal(
    areBrowserSecurityRelaxingFlagsAbsent([
      '--disable-features=AudioServiceOutOfProcess,site-per-process',
    ]),
    false,
  )
  assert.equal(
    areBrowserSecurityRelaxingFlagsAbsent(['--enable-features=SharedArrayBuffer']),
    false,
  )
})

test('rejects invalid argument lists and proxy ports', () => {
  assert.throws(() => getIsolatedChromiumArguments('not-an-array', 3000), TypeError)
  assert.throws(() => getIsolatedChromiumArguments([], 0), TypeError)
})
