import { useLayoutEffect, useRef, type PointerEvent } from 'react'

type Point = { x: number; y: number }
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(value, limit))

export function useTrailView(
  width: number,
  height: number,
  sceneWidth: number,
  sceneHeight: number,
  step: number,
  stops: Point[],
) {
  const viewport = useRef<HTMLDivElement>(null)
  const scene = useRef<HTMLDivElement>(null)
  const camera = useRef({ x: 0, y: 0, scale: 1 })
  const pointers = useRef(new Map<number, Point>()).current
  const drag = useRef({ moved: false, start: { x: 0, y: 0 }, time: 0, vx: 0, vy: 0 })
  const frame = useRef(0)
  const held = useRef<HTMLButtonElement | null>(null)
  const offset = useRef({ x: 0, y: 0 })
  const ripple = useRef<SVGCircleElement>(null)
  const fit = Math.min(1, width / sceneWidth, height / sceneHeight) || 1

  // The scene origin stays at the viewport center. Keep part of it reachable
  // even when a fast fling would carry the whole trail off screen.
  function paint() {
    const view = camera.current
    view.x = clamp(view.x, (sceneWidth * view.scale + width) / 2 - Math.min(80, width / 2))
    view.y = clamp(view.y, (sceneHeight * view.scale + height) / 2 - Math.min(80, height / 2))
    if (scene.current) {
      scene.current.style.transform = `translate(-50%, -50%) translate(${view.x}px, ${view.y}px) scale(${view.scale})`
      scene.current.toggleAttribute('data-overview', step * view.scale < 110)
    }
  }

  function reset() {
    cancelAnimationFrame(frame.current)
    drop()
    settle()
    camera.current = { x: 0, y: 0, scale: fit }
    paint()
  }

  function settle() {
    ripple.current?.setAttribute('r', '0')
  }

  function drop() {
    if (held.current) {
      held.current.removeAttribute('data-held')
      held.current.style.removeProperty('translate')
      held.current = null
    }
    viewport.current?.removeAttribute('data-dragging')
    offset.current = { x: 0, y: 0 }
  }

  useLayoutEffect(() => {
    reset()
    const stop = () => {
      cancelAnimationFrame(frame.current)
      pointers.clear()
      drop()
      settle()
    }
    const pane = viewport.current
    const wheel = (e: WheelEvent) => {
      if (!pane || pointers.size) return
      e.preventDefault()
      const rect = pane.getBoundingClientRect()
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1)
      zoom(Math.exp(-clamp(delta * (e.ctrlKey ? 0.014 : 0.003), 0.45)), {
        x: e.clientX - rect.left - width / 2,
        y: e.clientY - rect.top - height / 2,
      })
    }
    pane?.addEventListener('wheel', wheel, { passive: false })
    document.addEventListener('visibilitychange', stop)
    return () => {
      pane?.removeEventListener('wheel', wheel)
      document.removeEventListener('visibilitychange', stop)
      stop()
    }
  }, [width, height, sceneWidth, sceneHeight, stops.length])

  function zoom(factor: number, anchor: Point = { x: 0, y: 0 }) {
    cancelAnimationFrame(frame.current)
    const view = camera.current
    const scale = Math.max(fit, Math.min(3, view.scale * factor))
    view.x = anchor.x + ((view.x - anchor.x) * scale) / view.scale
    view.y = anchor.y + ((view.y - anchor.y) * scale) / view.scale
    view.scale = scale
    paint()
  }

  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || pointers.size >= 2) return
    cancelAnimationFrame(frame.current)
    const start = { x: e.clientX, y: e.clientY }
    pointers.set(e.pointerId, start)
    drag.current = { moved: pointers.size > 1, start, time: e.timeStamp, vx: 0, vy: 0 }
    // Capture on the button, not its parent, so ordinary taps still click it.
    const target = (e.target as Element).closest('button') ?? e.currentTarget
    drop()
    if (pointers.size === 1 && target instanceof HTMLButtonElement) {
      held.current = target
      target.setAttribute('data-held', '')
    }
    target.setPointerCapture(e.pointerId)
    deform(e)
  }

  function deform(e: PointerEvent<HTMLDivElement>) {
    const bounds = viewport.current?.getBoundingClientRect()
    const ball = ripple.current
    if (
      !bounds ||
      !ball ||
      scene.current?.querySelector('canvas[data-ready]') ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    const view = camera.current
    const x = ((e.clientX - bounds.left - width / 2 - view.x) / view.scale + sceneWidth / 2) / step
    const y = ((e.clientY - bounds.top - height / 2 - view.y) / view.scale + sceneHeight / 2) / step
    // Pull the nearest silhouette outwards, never create a free-floating stop.
    let nearest = 0.76
    let center: Point | undefined
    for (const lobe of stops) {
      const d = Math.hypot(x - lobe.x, y - lobe.y)
      if (d < nearest) {
        nearest = d
        center = lobe
      }
    }
    if (!center) return settle()
    const angle = Math.atan2(y - center.y, x - center.x)
    const pull = 0.35 + 0.17 * nearest
    ball.setAttribute('cx', String(center.x + Math.cos(angle) * pull))
    ball.setAttribute('cy', String(center.y + Math.sin(angle) * pull))
    ball.setAttribute('r', '.195')
  }

  function move(e: PointerEvent<HTMLDivElement>) {
    const last = pointers.get(e.pointerId)
    if (!last) {
      if (!pointers.size && e.pointerType === 'mouse') deform(e)
      return
    }
    const next = { x: e.clientX, y: e.clientY }
    const state = drag.current
    if (!state.moved && distance(next, state.start) < 7) {
      deform(e)
      return
    }
    state.moved = true
    e.currentTarget.setAttribute('data-dragging', '')
    pointers.set(e.pointerId, next)
    let dx = next.x - last.x
    let dy = next.y - last.y
    const view = camera.current
    const other = pointers.size === 2 && [...pointers.values()].find((point) => point !== next)
    if (other) {
      settle()
      // Each event moves one finger. Scale around the stationary finger.
      const rect = e.currentTarget.getBoundingClientRect()
      zoom(distance(next, other) / Math.max(1, distance(last, other)), {
        x: other.x - rect.left - width / 2,
        y: other.y - rect.top - height / 2,
      })
    } else {
      // Pull the grabbed stop first. Beyond its elastic range the camera
      // takes over, so long swipes still pan the entire route.
      if (held.current && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const travel = distance(next, state.start)
        const limit = step * view.scale * 0.16
        const ratio = (limit * Math.tanh(travel / limit)) / Math.max(1, travel)
        const x = (next.x - state.start.x) * ratio
        const y = (next.y - state.start.y) * ratio
        dx -= x - offset.current.x
        dy -= y - offset.current.y
        offset.current = { x, y }
        held.current.style.translate = `${x / view.scale}px ${y / view.scale}px`
      }
      const elapsed = Math.max(8, e.timeStamp - state.time)
      state.vx = clamp(dx / elapsed, 2)
      state.vy = clamp(dy / elapsed, 2)
      view.x += dx
      view.y += dy
      paint()
      deform(e)
    }
    state.time = e.timeStamp
  }

  function release(e: PointerEvent<HTMLDivElement>) {
    settle()
    if (!pointers.delete(e.pointerId) || pointers.size) return
    drop()
    const state = drag.current
    if (
      e.type === 'pointercancel' ||
      e.timeStamp - state.time > 80 ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    let time = performance.now()
    function coast(now: number) {
      const dt = Math.max(0, Math.min(32, now - time))
      time = now
      state.vx *= Math.exp(-dt / 150)
      state.vy *= Math.exp(-dt / 150)
      camera.current.x += state.vx * dt
      camera.current.y += state.vy * dt
      paint()
      if (Math.hypot(state.vx, state.vy) > 0.02) frame.current = requestAnimationFrame(coast)
    }
    if (state.moved) frame.current = requestAnimationFrame(coast)
  }

  function reveal(button: HTMLButtonElement) {
    if (!viewport.current || !button.matches(':focus-visible')) return
    cancelAnimationFrame(frame.current)
    const bounds = viewport.current.getBoundingClientRect()
    const rect = button.getBoundingClientRect()
    camera.current.x += Math.max(0, bounds.left - rect.left) - Math.max(0, rect.right - bounds.right)
    camera.current.y += Math.max(0, bounds.top - rect.top) - Math.max(0, rect.bottom - bounds.bottom)
    paint()
  }

  return {
    scene,
    ripple,
    reset,
    zoom,
    reveal,
    dragged: () => drag.current.moved,
    handlers: {
      ref: viewport,
      onPointerDown: down,
      onPointerMove: move,
      onPointerUp: release,
      onPointerCancel: release,
      onPointerLeave: settle,
    },
  }
}
