import pathlib
p=pathlib.Path.home()/'scroll-repro/desktop.mjs'
s=p.read_text()
if 'SMALL' not in s:
    s=s.replace("const firstRun = !existsSync(reposDir)","""const SMALL = (process.env.SMALL_REPOS ?? '').split(',').filter(Boolean)
const firstRun = !existsSync(reposDir)""")
    s=s.replace("const env = Object.fromEntries(","""for (const name of SMALL) {
  const dir = join(reposDir, name)
  if (existsSync(dir)) continue
  mkdirSync(dir, { recursive: true })
  git(dir, 'init', '--initial-branch=main')
  git(dir, '-c', 'user.email=a@example.com', '-c', 'user.name=a', 'commit', '--allow-empty', '-m', 'init')
}
const env = Object.fromEntries(""",1)
    s=s.replace("  for (const name of REPOS) {\n    const path = join(reposDir, name)","  for (const name of [...SMALL, ...REPOS]) {\n    const path = join(reposDir, name)",1)
    s=s.replace("  const url = await page.evaluate(async () => {","""  if (SMALL.length) {
    await page.evaluate(async (order) => {
      const s = () => window.__store.getState()
      await s().fetchRepos({ runtimeEnvironmentId: null, throwOnError: true })
      const rank = (r) => { const i = order.findIndex((n) => r.path.endsWith('/' + n)); return i < 0 ? 999 : i }
      const ids = [...s().repos].sort((a, b) => rank(a) - rank(b)).map((r) => r.id)
      await s().reorderRepos(ids)
      for (const r of s().repos) await s().fetchWorktrees(r.id)
    }, [...SMALL, ...REPOS])
    console.log('ORDER', JSON.stringify(await page.evaluate(() => window.__store.getState().repos.map((r) => r.path.split('/').pop()))))
  }
  const url = await page.evaluate(async () => {""",1)
    p.write_text(s)
print('patched', 'SMALL_REPOS' in p.read_text())
