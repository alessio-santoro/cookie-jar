import { execFileSync } from 'node:child_process'
import { chmod } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const sourcePath = join(root, 'server', 'namespace-helper.c')
const binaryPath = join(root, 'server', 'namespace-helper')
const compiler = process.env.CC || 'cc'

if (process.platform !== 'linux') {
  process.exit(0)
}
if (!['x64', 'arm64'].includes(process.arch)) {
  throw new Error(`Unsupported namespace helper architecture: ${process.arch}`)
}

execFileSync(compiler, [
  '-O2',
  '-static',
  '-Wall',
  '-Wextra',
  '-Werror',
  '-o',
  binaryPath,
  sourcePath,
], { stdio: 'inherit' })
await chmod(binaryPath, 0o755)
