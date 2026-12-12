import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { LiquidSurface } from './LiquidSurface'
import { useTrailView } from './useTrailView'
import './universe.css'

export type UniverseProps = {
  nodes: { id: string; title: string; thumbnailUrl: string }[]
  edges: { from: string; to: string; connection: string }[]
  activeId: string
  onSelect: (id: string) => void
}

function layout(
  nodes: UniverseProps['nodes'],
  edges: UniverseProps['edges'],
  width: number,
  height: number,
) {
  const count = nodes.length
  let cols = 1
  let size = 0
  for (let n = 1; n <= count; n++) {
    const candidate = Math.min(width / (n + 0.36), height / (Math.ceil(count / n) + 0.36))
    if (candidate > size) {
      cols = n
      size = candidate
    }
  }
  const rows = Math.ceil(count / cols)
  const links = new Set(edges.map((e) => JSON.stringify([e.from, e.to])))
  // Short routes curl along one continuous gesture, rotated on portrait screens.
  const arc = [
    [0, 0.8, 0.47],
    [0.81, 0.23, 0.355],
    [1.69, 0.86, 0.56],
    [2.58, 0.21, 0.38],
    [3.44, 0.73, 0.465],
  ]
  const portrait = height > width
  const short = count <= arc.length
  const stops = nodes.map((node, i) => {
    const row = Math.floor(i / cols)
    const col = row % 2 ? cols - 1 - (i % cols) : i % cols
    const [u, v, r] = short
      ? arc[i]
      : [
          col + 0.155 * Math.sin(2.4 * row - 0.9),
          row + 0.155 * Math.sin(2.1 * col + 2.2),
          0.43 + 0.035 * Math.cos(i * 2.2),
        ]
    const connected = i > 0 && links.has(JSON.stringify([nodes[i - 1].id, node.id]))
    return { ...node, x: short && portrait ? v : u, y: short && portrait ? u : v, r, connected }
  })
  const left = Math.min(...stops.map((s) => s.x - s.r)) - 0.2
  const top = Math.min(...stops.map((s) => s.y - s.r)) - 0.2
  for (const s of stops) {
    s.x -= left
    s.y -= top
  }
  const w = count ? Math.max(...stops.map((s) => s.x + s.r)) + 0.2 : 1
  const h = count ? Math.max(...stops.map((s) => s.y + s.r)) + 0.2 : 1
  const step = Math.min(410, Math.max(120, Math.min(width / w, height / h)))
  return { stops, rows, step, w, h }
}

export function Universe({ nodes, edges, activeId, onSelect }: UniverseProps) {
  const root = useRef<HTMLDivElement>(null)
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

  const height = Math.max(0, bounds.height - 64)
  const { stops, rows, step, w, h } = useMemo(
    () => layout(nodes, edges, bounds.width, height),
    [nodes, edges, bounds.width, height],
  )
  const view = useTrailView(bounds.width, height, w * step, h * step, step, stops)

  return (
    <div
      className="pursuer-trail"
      ref={root}
      data-paused={hidden}
      role="group"
      aria-label="Visited clips"
    >
      {rows > 0 && height > 0 && (
        <>
          <div className="trail-viewport" {...view.handlers}>
            <div className="trail-scene" ref={view.scene} style={{ width: w * step, height: h * step }}>
              <LiquidSurface stops={stops} activeId={activeId} width={w} height={h} step={step} />
              <svg aria-hidden="true" width="100%" height="100%" viewBox={`0 0 ${w} ${h}`}>
                <defs>
                  <filter id={filter} colorInterpolationFilters="sRGB">
                    <feGaussianBlur stdDeviation="0.078" />
                    <feColorMatrix
                      type="matrix"
                      values="0 0 0 0 0.97  0 0 0 0 0.97  0 0 0 0 0.93  0 0 0 32 -15"
                    />
                  </filter>
                </defs>
                <g filter={`url(#${filter})`} fill="#f7f7ed">
                  {stops.map(({ id, x, y, r, connected }, i) => {
                    const prev = stops[i - 1]
                    return (
                      <g key={id}>
                        <circle cx={x} cy={y} r={r + 0.035} />
                        {connected && (
                          <circle
                            className="trail-neck"
                            cx={(prev.x + x) / 2}
                            cy={(prev.y + y) / 2}
                            r=".22"
                          />
                        )}
                      </g>
                    )
                  })}
                  <circle ref={view.ripple} className="trail-ripple" r="0" />
                </g>
              </svg>
              {stops.map(({ id, title, thumbnailUrl, x, y, r }, i) => (
                <button
                  key={id}
                  type="button"
                  aria-current={id === activeId ? 'step' : undefined}
                  aria-label={`${i + 1}. ${title}`}
                  style={{
                    left: x * step,
                    top: y * step,
                    width: step * r * 1.66,
                    height: step * r * 1.66,
                    animationDelay: `${Math.min(i, 5) * 45}ms`,
                  }}
                  onFocus={(e) => view.reveal(e.currentTarget)}
                  onPointerMove={(e) => {
                    if (e.pointerType !== 'mouse' || e.buttons) return
                    const button = e.currentTarget
                    const rect = button.getBoundingClientRect()
                    button.style.setProperty(
                      '--light-x',
                      `${(100 * (e.clientX - rect.left)) / rect.width}%`,
                    )
                    button.style.setProperty(
                      '--light-y',
                      `${(100 * (e.clientY - rect.top)) / rect.height}%`,
                    )
                  }}
                  onClick={(e) => {
                    if (!e.detail || !view.dragged()) onSelect(id)
                  }}
                >
                  {thumbnailUrl && (
                    <img
                      key={thumbnailUrl}
                      src={thumbnailUrl}
                      alt=""
                      draggable={false}
                      onError={(e) => {
                        e.currentTarget.hidden = true
                      }}
                    />
                  )}
                  <span>{String(i + 1).padStart(2, '0')}</span>
                  <i aria-hidden="true" className="trail-open">
                    <svg viewBox="0 0 24 24" width="60%" height="60%">
                      <path
                        d="M5 19 19 5M5 5h14v14"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                      />
                    </svg>
                  </i>
                  <strong>{title}</strong>
                </button>
              ))}
            </div>
          </div>
          <div className="trail-controls" role="group" aria-label="Trail view">
            <button type="button" aria-label="Zoom out" onClick={() => view.zoom(1 / 1.4)}>
              <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
                <path d="M2 9H16" />
              </svg>
            </button>
            <button type="button" onClick={view.reset}>
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M1 6V1H6M10 1H15V6M15 10V15H10M6 15H1V10" />
              </svg>
              Fit trail
            </button>
            <button type="button" aria-label="Zoom in" onClick={() => view.zoom(1.4)}>
              <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
                <path d="M2 9H16M9 2V16" />
              </svg>
            </button>
          </div>
        </>
      )}
    </div>
  )
}
