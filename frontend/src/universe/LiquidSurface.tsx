import { memo, useEffect, useRef } from 'react'

const vertex = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 2. : 0., gl_VertexID == 2 ? 2. : 0.);
  uv = vec2(p.x, 1. - p.y);
  gl_Position = vec4(2. * p - 1., 0., 1.);
}`

const capacity = 64
const fragment = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform vec2 size;
uniform vec4 stops[${capacity}];
uniform int count;
uniform vec3 focus;
uniform vec3 touchPoint;
uniform vec3 impulse;
uniform float time;

// Smooth union in trail coordinates. Only adjacent visits contribute a neck.
vec3 sphere(vec2 v, float radius) {
  float len = max(.00001, length(v));
  return vec3(len - radius, v / len);
}
vec3 merge(vec3 a, vec3 b, float width) {
  float blend = clamp(.5 + .5 * (a.x - b.x) / width, 0., 1.);
  vec3 field = mix(a, b, blend);
  field.x -= width * blend * (1. - blend);
  return field;
}

void main() {
  vec2 p = uv * size;
  vec2 q = p + .016 * sin(p.yx * 6. + time) + .009 * cos(p * 9. - time);
  vec3 field = vec3(100.);
  vec3 glass = vec3(100.);
  for (int i = 0; i < count; ++i) {
    vec4 s = stops[i];
    vec3 lobe = sphere(q - s.xy, s.z + .044);
    glass = merge(glass, sphere(p - s.xy, .83 * s.z), .085);
    if (s.w > 0.) {
      vec4 prev = stops[i - 1];
      vec3 neck = sphere(q - .5 * (s.xy + prev.xy), .122 + .026 * sin(time + float(i)));
      field = merge(field, neck, .31);
      field = merge(field, lobe, .36);
    } else if (lobe.x < field.x) {
      field = lobe;
    }
  }
  vec2 delta = p - touchPoint.xy;
  float pull = touchPoint.z * .105 * exp(-6. * dot(delta, delta));
  float radius = distance(p, impulse.xy);
  float wave = (radius - impulse.z * 1.6) * 9.;
  float pulse = exp(-wave * wave) * exp(-impulse.z * 1.8);
  float d = field.x - pull - .085 * pulse;

  // Analytic gradients keep narrow strip reflections smooth at phone resolution.
  float depth = max(0., -d);
  vec2 grad = (field.yz + 12. * pull * delta) * (.21 / sqrt(depth + .0001));
  grad += pulse * (p - impulse.xy) * 1.5;
  grad -= glass.yz * 1.65 * exp(-max(glass.x, 0.) * 21.);
  grad += .08 * sin(q.yx * 12. + time);
  vec3 n = normalize(vec3(grad, 1.));
  vec3 r = reflect(vec3(0., 0., -1.), n);
  float aa = max(fwidth(d), .0001);
  float mask = 1. - smoothstep(-aa, aa, d);
  if (mask == 0.) { color = vec4(0.); return; }

  // Soft overhead panel, black flags and a moving strip of light.
  float sky = r.y + .22 * r.x + .12 * sin(4. * r.x + time);
  vec3 pearl = mix(vec3(.18,.20,.22), vec3(.98,.99,.95), smoothstep(-.18,.12,-sky));
  pearl += vec3(.57,.59,.62) * smoothstep(.34,.9,sky);
  pearl *= .35 + .65 * smoothstep(.02,.25,abs(sky + .31));
  pearl += .82 * exp(-155. * pow(abs(sky - .38), 2.));
  pearl += .73 * smoothstep(.78,.98,abs(r.x));
  pearl += .25 * vec3(.65,.84,1.) * pow(1. - n.z, 2.);
  float selected = 1. - smoothstep(focus.z, focus.z + .22, distance(p, focus.xy));
  vec3 lime = vec3(.75, 1., .08);
  pearl = mix(pearl, lime * (.33 + .78 * pearl.g), selected * .83);
  pearl = mix(pearl, lime, min(1., pulse + pull * 5.));
  pearl += .26 * smoothstep(.82,1.,-r.y);
  pearl = mix(pearl, mix(vec3(1.), lime, selected), exp(-depth * 114.));
  color = vec4(pearl, mask);
}`

type Stop = { id: string; x: number; y: number; r: number; connected: boolean }

function createProgram(gl: WebGL2RenderingContext) {
  const program = gl.createProgram()
  if (!program) return null
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)
    if (!shader) {
      gl.deleteProgram(program)
      return null
    }
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program
  gl.deleteProgram(program)
  return null
}

type SurfaceProps = { stops: Stop[]; activeId: string; width: number; height: number; step: number }

