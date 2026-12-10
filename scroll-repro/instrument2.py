import sys,pathlib
root=pathlib.Path(sys.argv[1])
h=root/'mobile/src/hooks/use-active-worktree-scroll.ts'
s=h.read_text()
s=s.replace("""        if (itemIndex !== -1) {
          sectionListRef.current?.scrollToLocation({""","""        if (itemIndex !== -1) {
          ;(globalThis as any).__sdbgPush?.(`scrollTo s${sectionIndex} i${itemIndex} vis=${typeof document !== 'undefined' ? document.visibilityState : '-'}`)
          sectionListRef.current?.scrollToLocation({""")
s=s.replace("""      const target = lastScrolledActiveIdRef.current
""","""      const target = lastScrolledActiveIdRef.current
      ;(globalThis as any).__sdbgPush?.(`failed idx=${(info as any).index} hi=${(info as any).highestMeasuredFrameIndex}`)
""")
h.write_text(s)
l=root/'mobile/src/host-screen/workspace-list/host-workspace-list.tsx'
t=l.read_text()
t=t.replace("import { useCallback, useEffect, useMemo, useRef, type ReactElement } from 'react'","import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react'")
t=t.replace("import { AccessibilityInfo, Animated, Platform, RefreshControl, View } from 'react-native'","import { AccessibilityInfo, Animated, Platform, RefreshControl, Text, View } from 'react-native'")
t=t.replace("""      {bots.sheets}
      <TransientToast""","""      {bots.sheets}
      <SDbg listRef={activeWorktreeScroll.sectionListRef} />
      <TransientToast""")
t+='''
const sdbgT0 = Date.now()
const sdbgLog: string[] = []
;(globalThis as any).__sdbgPush = (m: string) => {
  sdbgLog.push(`${((Date.now() - sdbgT0) / 1000).toFixed(1)} ${m}`)
  if (sdbgLog.length > 8) sdbgLog.shift()
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => (globalThis as any).__sdbgPush(`visibility ${document.visibilityState}`))
}
function SDbg(p: { listRef: any }) {
  const [, setN] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setN((n) => n + 1), 250)
    return () => clearInterval(id)
  }, [])
  let line = 'no-list'
  try {
    const vl = p.listRef.current?._wrapperListRef?.getListRef?.()
    if (vl) {
      const c = vl.state?.cellsAroundViewport ?? {}
      const m = vl._scrollMetrics ?? {}
      const node = vl.getScrollableNode?.() as HTMLElement | undefined
      const n = vl.props.getItemCount(vl.props.data)
      line = `cells ${c.first}-${c.last}/${n} hiMeas=${vl._highestMeasuredFrameIndex} m.off=${Math.round(m.offset)} m.vis=${Math.round(m.visibleLength)} m.len=${Math.round(m.contentLength)} dom.top=${node ? Math.round(node.scrollTop) : -1} dom.vis=${node ? node.clientHeight : -1}`
    }
  } catch (e) {
    line = 'err ' + String(e).slice(0, 60)
  }
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 110, backgroundColor: 'rgba(255,255,0,0.9)', padding: 3, zIndex: 9999 }}>
      <Text style={{ fontSize: 10, fontFamily: 'Menlo', color: '#000' }}>{`${line}\\n${sdbgLog.join('\\n')}`}</Text>
    </View>
  )
}
'''
l.write_text(t)
print('ok')
