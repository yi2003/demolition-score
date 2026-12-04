import Matter from 'matter-js'
import { computeScore, type ScoreBreakdown } from './score'

export type DemolitionMode = 'ball' | 'blast' | 'cut' | 'push'

export type GameStats = {
  elapsedSec: number
  standing: number
  initial: number
  carsDamaged: number
  carsTotal: number
  methodsUsed: number
  messRatio: number
}

type LabelledBody = Matter.Body & {
  label: string
  plugin?: { kind?: string; floor?: number; carId?: number; originX?: number }
}

const WIDTH = 900
const HEIGHT = 560
const GROUND_Y = 500
const SAFE_LEFT = 220
const SAFE_RIGHT = 680

export class DemolitionGame {
  private engine: Matter.Engine
  private render: Matter.Render
  private runner: Matter.Runner
  private mouseConstraint: Matter.MouseConstraint
  private buildingBodies: Matter.Body[] = []
  private carBodies: Matter.Body[] = []
  private carDamaged = new Set<number>()
  private methodsUsed = new Set<DemolitionMode>()
  private mode: DemolitionMode = 'ball'
  private startedAt = performance.now()
  private ended = false
  private cranePivot: Matter.Body | null = null
  private wreckingBall: Matter.Body | null = null
  private craneConstraint: Matter.Constraint | null = null
  private blastMarkers: { x: number; y: number; body?: Matter.Body }[] = []
  private cutArmedFloor: number | null = null
  private initialBlockCount = 0
  private onStats?: (s: GameStats) => void
  private onEnd?: (score: ScoreBreakdown, stats: GameStats) => void
  private raf = 0
  private canvas: HTMLCanvasElement

  constructor(host: HTMLElement) {
    this.engine = Matter.Engine.create({
      gravity: { x: 0, y: 1.05, scale: 0.001 },
    })

    this.canvas = document.createElement('canvas')
    this.canvas.id = 'game-canvas'
    this.canvas.width = WIDTH
    this.canvas.height = HEIGHT
    host.appendChild(this.canvas)

    this.render = Matter.Render.create({
      canvas: this.canvas,
      engine: this.engine,
      options: {
        width: WIDTH,
        height: HEIGHT,
        wireframes: false,
        background: 'transparent',
        showAngleIndicator: false,
      },
    })

    this.runner = Matter.Runner.create()
    Matter.Runner.run(this.runner, this.engine)
    Matter.Render.run(this.render)

    const mouse = Matter.Mouse.create(this.canvas)
    // Fix mouse scaling for CSS-sized canvas
    ;(mouse as Matter.Mouse & { pixelRatio: number }).pixelRatio = 1
    this.mouseConstraint = Matter.MouseConstraint.create(this.engine, {
      mouse,
      constraint: {
        stiffness: 0.2,
        render: { visible: false },
      },
    })
    Matter.Composite.add(this.engine.world, this.mouseConstraint)
    this.render.mouse = mouse

    this.buildWorld()
    this.wireEvents()
    this.loopStats()
  }

  setMode(mode: DemolitionMode) {
    this.mode = mode
    this.methodsUsed.add(mode)
    this.cutArmedFloor = null
    this.updateBallInteract()
  }

  getMode() {
    return this.mode
  }

  onStatsUpdate(cb: (s: GameStats) => void) {
    this.onStats = cb
  }

  onGameEnd(cb: (score: ScoreBreakdown, stats: GameStats) => void) {
    this.onEnd = cb
  }

  reset() {
    this.ended = false
    this.carDamaged.clear()
    this.methodsUsed.clear()
    this.methodsUsed.add(this.mode)
    this.blastMarkers = []
    this.cutArmedFloor = null
    this.startedAt = performance.now()
    Matter.Composite.clear(this.engine.world, false)
    Matter.Composite.add(this.engine.world, this.mouseConstraint)
    this.buildingBodies = []
    this.carBodies = []
    this.cranePivot = null
    this.wreckingBall = null
    this.craneConstraint = null
    this.buildWorld()
    this.updateBallInteract()
  }

  finish() {
    if (this.ended) return
    this.ended = true
    const stats = this.collectStats()
    const score = computeScore({
      elapsedSec: stats.elapsedSec,
      initialBlocks: stats.initial,
      remainingStanding: stats.standing,
      carsDamaged: stats.carsDamaged,
      carsTotal: stats.carsTotal,
      methodsUsed: stats.methodsUsed,
      messRatio: stats.messRatio,
    })
    this.onEnd?.(score, stats)
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    Matter.Render.stop(this.render)
    Matter.Runner.stop(this.runner)
    Matter.Engine.clear(this.engine)
    this.canvas.remove()
  }

