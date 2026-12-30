import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createAuditHandler } from '../api/audit.js'
import { validAuditReport } from './fixtures/audit-contract.js'

async function invokeAudit(handler, url = 'https://example.com/') {
  const response = {
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value
    },
    end(body) {
      this.body = body
    },
  }

  await handler({
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: { url },
  }, response)
  return response
}

test('keeps Vercel public audits disabled unless production setting is exactly true', async (context) => {
  for (const environment of [
    { VERCEL: '1', VERCEL_ENV: 'production' },
    {
      VERCEL: '1',
      VERCEL_ENV: 'production',
      COOKIEJAR_PUBLIC_AUDITS_ENABLED: 'false',
    },
    {
      VERCEL: '1',
      VERCEL_ENV: 'production',
      COOKIEJAR_PUBLIC_AUDITS_ENABLED: 'TRUE',
    },
    {
      VERCEL: '1',
      VERCEL_ENV: 'production',
      COOKIEJAR_PUBLIC_AUDITS_ENABLED: '1',
    },
    {
      VERCEL: '1',
      VERCEL_ENV: 'development',
      COOKIEJAR_PUBLIC_AUDITS_ENABLED: 'true',
    },
    {
      VERCEL: '1',
      VERCEL_ENV: 'production',
      COOKIEJAR_PUBLIC_AUDITS_ENABLED: ' true ',
    },
  ]) {
    await context.test(JSON.stringify(environment), async () => {
      let executionCount = 0
      const handler = createAuditHandler({
        environment,
        executeAudit: async () => {
          executionCount += 1
          return validAuditReport
        },
        logger: { error() {} },
      })

      const response = await invokeAudit(handler)
      assert.equal(response.statusCode, 503)
      assert.equal(JSON.parse(response.body).code, 'AUDIT_UNAVAILABLE')
      assert.equal(response.headers['Cache-Control'], 'no-store')
      assert.equal(executionCount, 0)
    })
  }
})

test('runs the secure executor when production public audits are explicitly enabled', async () => {
  let executedUrl
  const handler = createAuditHandler({
    environment: {
      VERCEL: '1',
      VERCEL_ENV: 'production',
      COOKIEJAR_PUBLIC_AUDITS_ENABLED: 'true',
    },
    executeAudit: async (url) => {
      executedUrl = url
      return validAuditReport
    },
    logger: { error() {} },
  })

  const response = await invokeAudit(handler)

  assert.equal(response.statusCode, 200)
  assert.equal(executedUrl, 'https://example.com/')
})

test('preserves local audit execution when Vercel deployment variables are absent', async () => {
  let executionCount = 0
  const handler = createAuditHandler({
    environment: {},
    executeAudit: async () => {
      executionCount += 1
      return validAuditReport
    },
    logger: { error() {} },
  })

  const response = await invokeAudit(handler)

  assert.equal(response.statusCode, 200)
  assert.equal(executionCount, 1)
})

test('documents the production enable switch and preview restriction', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')

  assert.match(readme, /COOKIEJAR_PUBLIC_AUDITS_ENABLED=true/)
  assert.match(readme, /Vercel previews remain restricted to the configured canonical fixture URL/)
})
