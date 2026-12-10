import re,sys,pathlib
root=pathlib.Path(sys.argv[1])
h=root/'mobile/src/hooks/use-active-worktree-scroll.ts'
s=h.read_text()
s=s.replace("""        if (itemIndex !== -1) {
          sectionListRef.current?.scrollToLocation({""","""        if (itemIndex !== -1) {
          ;(globalThis as any).__sdbgPush?.(`scrollTo s${sectionIndex} i${itemIndex} ref=${sectionListRef.current ? 1 : 0} secs=${sections.length}`)
          sectionListRef.current?.scrollToLocation({""")
s=s.replace("""    seenActiveIdRef.current = activeWorktreeId
""","""    seenActiveIdRef.current = activeWorktreeId
    ;(globalThis as any).__sdbgPush?.(`effect active=${activeWorktreeId.slice(-24)} folded=${folded}`)
""")
s=s.replace("""      const target = lastScrolledActiveIdRef.current
""","""      const target = lastScrolledActiveIdRef.current
      ;(globalThis as any).__sdbgPush?.(`failed ${JSON.stringify(info)} target=${target ? 1 : 0}`)
""")
h.write_text(s)
l=root/'mobile/src/host-screen/workspace-list/host-workspace-list.tsx'
t=l.read_text()
t=t.replace("import { useCallback, useEffect, useMemo, useRef, type ReactElement } from 'react'","import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react'")
t=t.replace("import { AccessibilityInfo, Animated, Platform, RefreshControl, View } from 'react-native'","import { AccessibilityInfo, Animated, Platform, RefreshControl, Text, View } from 'react-native'")
t=t.replace("""      {bots.sheets}
      <TransientToast""","""      {bots.sheets}
      <SDbg listRef={activeWorktreeScroll.sectionListRef} folds={folds.sections.length} hook={sectionsResult.sections.length} hasRows={hasRows} />
      <TransientToast""")
t+='''
const sdbgT0 = Date.now()
const sdbgLog: string[] = []
;(globalThis as any).__sdbgPush = (m: string) => {
  sdbgLog.push(`${((Date.now() - sdbgT0) / 1000).toFixed(2)} ${m}`)
  if (sdbgLog.length > 14) sdbgLog.shift()
}
function SDbg(p: { listRef: any; folds: number; hook: number; hasRows: boolean }) {
  const [, setN] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setN((n) => n + 1), 250)
    return () => clearInterval(id)
  }, [])
  const node = p.listRef.current?.getScrollableNode?.() as HTMLElement | undefined
  const cells = node ? node.querySelectorAll('[data-sdbg-cell]').length : -1
  const st = node ? `top=${Math.round(node.scrollTop)} h=${node.scrollHeight} vis=${node.clientHeight} kids=${node.firstElementChild?.childElementCount ?? -1}` : 'no-node'
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 120, backgroundColor: 'rgba(255,255,0,0.85)', padding: 4, zIndex: 9999 }}>
      <Text style={{ fontSize: 10, fontFamily: 'Menlo', color: '#000' }}>
        {`rows=${p.hasRows ? 1 : 0} folds=${p.folds} hook=${p.hook} ${st} c=${cells}\\n${sdbgLog.join('\\n')}`}
      </Text>
    </View>
  )
}
'''
l.write_text(t)
print('ok', 'scrollTo s' in h.read_text(), 'SDbg listRef' in l.read_text())