  private buildWorld() {
    const wallOpts = { isStatic: true, render: { fillStyle: '#334155' } }
    const ground = Matter.Bodies.rectangle(WIDTH / 2, GROUND_Y + 30, WIDTH + 200, 60, {
      ...wallOpts,
      label: 'ground',
      render: { fillStyle: '#4b6b34' },
      friction: 0.9,
    })
    const left = Matter.Bodies.rectangle(-30, HEIGHT / 2, 60, HEIGHT, wallOpts)
    const right = Matter.Bodies.rectangle(WIDTH + 30, HEIGHT / 2, 60, HEIGHT, wallOpts)

    // Building: stacked floors of bricks
    const floors = 7
    const cols = 5
    const brickW = 48
    const brickH = 28
    const gap = 2
    const buildingWidth = cols * (brickW + gap) - gap
    const baseX = WIDTH / 2 - buildingWidth / 2 + brickW / 2
    const baseY = GROUND_Y - brickH / 2

    const bricks: Matter.Body[] = []
    for (let f = 0; f < floors; f++) {
      for (let c = 0; c < cols; c++) {
        const x = baseX + c * (brickW + gap)
        const y = baseY - f * (brickH + gap)
        const shade = 150 + ((f + c) % 3) * 18
        const brick = Matter.Bodies.rectangle(x, y, brickW, brickH, {
          density: 0.0022,
          friction: 0.85,
          frictionStatic: 0.95,
          restitution: 0.05,
          chamfer: { radius: 2 },
          label: `brick-f${f}-c${c}`,
          render: {
            fillStyle: `rgb(${shade}, ${shade - 20}, ${shade - 40})`,
            strokeStyle: '#1e293b',
            lineWidth: 1,
          },
          plugin: { kind: 'brick', floor: f, originX: x },
        })
        bricks.push(brick)
      }
    }
    this.buildingBodies = bricks
    this.initialBlockCount = bricks.length

    // Two cars as collateral props
    const cars: Matter.Body[] = []
    const carSpecs = [
      { x: 120, color: '#dc2626', id: 0 },
      { x: 780, color: '#2563eb', id: 1 },
    ]
    for (const spec of carSpecs) {
      const body = Matter.Bodies.rectangle(spec.x, GROUND_Y - 18, 70, 28, {
        density: 0.003,
        friction: 0.8,
        restitution: 0.1,
        label: `car-${spec.id}`,
        chamfer: { radius: 6 },
        render: { fillStyle: spec.color, strokeStyle: '#0f172a', lineWidth: 1 },
        plugin: { kind: 'car', carId: spec.id, originX: spec.x },
      })
      cars.push(body)
    }
    this.carBodies = cars

    // Crane + wrecking ball on the left
    this.cranePivot = Matter.Bodies.circle(260, 70, 10, {
      isStatic: true,
      label: 'crane-pivot',
      render: { fillStyle: '#fbbf24' },
    })
    this.wreckingBall = Matter.Bodies.circle(260, 260, 28, {
      density: 0.05,
      frictionAir: 0.01,
      restitution: 0.2,
      label: 'wrecking-ball',
      render: { fillStyle: '#64748b', strokeStyle: '#0f172a', lineWidth: 2 },
      plugin: { kind: 'ball' },
    })
    this.craneConstraint = Matter.Constraint.create({
      bodyA: this.cranePivot,
      bodyB: this.wreckingBall,
      length: 190,
      stiffness: 0.9,
      damping: 0.05,
      render: { strokeStyle: '#cbd5e1', lineWidth: 2, type: 'line' },
    })

    // Crane tower visual (static)
    const craneMast = Matter.Bodies.rectangle(200, 260, 16, 420, {
      isStatic: true,
      collisionFilter: { mask: 0 },
      render: { fillStyle: '#eab308' },
      label: 'crane-mast',
    })
    const craneArm = Matter.Bodies.rectangle(255, 70, 130, 12, {
      isStatic: true,
      collisionFilter: { mask: 0 },
      render: { fillStyle: '#eab308' },
      label: 'crane-arm',
    })

    Matter.Composite.add(this.engine.world, [
      ground,
      left,
      right,
      ...bricks,
      ...cars,
      craneMast,
      craneArm,
      this.cranePivot,
      this.wreckingBall,
      this.craneConstraint,
    ])

    this.updateBallInteract()
  }

