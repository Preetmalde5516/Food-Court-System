import { Component, Suspense, lazy, type ReactNode } from 'react'
import type { Layout, Stall } from '../types'
import './stage.css'
export type Props = {
  layout: Layout
  row: Stall[]
  shot: number
  focus: number
  paused: boolean
  mobile: boolean
  pick: (i: number) => void
}
class SafeCanvas extends Component<{ children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}
const lite =
  matchMedia('(prefers-reduced-motion: reduce)').matches ||
  navigator.hardwareConcurrency <= 2 ||
  !document.createElement('canvas').getContext('webgl2')
const Scene = lazy(() => import('./Stage'))
export default function Viewport(p: Props) {
  return (
    <div
      className={
        'world mood' +
        p.layout.mood +
        (p.paused ? ' paused' : '') +
        (lite ? ' lite' : ' accelerated')
      }
    >
      <div
        className={'backdrop shot' + p.shot}
        style={{
          transformOrigin: ((p.focus + 0.5) * 100) / p.row.length + '% center',
          scale: lite ? String(1 + (40 - p.layout.fov) * 0.009) : undefined,
        }}
      >
        {p.row.map((s, i) => (
          <div
            key={s.id}
            style={{
              backgroundImage:
                'url(/' + (s.style < 3 ? 'east' : 'west') + '.png)',
              backgroundPosition: (s.style % 3) * 50 + '% center',
            }}
            onClick={() => p.pick(i)}
          />
        ))}
      </div>
      {p.shot === 0 && !p.paused && p.layout.motion > 0 && (
        <div className="air">
          {p.row.map((s) => (
            <div key={s.id}>
              {s.style < 4 && (
                <>
                  <i />
                  <i />
                  <i />
                </>
              )}
            </div>
          ))}
        </div>
      )}
      {!lite && (
        <SafeCanvas>
          <Suspense fallback={null}>
            <Scene {...p} />
          </Suspense>
        </SafeCanvas>
      )}
    </div>
  )
}
