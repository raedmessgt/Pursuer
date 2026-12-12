import { useEffect, useId, useRef, useState } from 'react'
import './universe.css'

export type UniverseProps = {
  nodes: { id: string; title: string; thumbnailUrl: string }[]
  edges: { from: string; to: string; connection: string }[]
  activeId: string
  onSelect: (id: string) => void
}

function fit(count: number, width: number, height: number) {
  let cols = 1
  let size = 0
  for (let n = 1; n <= count; n++) {
    const candidate = Math.min(width / n, height / Math.ceil(count / n))
    if (candidate > size) {
      cols = n
      size = candidate
    }
  }
  // Scroll long trails rather than shrinking the targets beyond recognition.
  cols = Math.min(cols, Math.max(1, Math.floor(width / 108)))
  const rows = Math.ceil(count / cols)
  const step = Math.min(252, width / cols, Math.max(108, height / rows))
  return { cols, rows, step }
}

export function Universe({ nodes, edges, activeId, onSelect }: UniverseProps) {
  const root = useRef<HTMLDivElement>(null)
  const gesture = useRef<{ x: number; y: number; dragged: boolean } | null>(null)
  const filter = `trail-${useId().replace(/:/g, '')}`
  const [bounds, setBounds] = useState({ width: 0, height: 0 })
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setBounds(entry.contentRect))
    observer.observe(root.current!)
    const visibility = () => setHidden(document.hidden)
    visibility()
    document.addEventListener('visibilitychange', visibility)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [])

  const { cols, rows, step } = fit(nodes.length, bounds.width, bounds.height)
  const links = new Set(edges.map(e => JSON.stringify([e.from, e.to])))
  // Reverse alternate rows so a turn in the route stays one step away.
  const stops = nodes.map((node, i) => {
    const row = Math.floor(i / cols)
    const col = row % 2 ? cols - 1 - (i % cols) : i % cols
    return { ...node, x: col + 0.5, y: row + 0.5 }
  })

  return (
    <div className="pursuer-trail" ref={root} data-paused={hidden} role="group" aria-label="Visited clips">
      {rows > 0 && step > 0 && (
        <div style={{ position: 'relative', margin: 'auto', width: cols * step, height: rows * step }}>
          <svg aria-hidden="true" width="100%" height="100%" viewBox={`0 0 ${cols} ${rows}`}>
            <defs>
              <filter id={filter} colorInterpolationFilters="sRGB">
                <feGaussianBlur stdDeviation="0.055" />
                <feColorMatrix type="matrix" values="0 0 0 0 0.97  0 0 0 0 0.97  0 0 0 0 0.93  0 0 0 32 -15" />
              </filter>
            </defs>
            <g filter={`url(#${filter})`} fill="#f7f7ed">
              {stops.map(({ id, x, y }, i) => {
                const prev = stops[i - 1]
                const connected = prev && links.has(JSON.stringify([prev.id, id]))
                return (
                  <g key={id}>
                    <circle cx={x} cy={y} r=".45" />
                    {connected && (
                      <circle className="trail-neck" cx={(prev.x + x) / 2} cy={(prev.y + y) / 2} r=".14" />
                    )}
                  </g>
                )
              })}
            </g>
          </svg>
          {stops.map(({ id, title, thumbnailUrl, x, y }, i) => (
            <button
              key={id}
              type="button"
              aria-current={id === activeId ? 'step' : undefined}
              aria-label={`${i + 1}. ${title}`}
              title={title}
              style={{ left: x * step, top: y * step, width: step * .84, height: step * .84 }}
              onPointerDown={e => {
                gesture.current = { x: e.clientX, y: e.clientY, dragged: false }
                e.currentTarget.setPointerCapture(e.pointerId)
              }}
              onPointerMove={e => {
                const start = gesture.current
                if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) start.dragged = true
              }}
              onPointerCancel={() => { gesture.current = null }}
              onClick={e => {
                if (!e.detail || !gesture.current?.dragged) onSelect(id)
                gesture.current = null
              }}
            >
              {thumbnailUrl && (
                <img key={thumbnailUrl} src={thumbnailUrl} alt="" draggable={false}
                  onError={e => { e.currentTarget.hidden = true }} />
              )}
              <span>{String(i + 1).padStart(2, '0')}</span>
              <strong>{title}</strong>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