function Surface({ stops, activeId, width, height, step }: SurfaceProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const focus = useRef<Stop | undefined>(undefined)
  const wake = useRef<() => void>(() => {})
  useEffect(() => {
    focus.current = stops.find((s) => s.id === activeId)
    wake.current()
  }, [activeId, stops])

  useEffect(() => {
    const el = canvas.current!
    const scene = el.parentElement!
    const viewport = scene.parentElement!
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    if (stops.length > capacity) return
    const gl = el.getContext('webgl2', { alpha: true, premultipliedAlpha: false, antialias: false })
    if (!gl) return
    let frame = 0
    let program: WebGLProgram | null = null
    let last = 0
    let end = 0
    let strength = 0
    let target = 0
    let x = 0
    let y = 0
    let hit = -5000
    let hitX = 0
    let hitY = 0
    let draw: (now: number) => void

    function start() {
      if (!program || document.hidden) return
      end = motion.matches ? 0 : performance.now() + 2200
      if (!frame) frame = requestAnimationFrame(draw)
    }
    function stop() {
      cancelAnimationFrame(frame)
      frame = 0
      target = strength = 0
    }
    function visibility() {
      stop()
      start()
    }
    function init() {
      if (!gl) return
      program = createProgram(gl)
      if (!program) return
      const density = Math.min(devicePixelRatio, 2, 1920 / (Math.max(width, height) * step))
      el.width = Math.round(width * step * density)
      el.height = Math.round(height * step * density)
      gl.viewport(0, 0, el.width, el.height)
      gl.useProgram(program)
      const linked = program
      const uniform = (name: string) => gl.getUniformLocation(linked, name)
      gl.uniform2f(uniform('size'), width, height)
      gl.uniform1i(uniform('count'), stops.length)
      const geometry = uniform('stops[0]')
      const data = new Float32Array(stops.flatMap((s) => [s.x, s.y, s.r, Number(s.connected)]))
      const buttons = scene.querySelectorAll('button')
      const impulse = uniform('impulse')
      const clock = uniform('time')
      const selected = uniform('focus')
      const pointer = uniform('touchPoint')
      let phase = 0
      draw = (now) => {
        frame = 0
        const dt = Math.min(50, now - last)
        last = now
        phase = motion.matches ? 0 : phase + dt * 0.0012 * Math.min(1, Math.max(0, end - now) / 900)
        strength += (target - strength) * (1 - Math.exp(-dt / 100))
        const s = focus.current
        const held = scene.querySelector('[data-held]')
        const hover = motion.matches ? null : held ?? scene.querySelector('button:is(:hover, :focus-visible)')
        // Follow the same elastic displacement as the DOM hit target, including
        // its return transition, rather than sliding the photo off its surface.
        for (let i = 0; i < stops.length; i++) {
          const stop = stops[i]
          const button = buttons[i]
          const j = i * 4
          if (button === held || Math.abs(data[j] - stop.x) + Math.abs(data[j + 1] - stop.y) > 0.0001) {
            const [dx, dy] = getComputedStyle(button).translate.split(' ').map(parseFloat)
            data[j] = stop.x + (dx || 0) / step
            data[j + 1] = stop.y + (dy || 0) / step
          }
          const scale = button === hover ? (held ? 0.94 : 1.14) : 1
          data[j + 2] += (stop.r * scale - data[j + 2]) * (motion.matches ? 1 : 1 - Math.exp(-dt / 85))
          if (stop === s) gl.uniform3f(selected, data[j], data[j + 1], data[j + 2])
        }
        if (!s) gl.uniform3f(selected, -10, -10, 0)
        gl.uniform4fv(geometry, data)
        gl.uniform3f(impulse, hitX, hitY, motion.matches ? 10 : Math.max(0, now - hit) * 0.001)
        gl.uniform3f(pointer, x, y, strength)
        gl.uniform1f(clock, phase)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        el.dataset.ready = ''
        if (now < end) frame = requestAnimationFrame(draw)
      }
      start()
    }
    function move(e: PointerEvent) {
      if (motion.matches) return
      const rect = scene.getBoundingClientRect()
      x = (width * (e.clientX - rect.left)) / rect.width
      y = (height * (e.clientY - rect.top)) / rect.height
      if (e.type === 'pointerdown') {
        hit = performance.now()
        hitX = x
        hitY = y
      }
      target = 1
      start()
    }
    function leave() {
      target = 0
      start()
    }
    function lost(e: Event) {
      e.preventDefault()
      stop()
      program = null
      el.removeAttribute('data-ready')
    }
    init()
    wake.current = start
    viewport.addEventListener('pointermove', move)
    viewport.addEventListener('pointerdown', move)
    viewport.addEventListener('pointerleave', leave)
    viewport.addEventListener('pointerup', leave)
    viewport.addEventListener('pointercancel', leave)
    viewport.addEventListener('focusin', start)
    viewport.addEventListener('focusout', start)
    el.addEventListener('webglcontextlost', lost)
    el.addEventListener('webglcontextrestored', init)
    document.addEventListener('visibilitychange', visibility)
    motion.addEventListener('change', visibility)
    return () => {
      stop()
      wake.current = () => {}
      el.removeAttribute('data-ready')
      if (program) gl.deleteProgram(program)
      viewport.removeEventListener('pointermove', move)
      viewport.removeEventListener('pointerdown', move)
      viewport.removeEventListener('pointerleave', leave)
      viewport.removeEventListener('pointerup', leave)
      viewport.removeEventListener('pointercancel', leave)
      viewport.removeEventListener('focusin', start)
      viewport.removeEventListener('focusout', start)
      el.removeEventListener('webglcontextlost', lost)
      el.removeEventListener('webglcontextrestored', init)
      document.removeEventListener('visibilitychange', visibility)
      motion.removeEventListener('change', visibility)
    }
  }, [width, height, step, stops])

  return <canvas ref={canvas} aria-hidden="true" />
}

// The player can recreate the path on every playback update. Only geometry and
// selection matter to the shader; media and text live in the DOM.
export const LiquidSurface = memo(
  Surface,
  (a, b) =>
    a.width === b.width &&
    a.height === b.height &&
    a.step === b.step &&
    a.activeId === b.activeId &&
    a.stops.length === b.stops.length &&
    a.stops.every((s, i) => {
      const next = b.stops[i]
      return (
        s.id === next.id &&
        s.x === next.x &&
        s.y === next.y &&
        s.r === next.r &&
        s.connected === next.connected
      )
    }),
)
