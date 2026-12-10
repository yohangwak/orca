// node desktop.mjs <worktreeDir> : isolated Orca desktop, 4 repos x 5 worktrees, active = last of repo 4, writes pairing-url
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

const [worktree] = process.argv.slice(2)
const host = join(process.env.HOME, 'scroll-repro', 'host')
const profile = join(host, 'profile')
const subhome = join(host, 'home')
const reposDir = join(host, 'repos')
const require = createRequire(join(worktree, 'package.json'))
const { _electron: electron } = require('playwright')
const { build, stop } = require('esbuild')
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' })

const REPOS = ['alpha-app', 'beta-service', 'gamma-tools', 'delta-site']
const SMALL = (process.env.SMALL_REPOS ?? '').split(',').filter(Boolean)
const firstRun = !existsSync(reposDir)
for (const dir of [profile, subhome, reposDir]) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
}
if (firstRun) {
  for (const name of REPOS) {
    const dir = join(reposDir, name)
    mkdirSync(dir)
    git(dir, 'init', '--initial-branch=main')
    git(
      dir,
      '-c',
      'user.email=a@example.com',
      '-c',
      'user.name=a',
      'commit',
      '--allow-empty',
      '-m',
      'init'
    )
  }
  const profileModule = join(host, 'onboarding.mjs')
  await build({
    bundle: true,
    platform: 'node',
    format: 'esm',
    absWorkingDir: worktree,
    entryPoints: ['./tests/e2e/desktop/electron-fixtures/e2e-completed-onboarding-profile.ts'],
    outfile: profileModule
  })
  stop()
  const { getE2ECompletedOnboardingProfile } = await import(pathToFileURL(profileModule).href)
  const state = getE2ECompletedOnboardingProfile()
  state.settings.telemetry.optedIn = false
  writeFileSync(join(profile, 'orca-data.json'), JSON.stringify(state), { mode: 0o600 })
}
for (const name of SMALL) {
  const dir = join(reposDir, name)
  if (existsSync(dir)) {
    continue
  }
  mkdirSync(dir, { recursive: true })
  git(dir, 'init', '--initial-branch=main')
  git(
    dir,
    '-c',
    'user.email=a@example.com',
    '-c',
    'user.name=a',
    'commit',
    '--allow-empty',
    '-m',
    'init'
  )
}
const env = Object.fromEntries(
  ['LANG', 'LC_ALL', 'PATH', 'SHELL', 'TMPDIR', 'USER', 'LOGNAME']
    .filter((n) => process.env[n] !== undefined)
    .map((n) => [n, process.env[n]])
)
const app = await electron.launch({
  args: [
    '--password-store=basic',
    '--use-mock-keychain',
    worktree,
    '-ApplePersistenceIgnoreState',
    'YES'
  ],
  cwd: worktree,
  env: {
    ...env,
    HOME: subhome,
    USERPROFILE: subhome,
    NODE_ENV: 'development',
    ORCA_BACKGROUND_LAUNCH: '1',
    ORCA_E2E_HEADLESS: '1',
    ORCA_E2E_HOME_DIR: subhome,
    ORCA_E2E_USER_DATA_DIR: profile,
    ORCA_E2E_RUNTIME_WS_PORT: '6770',
    ORCA_DISABLE_MACOS_LOGIN_SHELL: '1',
    CI: '1'
  },
  timeout: 60000
})
writeFileSync(join(host, 'desktop.pid'), String(app.process().pid))
let closed = false
process.once('SIGINT', () => {
  closed = true
})
process.once('SIGTERM', () => {
  closed = true
})
try {
  const page = await app.firstWindow({ timeout: 60000 })
  await page.waitForFunction(
    () => window.__store?.getState().workspaceSessionReady === true,
    null,
    { timeout: 60000 }
  )
  const known = await page.evaluate(() => window.__store.getState().repos.map((r) => r.path))
  for (const name of [...SMALL, ...REPOS]) {
    const path = join(reposDir, name)
    if (known.includes(path)) {
      continue
    }
    await page.evaluate(async (p) => {
      const r = await window.api.repos.add({ path: p })
      if ('error' in r) {
        throw new Error(r.error)
      }
    }, path)
    await delay(300)
  }
  const activeId = await page.evaluate(async (names) => {
    const s = () => window.__store.getState()
    await s().fetchRepos({ runtimeEnvironmentId: null, throwOnError: true })
    const repos = s().repos.filter((r) => names.some((n) => r.path.endsWith(`/${n}`)))
    repos.sort(
      (a, b) =>
        names.findIndex((n) => a.path.endsWith(`/${n}`)) -
        names.findIndex((n) => b.path.endsWith(`/${n}`))
    )
    let last = null
    for (const repo of repos) {
      await s().fetchWorktrees(repo.id)
      const have = (s().worktreesByRepo[repo.id] ?? []).map((w) => w.displayName ?? w.branch)
      for (const wt of ['feature-one', 'feature-two', 'feature-three', 'feature-four']) {
        const name = `${repo.path.split('/').pop()}-${wt}`
        if (!have.some((h) => String(h).includes(name))) {
          const r = await s().createWorktree(repo.id, name, undefined, 'skip')
          last = r.worktree.id
        }
      }
      await s().fetchWorktrees(repo.id)
    }
    const all = Object.values(s().worktreesByRepo).flat()
    const target =
      all.find((w) => String(w.path).endsWith('delta-site-feature-four')) ??
      all.find((w) => w.id === last)
    s().setActiveWorktree(target.id)
    return { id: target.id, total: all.length }
  }, REPOS)
  if (SMALL.length) {
    await page.evaluate(
      async (order) => {
        const s = () => window.__store.getState()
        await s().fetchRepos({ runtimeEnvironmentId: null, throwOnError: true })
        const rank = (r) => {
          const i = order.findIndex((n) => r.path.endsWith(`/${n}`))
          return i === -1 ? 999 : i
        }
        const ids = [...s().repos].sort((a, b) => rank(a) - rank(b)).map((r) => r.id)
        await s().reorderRepos(ids)
        for (const r of s().repos) {
          await s().fetchWorktrees(r.id)
        }
      },
      [...SMALL, ...REPOS]
    )
    console.log(
      'ORDER',
      JSON.stringify(
        await page.evaluate(() =>
          window.__store.getState().repos.map((r) => r.path.split('/').pop())
        )
      )
    )
  }
  const url = await page.evaluate(async () => {
    const offer = await window.api.mobile.getPairingQR({
      address: '127.0.0.1',
      connectionMode: 'local-only'
    })
    if (!offer.available) {
      throw new Error(`pairing unavailable: ${offer.reason}`)
    }
    return offer.pairingUrl
  })
  writeFileSync(join(host, 'pairing-url'), url, { mode: 0o600 })
  console.log(JSON.stringify(activeId))
  console.log('READY')
  while (!closed) {
    await delay(500)
  }
} finally {
  await app.close()
}