  private updateBallInteract() {
    if (!this.wreckingBall) return
    // Only allow dragging the ball in ball mode
    this.wreckingBall.collisionFilter.group = 0
    if (this.mode === 'ball') {
      this.mouseConstraint.collisionFilter.mask = 0xffffffff
    }
  }

  private wireEvents() {
    Matter.Events.on(this.engine, 'collisionStart', (ev) => {
      for (const pair of ev.pairs) {
        this.checkCarHit(pair.bodyA)
        this.checkCarHit(pair.bodyB)
      }
    })

    Matter.Events.on(this.mouseConstraint, 'startdrag', (ev) => {
      const body = (ev as unknown as { body: Matter.Body }).body
      if (this.ended || this.mode !== 'ball' || body?.label !== 'wrecking-ball') {
        // Cancel drag for non-ball / ended
        const mc = this.mouseConstraint as unknown as {
          body: Matter.Body | null
          constraint: { bodyB: Matter.Body | null }
        }
        mc.constraint.bodyB = null
        mc.body = null
        return
      }
      this.methodsUsed.add('ball')
    })

    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.ended) return
      const { x, y } = this.canvasPoint(e)
      if (this.mode === 'blast') this.placeCharge(x, y)
      else if (this.mode === 'cut') this.cutAt(x, y)
      else if (this.mode === 'push') this.pushAt(x, y)
    })

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault())

    // Draw blast markers / cut highlight after Matter render
    Matter.Events.on(this.render, 'afterRender', () => {
      const ctx = this.render.context
      for (const m of this.blastMarkers) {
        ctx.beginPath()
        ctx.arc(m.x, m.y, 14, 0, Math.PI * 2)
        ctx.fillStyle = 'rgba(239,68,68,0.85)'
        ctx.fill()
        ctx.strokeStyle = '#fecaca'
        ctx.lineWidth = 2
        ctx.stroke()
        ctx.fillStyle = '#fff'
        ctx.font = 'bold 12px sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText('💣', m.x, m.y + 1)
      }

      if (this.mode === 'cut' && this.cutArmedFloor !== null) {
        const y = GROUND_Y - this.cutArmedFloor * 30 - 14
        ctx.fillStyle = 'rgba(250, 204, 21, 0.25)'
        ctx.fillRect(WIDTH / 2 - 140, y - 16, 280, 32)
        ctx.strokeStyle = '#facc15'
        ctx.strokeRect(WIDTH / 2 - 140, y - 16, 280, 32)
      }

      // Safe zone dashed lines
      ctx.setLineDash([6, 6])
      ctx.strokeStyle = 'rgba(255,255,255,0.25)'
      ctx.beginPath()
      ctx.moveTo(SAFE_LEFT, 40)
      ctx.lineTo(SAFE_LEFT, GROUND_Y)
      ctx.moveTo(SAFE_RIGHT, 40)
      ctx.lineTo(SAFE_RIGHT, GROUND_Y)
      ctx.stroke()
      ctx.setLineDash([])
    })
  }

  private canvasPoint(e: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect()
    const scaleX = this.canvas.width / rect.width
    const scaleY = this.canvas.height / rect.height
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    }
  }

  private placeCharge(x: number, y: number) {
    if (this.blastMarkers.length >= 4) this.blastMarkers.shift()
    this.blastMarkers.push({ x, y })
    this.methodsUsed.add('blast')
  }

  /** Detonate all placed charges */
  detonate() {
    if (this.ended || this.blastMarkers.length === 0) return
    this.methodsUsed.add('blast')
    const markers = [...this.blastMarkers]
    this.blastMarkers = []
    for (const m of markers) {
      const bodies = Matter.Composite.allBodies(this.engine.world)
      for (const body of bodies) {
        if (body.isStatic) continue
        const dx = body.position.x - m.x
        const dy = body.position.y - m.y
        const dist = Math.hypot(dx, dy) || 1
        if (dist > 160) continue
        const force = (1 - dist / 160) * 0.12
        Matter.Body.applyForce(body, body.position, {
          x: (dx / dist) * force,
          y: (dy / dist) * force - 0.04,
        })
      }
    }
  }

  private cutAt(x: number, y: number) {
    this.methodsUsed.add('cut')
    // Find nearest brick floor and remove a middle support column
    let best: Matter.Body | null = null
    let bestDist = Infinity
    for (const b of this.buildingBodies) {
      if (!Matter.Composite.get(this.engine.world, b.id, 'body')) continue
      const d = Math.hypot(b.position.x - x, b.position.y - y)
      if (d < bestDist) {
        bestDist = d
        best = b
      }
    }
    if (!best || bestDist > 80) return
    const floor = (best as LabelledBody).plugin?.floor ?? 0
    this.cutArmedFloor = floor

    // Remove center-ish bricks on that floor (抽梁)
    const victims = this.buildingBodies.filter((b) => {
      if (!Matter.Composite.get(this.engine.world, b.id, 'body')) return false
      const p = b as LabelledBody
      return p.plugin?.floor === floor && Math.abs(b.position.x - WIDTH / 2) < 80
    })
    for (const v of victims) {
      Matter.Composite.remove(this.engine.world, v)
    }
    // Nudge upper floors so they start falling
    for (const b of this.buildingBodies) {
      const p = b as LabelledBody
      if ((p.plugin?.floor ?? -1) > floor && Matter.Composite.get(this.engine.world, b.id, 'body')) {
        Matter.Body.setVelocity(b, { x: (Math.random() - 0.5) * 0.8, y: 0.2 })
      }
    }
  }

  private pushAt(x: number, y: number) {
    this.methodsUsed.add('push')
    const bodies = Matter.Query.point(Matter.Composite.allBodies(this.engine.world), { x, y })
    for (const body of bodies) {
      if (body.isStatic) continue
      const dir = x < WIDTH / 2 ? 1 : -1
      Matter.Body.applyForce(body, body.position, { x: dir * 0.08, y: -0.02 })
    }
    // Also impulse nearby bricks
    for (const b of this.buildingBodies) {
      if (!Matter.Composite.get(this.engine.world, b.id, 'body')) continue
      const d = Math.hypot(b.position.x - x, b.position.y - y)
      if (d < 70) {
        const dir = x < WIDTH / 2 ? 1 : -1
        Matter.Body.applyForce(b, b.position, { x: dir * 0.05, y: -0.015 })
      }
    }
  }

  private checkCarHit(body: Matter.Body) {
    const p = body as LabelledBody
    if (p.plugin?.kind !== 'car' || p.plugin.carId === undefined) return
    // Damaged if significantly moved or rotating fast / hit hard
    const origin = p.plugin.originX ?? body.position.x
    if (Math.abs(body.position.x - origin) > 25 || Math.abs(body.angle) > 0.35) {
      this.carDamaged.add(p.plugin.carId)
      body.render.fillStyle = '#78716c'
    }
  }

  private countStanding(): number {
    let n = 0
    for (const b of this.buildingBodies) {
      if (!Matter.Composite.get(this.engine.world, b.id, 'body')) continue
      // Consider "standing" if still roughly upright and above ground pad
      if (b.position.y < GROUND_Y - 10 && Math.abs(b.angle) < 0.7) n++
    }
    return n
  }

  private messRatio(): number {
    let out = 0
    let total = 0
    for (const b of this.buildingBodies) {
      if (!Matter.Composite.get(this.engine.world, b.id, 'body')) continue
      total++
      if (b.position.x < SAFE_LEFT || b.position.x > SAFE_RIGHT) out++
    }
    return total === 0 ? 0 : out / total
  }

  collectStats(): GameStats {
    // Refresh car damage from positions
    for (const car of this.carBodies) {
      this.checkCarHit(car)
    }
    return {
      elapsedSec: (performance.now() - this.startedAt) / 1000,
      standing: this.countStanding(),
      initial: this.initialBlockCount,
      carsDamaged: this.carDamaged.size,
      carsTotal: this.carBodies.length,
      methodsUsed: this.methodsUsed.size,
      messRatio: this.messRatio(),
    }
  }

  private loopStats() {
    const tick = () => {
      if (!this.ended) {
        const stats = this.collectStats()
        this.onStats?.(stats)
        // Auto-end when mostly demolished and debris settled a bit
        if (stats.elapsedSec > 8 && stats.standing <= Math.max(2, stats.initial * 0.12)) {
          const moving = Matter.Composite.allBodies(this.engine.world).some(
            (b) => !b.isStatic && (Math.hypot(b.velocity.x, b.velocity.y) > 0.35),
          )
          if (!moving) this.finish()
        }
      }
      this.raf = requestAnimationFrame(tick)
    }
    this.raf = requestAnimationFrame(tick)
  }
}
