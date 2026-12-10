// Crypt Runner - an original-code run-and-gun arcade homage.
// Every sprite, level, rule and sound is generated here. No external assets.

const W = 960
const H = 540
const BEST_KEY = 'cryptrunner-best'
const GRAVITY = 1650
const RUN_SPEED = 224
const JUMP_SPEED = 560
const MAX_SPEARS = 3
const FIRE_COOLDOWN = 0.27

type Mode = 'title' | 'playing' | 'paused' | 'over'
type Rect = { x: number; y: number; w: number; h: number }
type Platform = Rect & { style: 'ground' | 'slab' }
type EnemyKind = 'shambler' | 'wing' | 'caster'
type Enemy = {
  kind: EnemyKind
  x: number
  y: number
  w: number
  h: number
  vx: number
  vy: number
  baseX: number
  baseY: number
  minX: number
  maxX: number
  hp: number
  dir: number
  timer: number
  phase: number
  swoop: number
  flash: number
  points: number
}
type EnemySpawn = { kind: EnemyKind; x: number; y: number; min?: number; max?: number }
type Spear = { x: number; y: number; vx: number; life: number }
type Hazard = { x: number; y: number; w: number; h: number; vx: number; vy: number; life: number; big: boolean }
type Particle = { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string }
type Pickup = { x: number; y: number; tier: number; bob: number; taken: boolean }
type Boss = {
  x: number
  y: number
  w: number
  h: number
  baseY: number
  hp: number
  maxHp: number
  state: 'dormant' | 'idle' | 'windup' | 'air' | 'spread' | 'recover'
  timer: number
  dir: number
  vy: number
  phase: number
  flash: number
  roared: boolean
}
type Level = {
  name: string
  subtitle: string
  width: number
  time: number
  platforms: Platform[]
  enemies: EnemySpawn[]
  pickups: Pickup[]
  bossX: number
}

const ARMOR_NAMES = ['RAGS', 'BRONZE', 'SILVER', 'GOLD']
const ARMOR_COLORS = ['#8c8175', '#c98245', '#d3dce6', '#ffd76a']
const ARMOR_HITS = [1, 2, 3, 4]

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id)
  if (!node) throw new Error(`Missing element: ${id}`)
  return node as T
}

const canvas = el<HTMLCanvasElement>('game-canvas')
canvas.width = W
canvas.height = H
const maybeCtx = canvas.getContext('2d')
if (!maybeCtx) throw new Error('Canvas 2D unavailable')
const ctx: CanvasRenderingContext2D = maybeCtx

const hud = el<HTMLDivElement>('hud')
const hudScore = el<HTMLSpanElement>('hud-score')
const hudLevel = el<HTMLSpanElement>('hud-level')
const hudTime = el<HTMLSpanElement>('hud-time')
const hudBest = el<HTMLSpanElement>('hud-best')
const hudLives = el<HTMLDivElement>('hud-lives')
const hudArmor = el<HTMLDivElement>('hud-armor')
const btnMute = el<HTMLButtonElement>('btn-mute')
const btnPause = el<HTMLButtonElement>('btn-pause')
const titleScreen = el<HTMLElement>('screen-title')
const howScreen = el<HTMLElement>('screen-how')
const overScreen = el<HTMLElement>('screen-over')
const pauseScreen = el<HTMLElement>('screen-pause')
const banner = el<HTMLDivElement>('banner')
const bannerTitle = el<HTMLHeadingElement>('banner-title')
const bannerSub = el<HTMLParagraphElement>('banner-sub')
const finalScore = el<HTMLSpanElement>('final-score')
const finalLevel = el<HTMLSpanElement>('final-level')
const finalBest = el<HTMLSpanElement>('final-best')

class Synth {
  private context: AudioContext | null = null
  private master: GainNode | null = null
  private noise: AudioBuffer | null = null
  muted = false

  unlock(): void {
    if (!this.context) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return
      this.context = new Ctor()
      this.master = this.context.createGain()
      this.master.gain.value = this.muted ? 0 : 0.3
      this.master.connect(this.context.destination)
      const buffer = this.context.createBuffer(1, Math.floor(this.context.sampleRate * 0.6), this.context.sampleRate)
      const data = buffer.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
      this.noise = buffer
    }
    if (this.context.state === 'suspended') void this.context.resume()
  }

  setMuted(value: boolean): void {
    this.muted = value
    if (this.master && this.context) this.master.gain.setTargetAtTime(value ? 0 : 0.3, this.context.currentTime, 0.02)
  }

  private tone(from: number, to: number, duration: number, type: OscillatorType, volume: number): void {
    const ac = this.context
    if (!ac || !this.master || this.muted) return
    const osc = ac.createOscillator()
    const gain = ac.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(from, ac.currentTime)
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, to), ac.currentTime + duration)
    gain.gain.setValueAtTime(volume, ac.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + duration)
    osc.connect(gain).connect(this.master)
    osc.start()
    osc.stop(ac.currentTime + duration + 0.02)
  }

  private burst(duration: number, cutoff: number, volume: number): void {
    const ac = this.context
    if (!ac || !this.master || !this.noise || this.muted) return
    const src = ac.createBufferSource()
    const filter = ac.createBiquadFilter()
    const gain = ac.createGain()
    src.buffer = this.noise
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(cutoff, ac.currentTime)
    filter.frequency.exponentialRampToValueAtTime(160, ac.currentTime + duration)
    gain.gain.setValueAtTime(volume, ac.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + duration)
    src.connect(filter).connect(gain).connect(this.master)
    src.start()
    src.stop(ac.currentTime + duration + 0.02)
  }

  throwLance(): void {
    this.tone(920, 210, 0.12, 'square', 0.085)
  }

  jump(): void {
    this.tone(260, 610, 0.14, 'triangle', 0.1)
  }

  clang(tier: number): void {
    const pitches = [210, 490, 760, 1080]
    this.tone(pitches[tier], pitches[tier] * 0.55, 0.18, 'square', 0.12)
    this.burst(0.13, 2800 + tier * 900, 0.12)
  }

  enemyDown(): void {
    this.burst(0.22, 1500, 0.16)
    this.tone(180, 60, 0.2, 'sawtooth', 0.09)
  }

  pickup(): void {
    this.tone(620, 940, 0.1, 'sine', 0.12)
    this.tone(940, 1280, 0.12, 'sine', 0.09)
  }

  roar(): void {
    this.tone(110, 52, 0.7, 'sawtooth', 0.17)
    this.burst(0.75, 700, 0.2)
  }

  boom(): void {
    this.burst(0.42, 1200, 0.28)
    this.tone(90, 40, 0.35, 'triangle', 0.13)
  }

  clear(): void {
    this.tone(520, 780, 0.16, 'square', 0.1)
    this.tone(780, 1180, 0.2, 'square', 0.09)
  }
}

const synth = new Synth()

function loadBest(): number {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0
  } catch {
    return 0
  }
}

function saveBest(value: number): void {
  try {
    localStorage.setItem(BEST_KEY, String(value))
  } catch {
    // Storage disabled: the run still scores for this session.
  }
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value))
}

function ground(y: number, x: number, w: number): Platform {
  return { x, y, w, h: H - y, style: 'ground' }
}

function slab(x: number, y: number, w: number): Platform {
  return { x, y, w, h: 18, style: 'slab' }
}

function spawn(kind: EnemyKind, x: number, y: number, min?: number, max?: number): EnemySpawn {
  return { kind, x, y, min, max }
}

function buildLevel(number: number, loop: number): Level {
  const hard = loop - 1
  const bonus: EnemySpawn[] = hard > 0
    ? [
        spawn('shambler', 1280, 428, 1240, 1420),
        spawn('wing', 1560, 250),
        spawn('caster', 2380, 428),
      ]
    : []
  if (number === 1) {
    return {
      name: 'MOSS GATE',
      subtitle: 'I',
      width: 2440,
      time: 120,
      platforms: [
        ground(470, 0, 1080),
        ground(470, 1200, 1240),
        slab(420, 384, 170),
        slab(720, 328, 160),
        slab(1000, 390, 130),
        slab(1420, 360, 180),
        slab(1720, 302, 150),
        slab(2020, 384, 160),
      ],
      enemies: [
        spawn('shambler', 320, 428, 190, 460),
        spawn('shambler', 760, 428, 620, 930),
        spawn('wing', 600, 250),
        spawn('caster', 1010, 428),
        spawn('shambler', 1360, 428, 1260, 1500),
        spawn('wing', 1660, 230),
        spawn('shambler', 1880, 428, 1760, 2050),
        spawn('caster', 2140, 428),
        ...bonus,
      ],
      pickups: [
        { x: 500, y: 344, tier: 2, bob: 0, taken: false },
        { x: 1500, y: 320, tier: 2, bob: 1.2, taken: false },
      ],
      bossX: 2250,
    }
  }
  if (number === 2) {
    return {
      name: 'BONE GALLERY',
      subtitle: 'II',
      width: 2940,
      time: 130,
      platforms: [
        ground(470, 0, 820),
        ground(470, 940, 640),
        ground(470, 1700, 520),
        ground(470, 2340, 600),
        slab(260, 370, 150),
        slab(540, 300, 170),
        slab(860, 382, 150),
        slab(1160, 326, 180),
        slab(1460, 372, 160),
        slab(1780, 300, 170),
        slab(2100, 372, 160),
        slab(2440, 320, 170),
      ],
      enemies: [
        spawn('shambler', 280, 428, 150, 430),
        spawn('wing', 520, 220),
        spawn('shambler', 700, 428, 580, 790),
        spawn('caster', 1030, 428),
        spawn('shambler', 1220, 428, 980, 1430),
        spawn('wing', 1420, 240),
        spawn('caster', 1810, 428),
        spawn('shambler', 2010, 428, 1750, 2160),
        spawn('wing', 2240, 230),
        spawn('caster', 2520, 428),
        spawn('shambler', 2700, 428, 2420, 2820),
        ...bonus,
      ],
      pickups: [
        { x: 620, y: 260, tier: 3, bob: 0, taken: false },
        { x: 1500, y: 332, tier: 2, bob: 1.8, taken: false },
        { x: 2480, y: 280, tier: 3, bob: 0.7, taken: false },
      ],
      bossX: 2750,
    }
  }
  return {
    name: 'EMBER VAULT',
    subtitle: 'III',
    width: 3320,
    time: 140,
    platforms: [
      ground(470, 0, 700),
      ground(470, 840, 500),
      ground(470, 1480, 460),
      ground(470, 2100, 560),
      ground(470, 2800, 520),
      slab(220, 372, 150),
      slab(480, 300, 170),
      slab(780, 372, 150),
      slab(1060, 306, 180),
      slab(1340, 372, 150),
      slab(1600, 292, 170),
      slab(1900, 364, 150),
      slab(2200, 300, 180),
      slab(2540, 364, 150),
      slab(2880, 306, 170),
    ],
    enemies: [
      spawn('shambler', 260, 428, 130, 430),
      spawn('wing', 460, 230),
      spawn('caster', 620, 428),
      spawn('shambler', 950, 428, 860, 1280),
      spawn('wing', 1180, 210),
      spawn('caster', 1360, 428),
      spawn('shambler', 1620, 428, 1500, 1880),
      spawn('wing', 1880, 240),
      spawn('caster', 2200, 428),
      spawn('shambler', 2380, 428, 2120, 2620),
      spawn('wing', 2640, 210),
      spawn('caster', 2900, 428),
      spawn('shambler', 3060, 428, 2820, 3260),
      ...bonus,
    ],
    pickups: [
      { x: 560, y: 260, tier: 2, bob: 0, taken: false },
      { x: 1100, y: 266, tier: 3, bob: 1.1, taken: false },
      { x: 2240, y: 260, tier: 3, bob: 2.2, taken: false },
    ],
    bossX: 3130,
  }
}

function makeEnemy(spawnData: EnemySpawn, loop: number): Enemy {
  const base = {
    x: spawnData.x,
    y: spawnData.y,
    baseX: spawnData.x,
    baseY: spawnData.y,
    minX: spawnData.min ?? spawnData.x - 60,
    maxX: spawnData.max ?? spawnData.x + 60,
    vx: 0,
    vy: 0,
    hp: 1,
    dir: -1,
    timer: 0.8 + Math.random() * 1.4,
    phase: Math.random() * Math.PI * 2,
    swoop: 0,
    flash: 0,
  }
  const hard = loop - 1
  if (spawnData.kind === 'shambler') {
    return { ...base, kind: 'shambler', w: 30, h: 42, hp: 2 + Math.floor(hard / 2), vx: -58 - hard * 8, points: 100 }
  }
  if (spawnData.kind === 'wing') {
    return { ...base, kind: 'wing', w: 34, h: 22, hp: 1 + Math.floor(hard / 3), points: 150 }
  }
  return { ...base, kind: 'caster', w: 30, h: 44, hp: 3 + hard, points: 220 }
}

const game = {
  mode: 'title' as Mode,
  clock: 0,
  score: 0,
  best: loadBest(),
  lives: 3,
  levelNo: 1,
  loop: 1,
  level: buildLevel(1, 1),
  time: 120,
  camera: 0,
  shake: 0,
  flash: 0,
  bannerTimer: 0,
  spears: [] as Spear[],
  hazards: [] as Hazard[],
  particles: [] as Particle[],
  enemies: [] as Enemy[],
  pickups: [] as Pickup[],
  boss: null as Boss | null,
  player: {
    x: 70,
    y: 428,
    w: 26,
    h: 42,
    vx: 0,
    vy: 0,
    dir: 1,
    onGround: false,
    coyote: 0,
    invuln: 0,
    armor: 1,
    hp: 2,
    walk: 0,
  },
}

const input = { left: false, right: false, jump: false, jumpQueued: false, fire: false, cooldown: 0 }

function setScreen(mode: Mode): void {
  game.mode = mode
  titleScreen.classList.toggle('hidden', mode !== 'title')
  howScreen.classList.add('hidden')
  overScreen.classList.toggle('hidden', mode !== 'over')
  pauseScreen.classList.toggle('hidden', mode !== 'paused')
  hud.classList.toggle('hidden', mode === 'title' || mode === 'over')
  btnPause.textContent = mode === 'paused' ? '▶' : 'II'
}

function showBanner(title: string, sub: string, seconds = 2.1): void {
  bannerTitle.textContent = title
  bannerSub.textContent = sub
  banner.classList.remove('hidden')
  game.bannerTimer = seconds
}

function hideBanner(): void {
  banner.classList.add('hidden')
  game.bannerTimer = 0
}

function startLevel(title?: string, sub?: string): void {
  game.level = buildLevel(game.levelNo, game.loop)
  const hard = game.loop - 1
  game.time = game.level.time
  game.camera = 0
  game.spears = []
  game.hazards = []
  game.particles = []
  game.enemies = game.level.enemies.map((data) => makeEnemy(data, game.loop))
  game.pickups = game.level.pickups.map((p) => ({ ...p, taken: false }))
  game.boss = {
    x: game.level.bossX,
    y: 358,
    w: 82,
    h: 112,
    baseY: 358,
    hp: 12 + game.levelNo * 3 + hard * 5,
    maxHp: 12 + game.levelNo * 3 + hard * 5,
    state: 'dormant',
    timer: 1.2,
    dir: -1,
    vy: 0,
    phase: 0,
    flash: 0,
    roared: false,
  }
  game.player.x = 70
  game.player.y = 428
  game.player.vx = 0
  game.player.vy = 0
  game.player.onGround = false
  game.player.coyote = 0
  game.player.invuln = 1.1
  game.player.dir = 1
  game.player.walk = 0
  input.cooldown = 0
  hideBanner()
  if (title) showBanner(title, sub ?? '')
  else showBanner(`CRYPT ${game.level.subtitle}`, game.level.name)
  updateHud()
}

function startRun(): void {
  synth.unlock()
  game.score = 0
  game.lives = 3
  game.levelNo = 1
  game.loop = 1
  game.player.armor = 1
  game.player.hp = ARMOR_HITS[1]
  startLevel()
  setScreen('playing')
}

function returnToTitle(): void {
  setScreen('title')
  hideBanner()
  updateHud()
}

function togglePause(): void {
  if (game.mode === 'playing') setScreen('paused')
  else if (game.mode === 'paused') setScreen('playing')
}

function toggleMute(): void {
  synth.unlock()
  synth.setMuted(!synth.muted)
  btnMute.textContent = synth.muted ? '×' : '♪'
}

function updateHud(): void {
  hudScore.textContent = String(game.score)
  hudLevel.textContent = `L${game.levelNo}${game.loop > 1 ? `+${game.loop - 1}` : ''}`
  hudTime.textContent = String(Math.max(0, Math.ceil(game.time)))
  hudBest.textContent = String(game.best)
  hudLives.textContent = '◆'.repeat(Math.max(0, game.lives))
  hudArmor.textContent = ARMOR_NAMES[game.player.armor]
  hudArmor.style.color = ARMOR_COLORS[game.player.armor]
}

function burst(x: number, y: number, color: string, count = 8, speed = 150): void {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2
    const force = speed * (0.35 + Math.random() * 0.75)
    const life = 0.25 + Math.random() * 0.4
    game.particles.push({
      x,
      y,
      vx: Math.cos(angle) * force,
      vy: Math.sin(angle) * force - 40,
      life,
      max: life,
      size: 2 + Math.floor(Math.random() * 3),
      color,
    })
  }
}

function playerRect(): Rect {
  return { x: game.player.x, y: game.player.y, w: game.player.w, h: game.player.h }
}

function addHazard(x: number, y: number, vx: number, vy: number, big = false): void {
  game.hazards.push({ x, y, w: big ? 16 : 10, h: big ? 16 : 10, vx, vy, life: 4.2, big })
}

function fireLance(): void {
  if (game.mode !== 'playing' || input.cooldown > 0 || game.spears.length >= MAX_SPEARS) return
  const p = game.player
  game.spears.push({ x: p.x + (p.dir > 0 ? p.w : -16), y: p.y + 16, vx: p.dir * 560, life: 1.35 })
  input.cooldown = FIRE_COOLDOWN
  synth.throwLance()
}

function releaseJump(): void {
  input.jump = false
  const p = game.player
  if (p.vy < -170) p.vy *= 0.45
}

function damagePlayer(sourceX: number): void {
  const p = game.player
  if (p.invuln > 0 || game.mode !== 'playing') return
  p.hp--
  if (p.hp <= 0) {
    p.armor--
    if (p.armor < 0) {
      loseLife('ARMOR BROKEN')
      return
    }
    p.hp = ARMOR_HITS[p.armor]
  }
  synth.clang(clamp(p.armor, 0, 3))
  p.invuln = 1.5
  p.vy = -230
  p.vx = 0
  p.x += p.x < sourceX ? -18 : 18
  p.x = clamp(p.x, 0, game.level.width - p.w)
  game.flash = 0.15
  game.shake = 0.24
  burst(p.x + p.w / 2, p.y + 20, ARMOR_COLORS[clamp(p.armor, 0, 3)], 12, 180)
  updateHud()
}

function loseLife(reason: string): void {
  game.lives--
  synth.boom()
  burst(game.player.x + 13, game.player.y + 20, '#e05c5c', 22, 240)
  game.flash = 0.35
  game.shake = 0.5
  if (game.lives <= 0) {
    if (game.score > game.best) {
      game.best = game.score
      saveBest(game.best)
    }
    finalScore.textContent = String(game.score)
    finalLevel.textContent = `L${game.levelNo}${game.loop > 1 ? `+${game.loop - 1}` : ''}`
    finalBest.textContent = String(game.best)
    setScreen('over')
    hideBanner()
    return
  }
  game.player.armor = 1
  game.player.hp = ARMOR_HITS[1]
  startLevel(reason, `${game.lives} ${game.lives === 1 ? 'LIFE' : 'LIVES'} LEFT`)
}

function completeLevel(): void {
  const bonus = Math.floor(game.time) * 10
  game.score += bonus
  synth.clear()
  if (game.score > game.best) {
    game.best = game.score
    saveBest(game.best)
  }
  if (game.levelNo >= 3) {
    game.levelNo = 1
    game.loop++
    startLevel('LOOP ' + game.loop, `TIME BONUS +${bonus} · THE CRYPT HARDENS`)
  } else {
    game.levelNo++
    startLevel(`CRYPT ${game.level.subtitle} CLEARED`, `TIME BONUS +${bonus}`)
  }
  updateHud()
}

function damageEnemy(enemy: Enemy, amount: number): void {
  enemy.hp -= amount
  enemy.flash = 0.12
  if (enemy.hp > 0) {
    burst(enemy.x + enemy.w / 2, enemy.y + enemy.h / 2, '#ffc857', 4, 110)
    return
  }
  game.score += enemy.points
  synth.enemyDown()
  burst(enemy.x + enemy.w / 2, enemy.y + enemy.h / 2, enemy.kind === 'wing' ? '#b7a6d8' : '#d9d0b8', 14, 190)
  const shard = { x: enemy.x + enemy.w / 2, y: enemy.y, tier: enemy.kind === 'caster' ? 2 : 1, bob: Math.random() * 6, taken: false }
  if (Math.random() < 0.38) game.pickups.push(shard)
  updateHud()
}

function updatePlayer(dt: number): void {
  const p = game.player
  const direction = (input.right ? 1 : 0) - (input.left ? 1 : 0)
  if (direction !== 0) p.dir = direction
  const targetVx = direction * RUN_SPEED
  p.vx += (targetVx - p.vx) * Math.min(1, dt * (p.onGround ? 14 : 7))
  if (p.invuln > 0) p.invuln -= dt

  if (input.jumpQueued && (p.onGround || p.coyote > 0)) {
    p.vy = -JUMP_SPEED
    p.onGround = false
    p.coyote = 0
    input.jumpQueued = false
    synth.jump()
    burst(p.x + 13, p.y + 40, '#6b6075', 5, 90)
  }
  if (input.jumpQueued) input.jumpQueued = false

  p.coyote = p.onGround ? 0.09 : Math.max(0, p.coyote - dt)
  p.x += p.vx * dt
  for (const platform of game.level.platforms) {
    if (!overlaps(playerRect(), platform)) continue
    if (p.vx > 0) p.x = platform.x - p.w
    else if (p.vx < 0) p.x = platform.x + platform.w
  }
  p.x = clamp(p.x, 0, game.level.width - p.w)

  p.vy += GRAVITY * dt
  p.y += p.vy * dt
  p.onGround = false
  for (const platform of game.level.platforms) {
    if (!overlaps(playerRect(), platform)) continue
    if (p.vy > 0) {
      p.y = platform.y - p.h
      p.vy = 0
      p.onGround = true
    } else if (p.vy < 0) {
      p.y = platform.y + platform.h
      p.vy = 0
    }
  }
  if (p.onGround && Math.abs(p.vx) > 20) p.walk += dt * Math.abs(p.vx) * 0.07
  if (p.y > H + 90) {
    loseLife('INTO THE PIT')
    return
  }
  if (input.fire) fireLance()
}

function updateSpears(dt: number): void {
  for (let i = game.spears.length - 1; i >= 0; i--) {
    const spear = game.spears[i]
    spear.x += spear.vx * dt
    spear.life -= dt
    let used = spear.life <= 0 || spear.x < game.camera - 60 || spear.x > game.camera + W + 60
    for (const enemy of game.enemies) {
      if (used) break
      const box = { x: spear.x, y: spear.y, w: 24, h: 6 }
      if (!overlaps(box, enemy)) continue
      damageEnemy(enemy, 1)
      used = true
    }
    if (!used && game.boss && game.boss.state !== 'dormant') {
      const box = { x: spear.x, y: spear.y, w: 24, h: 6 }
      if (overlaps(box, game.boss)) {
        game.boss.hp--
        game.boss.flash = 0.12
        game.score += 25
        burst(spear.x + 12, spear.y + 3, '#ffc857', 5, 120)
        used = true
        if (game.boss.hp <= 0) {
          game.score += 2000
          game.boss.state = 'dormant'
          game.boss = null
          synth.roar()
          synth.boom()
          game.shake = 0.6
          burst(game.level.bossX + 40, 410, '#e05c5c', 34, 260)
          showBanner('GUARDIAN FELLED', 'THE EXIT IS OPEN · RUN RIGHT', 2.4)
          updateHud()
        }
      }
    }
    if (used) game.spears.splice(i, 1)
  }
}

function updateEnemies(dt: number): void {
  const p = game.player
  for (const enemy of game.enemies) {
    if (enemy.flash > 0) enemy.flash -= dt
    if (enemy.kind === 'shambler') {
      enemy.x += enemy.vx * dt
      if (enemy.x < enemy.minX) {
        enemy.x = enemy.minX
        enemy.vx = Math.abs(enemy.vx)
      } else if (enemy.x > enemy.maxX) {
        enemy.x = enemy.maxX
        enemy.vx = -Math.abs(enemy.vx)
      }
    } else if (enemy.kind === 'wing') {
      enemy.timer -= dt
      if (enemy.swoop > 0) {
        enemy.swoop -= dt
        enemy.x += enemy.dir * 190 * dt
        enemy.vy += clamp((p.y - enemy.y) * 1.8, -220, 220) * dt * 2.2
        enemy.y += enemy.vy * dt
        enemy.y = clamp(enemy.y, 70, 420)
      } else {
        enemy.vy = 0
        if (enemy.timer <= 0 && Math.abs(p.x - enemy.x) < 420) {
          enemy.swoop = 1.05
          enemy.dir = p.x < enemy.x ? -1 : 1
          enemy.timer = 3.2
        }
        const drift = Math.sin(game.clock * 1.6 + enemy.phase) * 34 * dt
        enemy.x += drift
        enemy.y = enemy.baseY + Math.sin(game.clock * 3.3 + enemy.phase) * 18
      }
      enemy.x = clamp(enemy.x, 20, game.level.width - 60)
    } else {
      enemy.timer -= dt
      if (enemy.timer <= 0 && Math.abs(p.x - enemy.x) < 700) {
        enemy.timer = Math.max(0.9, 2.2 - game.loop * 0.14)
        const dx = p.x - enemy.x
        const dy = p.y - enemy.y
        const len = Math.hypot(dx, dy) || 1
        addHazard(enemy.x + 10, enemy.y + 6, (dx / len) * 205, (dy / len) * 205 - 40)
      }
    }
    if (overlaps(playerRect(), enemy)) damagePlayer(enemy.x + enemy.w / 2)
  }
}

function updateHazards(dt: number): void {
  for (let i = game.hazards.length - 1; i >= 0; i--) {
    const hazard = game.hazards[i]
    hazard.x += hazard.vx * dt
    hazard.y += hazard.vy * dt
    if (!hazard.big) hazard.vy += 60 * dt
    hazard.life -= dt
    let used = hazard.life <= 0 || hazard.y > H + 40 || hazard.x < game.camera - 80 || hazard.x > game.camera + W + 80
    if (!used && overlaps(playerRect(), hazard)) {
      damagePlayer(hazard.x)
      used = true
    }
    if (used) game.hazards.splice(i, 1)
  }
}

function updatePickups(dt: number): void {
  for (let i = game.pickups.length - 1; i >= 0; i--) {
    const pickup = game.pickups[i]
    pickup.bob += dt * 3
    if (overlaps(playerRect(), { x: pickup.x - 10, y: pickup.y - 10, w: 20, h: 20 })) {
      game.player.armor = Math.min(3, Math.max(game.player.armor, pickup.tier))
      game.player.hp = ARMOR_HITS[game.player.armor]
      game.score += 60
      synth.pickup()
      burst(pickup.x, pickup.y, ARMOR_COLORS[pickup.tier], 14, 170)
      updateHud()
      game.pickups.splice(i, 1)
    }
  }
}

function updateBoss(dt: number): void {
  const boss = game.boss
  if (!boss) return
  const p = game.player
  if (boss.state === 'dormant') {
    if (p.x > boss.x - 520) {
      boss.state = 'idle'
      boss.timer = 1.1
      if (!boss.roared) {
        boss.roared = true
        synth.roar()
        showBanner('CRYPT GUARDIAN', 'BREAK THE HORNED SHELL', 2.2)
      }
    }
    return
  }
  if (boss.flash > 0) boss.flash -= dt
  boss.timer -= dt
  if (boss.state === 'idle') {
    boss.dir = p.x < boss.x ? -1 : 1
    boss.x += boss.dir * 46 * dt
    if (boss.timer <= 0) {
      boss.phase++
      if (boss.phase % 2 === 0) {
        boss.state = 'windup'
        boss.timer = 0.65
      } else {
        boss.state = 'spread'
        boss.timer = 0.45
      }
    }
  } else if (boss.state === 'windup') {
    if (boss.timer <= 0) {
      boss.state = 'air'
      boss.vy = -610
      boss.dir = p.x < boss.x ? -1 : 1
      boss.timer = 2.4
    }
  } else if (boss.state === 'air') {
    boss.x += boss.dir * 190 * dt
    boss.vy += 1550 * dt
    boss.y += boss.vy * dt
    if (boss.y >= boss.baseY) {
      boss.y = boss.baseY
      boss.vy = 0
      boss.state = 'recover'
      boss.timer = 0.85
      game.shake = 0.45
      synth.boom()
      burst(boss.x + boss.w / 2, boss.baseY + boss.h, '#8d6b56', 18, 200)
      for (const offset of [-1, 1]) addHazard(boss.x + boss.w / 2, boss.baseY + boss.h - 14, offset * 250, -80, true)
    }
  } else if (boss.state === 'spread') {
    if (boss.timer <= 0) {
      const dx = p.x + 13 - (boss.x + boss.w / 2)
      const dy = p.y + 20 - (boss.y + 40)
      const base = Math.atan2(dy, dx)
      const count = 3 + Math.min(2, game.levelNo - 1)
      for (let i = 0; i < count; i++) {
        const angle = base + (i - (count - 1) / 2) * 0.24
        addHazard(boss.x + boss.w / 2, boss.y + 44, Math.cos(angle) * 245, Math.sin(angle) * 245, true)
      }
      synth.throwLance()
      boss.state = 'recover'
      boss.timer = 1.05
    }
  } else if (boss.state === 'recover' && boss.timer <= 0) {
    boss.state = 'idle'
    boss.timer = 1.25 - Math.min(0.45, game.loop * 0.1)
  }
  boss.x = clamp(boss.x, game.level.bossX - 420, game.level.width - boss.w - 20)
  if (overlaps(playerRect(), boss)) damagePlayer(boss.x + boss.w / 2)
}

function updateParticles(dt: number): void {
  for (let i = game.particles.length - 1; i >= 0; i--) {
    const particle = game.particles[i]
    particle.x += particle.vx * dt
    particle.y += particle.vy * dt
    particle.vy += 360 * dt
    particle.life -= dt
    if (particle.life <= 0) game.particles.splice(i, 1)
  }
}

function update(dt: number): void {
  if (game.bannerTimer > 0) {
    game.bannerTimer -= dt
    if (game.bannerTimer <= 0) hideBanner()
  }
  if (game.shake > 0) game.shake = Math.max(0, game.shake - dt)
  if (game.flash > 0) game.flash = Math.max(0, game.flash - dt)
  updateParticles(dt)
  if (game.mode !== 'playing') return

  game.time -= dt
  if (game.time <= 0) {
    loseLife('TIME EXPIRED')
    return
  }
  if (input.cooldown > 0) input.cooldown -= dt
  updatePlayer(dt)
  if (game.mode !== 'playing') return

  const target = clamp(game.player.x - W * 0.34, 0, game.level.width - W)
  game.camera = Math.max(game.camera, target)
  updateSpears(dt)
  updateEnemies(dt)
  updateHazards(dt)
  updatePickups(dt)
  updateBoss(dt)
  if (game.mode !== 'playing') return

  const exitX = game.level.width - 40
  if (!game.boss && game.player.x > exitX - 40 && game.player.x < exitX + 10) completeLevel()
  if (game.boss && game.player.x > game.level.width - 110) game.player.x = game.level.width - 110
  updateHud()
}

function pix(x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
}

function drawBackground(): void {
  const gradient = ctx.createLinearGradient(0, 0, 0, H)
  gradient.addColorStop(0, '#100b22')
  gradient.addColorStop(0.55, '#26162c')
  gradient.addColorStop(1, '#3b2330')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, W, H)

  const moonX = 760 - game.camera * 0.035
  pix(moonX, 56, 74, 74, '#d8c9a4')
  pix(moonX + 8, 64, 58, 58, '#e7dcc0')
  pix(moonX + 20, 76, 13, 8, '#b8aa8c')
  pix(moonX + 46, 92, 9, 7, '#b8aa8c')
  pix(moonX + 30, 106, 7, 5, '#b8aa8c')

  for (let i = 0; i < 42; i++) {
    const x = (i * 173 + 37 - game.camera * 0.06) % (W + 40)
    const y = 30 + (i * 61) % 210
    const alpha = 0.25 + ((i * 17) % 10) / 20
    ctx.globalAlpha = alpha
    pix(x, y, 2, 2, '#f3e9d2')
  }
  ctx.globalAlpha = 1

  const far = -game.camera * 0.18
  for (let i = -1; i < 9; i++) {
    const x = i * 240 + far
    const tall = 130 + ((i + 9) % 3) * 42
    pix(x, 470 - tall, 150, tall, '#1a1126')
    pix(x + 16, 470 - tall - 26, 26, 26, '#1a1126')
    pix(x + 92, 470 - tall - 18, 20, 18, '#1a1126')
    for (let wy = 470 - tall + 30; wy < 440; wy += 48) {
      pix(x + 36, wy, 14, 22, '#302039')
      pix(x + 94, wy + 8, 12, 18, '#241934')
    }
  }

  const mid = -game.camera * 0.38
  for (let i = -1; i < 12; i++) {
    const x = i * 150 + mid
    pix(x, 420, 74, 50, '#21142a')
    pix(x + 14, 398, 46, 24, '#281833')
    pix(x + 30, 382, 12, 16, '#2c1c38')
  }
  ctx.globalAlpha = 0.16
  pix(0, 360 + Math.sin(game.clock * 0.6) * 8, W, 42, '#b18aa0')
  ctx.globalAlpha = 1
}

function drawPlatforms(): void {
  for (const platform of game.level.platforms) {
    const x = platform.x - game.camera
    if (x > W + 40 || x + platform.w < -40) continue
    if (platform.style === 'ground') {
      pix(x, platform.y, platform.w, platform.h, '#33283a')
      pix(x, platform.y, platform.w, 8, '#6e5c68')
      pix(x, platform.y + 8, platform.w, 4, '#4c3c4c')
      for (let bx = Math.floor(platform.x / 44) * 44; bx < platform.x + platform.w; bx += 44) {
        const sx = bx - game.camera
        pix(sx, platform.y + 18, 40, 3, '#241c2d')
        pix(sx + 18, platform.y + 18, 3, 20, '#241c2d')
        pix(sx + 4, platform.y + 42, 28, 3, '#241c2d')
      }
    } else {
      pix(x, platform.y, platform.w, platform.h, '#4a3a50')
      pix(x, platform.y, platform.w, 5, '#a1939a')
      pix(x + 6, platform.y + 10, platform.w - 12, 3, '#2d2335')
      pix(x + 4, platform.y + platform.h, 8, 5, '#2b2133')
      pix(x + platform.w - 12, platform.y + platform.h, 8, 5, '#2b2133')
    }
  }
}

function drawTorches(): void {
  const start = Math.floor(game.camera / 420) * 420
  for (let wx = start; wx < game.camera + W + 420; wx += 420) {
    const x = wx + 80
    if (x < 20 || x > game.level.width) continue
    const sx = x - game.camera
    pix(sx, 344, 8, 30, '#5a4350')
    pix(sx - 5, 338, 18, 8, '#7a5a52')
    const flame = 10 + Math.sin(game.clock * 9 + wx) * 3
    pix(sx - 2, 330 - flame, 12, flame + 8, '#e8863c')
    pix(sx + 1, 334 - flame, 6, flame, '#ffd76a')
    ctx.globalAlpha = 0.12
    pix(sx - 42, 300 - flame, 92, 96, '#ffb05c')
    ctx.globalAlpha = 1
  }
}

function drawPickups(): void {
  for (const pickup of game.pickups) {
    const x = pickup.x - game.camera
    if (x < -40 || x > W + 40) continue
    const y = pickup.y + Math.sin(pickup.bob) * 4
    const color = ARMOR_COLORS[pickup.tier]
    pix(x - 9, y - 9, 18, 18, '#1a1126')
    pix(x - 7, y - 7, 14, 14, color)
    pix(x - 3, y - 11, 6, 4, color)
    pix(x - 3, y - 4, 6, 8, '#1a1126')
    pix(x - 1, y - 2, 2, 5, '#fff0b8')
  }
}

function drawEnemies(): void {
  for (const enemy of game.enemies) {
    const x = enemy.x - game.camera
    if (x < -60 || x > W + 60) continue
    const flash = enemy.flash > 0
    if (enemy.kind === 'shambler') {
      const body = flash ? '#fff0d0' : '#3c3145'
      pix(x + 4, enemy.y + 12, 22, 22, body)
      pix(x + 2, enemy.y + 20, 8, 16, body)
      pix(x + 20, enemy.y + 20, 8, 16, body)
      pix(x + 6, enemy.y + 2, 18, 13, flash ? '#fff' : '#c9c0a8')
      pix(x + 8, enemy.y + 7, 4, 3, '#e05c5c')
      pix(x + 18, enemy.y + 7, 4, 3, '#e05c5c')
      pix(x + 10, enemy.y + 12, 10, 3, '#5a4b50')
      pix(x + 6, enemy.y + 34, 7, 8, '#241d2d')
      pix(x + 18, enemy.y + 34, 7, 8, '#241d2d')
    } else if (enemy.kind === 'wing') {
      const flap = Math.sin(game.clock * 14 + enemy.phase) > 0 ? 0 : 7
      const body = flash ? '#fff0d0' : '#6f5f86'
      pix(x + 10, enemy.y + 7, 14, 12, body)
      pix(x + 2, enemy.y + 3 + flap, 10, 8, body)
      pix(x + 22, enemy.y + 3 + flap, 10, 8, body)
      pix(x, enemy.y + 9 + flap, 6, 6, '#4a3f60')
      pix(x + 28, enemy.y + 9 + flap, 6, 6, '#4a3f60')
      pix(x + 12, enemy.y + 10, 3, 3, '#ff8d6b')
      pix(x + 19, enemy.y + 10, 3, 3, '#ff8d6b')
    } else {
      const body = flash ? '#fff0d0' : '#4a643f'
      pix(x + 12, enemy.y + 18, 8, 26, body)
      pix(x + 6, enemy.y + 34, 20, 6, '#385033')
      pix(x + 5, enemy.y + 6, 20, 15, body)
      pix(x + 9, enemy.y + 11, 4, 4, '#ffd76a')
      pix(x + 18, enemy.y + 11, 4, 4, '#ffd76a')
      pix(x + 10, enemy.y + 19, 10, 4, '#1d2a1c')
      pix(x + 1, enemy.y + 25, 6, 4, '#7b9a58')
      pix(x + 23, enemy.y + 25, 6, 4, '#7b9a58')
    }
  }
}

function drawBoss(): void {
  const boss = game.boss
  if (!boss || boss.state === 'dormant') return
  const x = boss.x - game.camera
  if (x < -140 || x > W + 140) return
  const flash = boss.flash > 0
  const shell = flash ? '#fff2d6' : '#5a3d4d'
  const trim = flash ? '#fff' : '#b98a62'
  pix(x + 14, boss.y, 54, 18, shell)
  pix(x + 6, boss.y + 10, 70, 54, shell)
  pix(x + 2, boss.y + 24, 12, 30, shell)
  pix(x + 70, boss.y + 24, 12, 30, shell)
  pix(x + 12, boss.y - 18, 10, 22, trim)
  pix(x + 60, boss.y - 18, 10, 22, trim)
  pix(x + 8, boss.y - 22, 12, 8, trim)
  pix(x + 62, boss.y - 22, 12, 8, trim)
  pix(x + 20, boss.y + 26, 15, 8, '#ffb34d')
  pix(x + 50, boss.y + 26, 15, 8, '#ffb34d')
  pix(x + 24, boss.y + 28, 7, 5, '#fff0b8')
  pix(x + 54, boss.y + 28, 7, 5, '#fff0b8')
  pix(x + 24, boss.y + 46, 36, 9, '#1b111f')
  pix(x + 28, boss.y + 46, 5, 7, '#ddd0b4')
  pix(x + 38, boss.y + 46, 5, 7, '#ddd0b4')
  pix(x + 50, boss.y + 46, 5, 7, '#ddd0b4')
  pix(x + 12, boss.y + 64, 20, 42, shell)
  pix(x + 52, boss.y + 64, 20, 42, shell)
  pix(x + 8, boss.y + 100, 26, 12, trim)
  pix(x + 50, boss.y + 100, 26, 12, trim)
  if (game.time % 0.7 < 0.16) {
    ctx.globalAlpha = 0.12
    pix(x - 12, boss.y - 20, 108, 140, '#e05c5c')
    ctx.globalAlpha = 1
  }
}

function drawPlayer(): void {
  const p = game.player
  if (p.invuln > 0 && Math.floor(p.invuln * 18) % 2 === 0) return
  const x = p.x - game.camera
  const y = p.y
  const armorColor = ARMOR_COLORS[p.armor]
  const step = Math.floor(p.walk) % 2
  pix(x + 4, y, 8, 12, '#2b2233')
  pix(x + 14, y + (step ? 3 : 0), 8, 12, '#2b2233')
  pix(x + 2, y + 11, 11, 6, '#59465a')
  pix(x + 13, y + 11 + (step ? 3 : 0), 11, 6, '#59465a')
  pix(x + 4, y + 16, 19, 17, armorColor)
  pix(x + 6, y + 19, 15, 4, '#1c1626')
  pix(x + 8, y + 25, 11, 4, '#fff0b8')
  pix(x - 2, y + 18, 6, 13, '#7c2f3b')
  pix(x + 5, y + 4, 17, 14, p.armor === 3 ? '#e0e7ef' : '#9aa0a9')
  pix(x + 7, y + 9, 13, 4, '#16121f')
  pix(x + 12, y + 10, 4, 2, p.armor > 0 ? '#7cf7c8' : '#e05c5c')
  pix(x + 11, y, 7, 5, '#ffc857')
  pix(x + 21, y + 2, 5, 11, '#c3c9d2')
  if (p.dir > 0) {
    pix(x + 21, y + 21, 14, 4, '#8a5a3c')
    pix(x + 33, y + 20, 7, 6, '#dce5ea')
  } else {
    pix(x - 8, y + 21, 14, 4, '#8a5a3c')
    pix(x - 15, y + 20, 7, 6, '#dce5ea')
  }
}

function drawProjectiles(): void {
  for (const spear of game.spears) {
    const x = spear.x - game.camera
    pix(x, spear.y + 2, 20, 3, '#a06b42')
    pix(x + (spear.vx > 0 ? 18 : 0), spear.y, 7, 7, '#e7eef2')
    pix(x - (spear.vx > 0 ? 8 : -8), spear.y + 1, 9, 5, '#6b4a38')
  }
  for (const hazard of game.hazards) {
    const x = hazard.x - game.camera
    const color = hazard.big ? '#e8863c' : '#8bc36b'
    pix(x, hazard.y, hazard.w, hazard.h, color)
    pix(x + 2, hazard.y + 2, hazard.w - 4, hazard.h - 4, hazard.big ? '#ffd76a' : '#d3e8a8')
  }
}

function drawParticles(): void {
  for (const particle of game.particles) {
    ctx.globalAlpha = clamp(particle.life / particle.max, 0, 1)
    pix(particle.x - game.camera, particle.y, particle.size, particle.size, particle.color)
  }
  ctx.globalAlpha = 1
}

function drawBossBar(): void {
  const boss = game.boss
  if (!boss || boss.state === 'dormant') return
  const w = 420
  const x = (W - w) / 2
  pix(x - 3, 46, w + 6, 20, '#150e1f')
  pix(x, 49, w, 14, '#3b2434')
  pix(x, 49, Math.max(0, w * boss.hp / boss.maxHp), 14, '#e05c5c')
  pix(x + 2, 51, Math.max(0, w * boss.hp / boss.maxHp - 4), 3, '#ffb0a0')
  ctx.fillStyle = '#f3e9d2'
  ctx.font = 'bold 12px sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('CRYPT GUARDIAN', W / 2, 42)
  ctx.textAlign = 'start'
}

function render(): void {
  ctx.save()
  if (game.shake > 0) {
    ctx.translate((Math.random() - 0.5) * game.shake * 22, (Math.random() - 0.5) * game.shake * 16)
  }
  drawBackground()
  drawPlatforms()
  drawTorches()
  drawPickups()
  drawEnemies()
  drawBoss()
  drawProjectiles()
  drawPlayer()
  drawParticles()
  ctx.restore()

  drawBossBar()
  if (game.flash > 0) {
    ctx.globalAlpha = Math.min(0.5, game.flash * 2)
    ctx.fillStyle = '#ff5b5b'
    ctx.fillRect(0, 0, W, H)
    ctx.globalAlpha = 1
  }
  ctx.globalAlpha = 0.35
  ctx.fillStyle = '#05040a'
  ctx.fillRect(0, 0, W, 10)
  ctx.fillRect(0, H - 14, W, 14)
  ctx.globalAlpha = 1
}

function bindHold(id: string, onDown: () => void, onUp: () => void): void {
  const node = el<HTMLButtonElement>(id)
  node.addEventListener('pointerdown', (event) => {
    event.preventDefault()
    node.setPointerCapture(event.pointerId)
    synth.unlock()
    onDown()
  })
  const release = (event: PointerEvent): void => {
    event.preventDefault()
    onUp()
  }
  node.addEventListener('pointerup', release)
  node.addEventListener('pointercancel', release)
  node.addEventListener('lostpointercapture', release)
}

function bindClick(id: string, action: () => void): void {
  el<HTMLButtonElement>(id).addEventListener('click', () => {
    synth.unlock()
    action()
  })
}

const gameKeys = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'Space', 'KeyA', 'KeyD', 'KeyW', 'KeyJ'])

window.addEventListener('keydown', (event) => {
  if (gameKeys.has(event.code)) event.preventDefault()
  synth.unlock()
  if (event.code === 'ArrowLeft' || event.code === 'KeyA') input.left = true
  if (event.code === 'ArrowRight' || event.code === 'KeyD') input.right = true
  if ((event.code === 'ArrowUp' || event.code === 'KeyW' || event.code === 'Space') && !input.jump) {
    input.jump = true
    input.jumpQueued = true
  }
  if (event.code === 'KeyJ') input.fire = true
  if (event.code === 'KeyP' && !event.repeat) togglePause()
  if (event.code === 'KeyM' && !event.repeat) toggleMute()
  if (event.code === 'Enter' && !event.repeat) {
    if (game.mode === 'title' || game.mode === 'over') startRun()
    else if (game.mode === 'paused') setScreen('playing')
  }
})

window.addEventListener('keyup', (event) => {
  if (gameKeys.has(event.code)) event.preventDefault()
  if (event.code === 'ArrowLeft' || event.code === 'KeyA') input.left = false
  if (event.code === 'ArrowRight' || event.code === 'KeyD') input.right = false
  if (event.code === 'ArrowUp' || event.code === 'KeyW' || event.code === 'Space') releaseJump()
  if (event.code === 'KeyJ') input.fire = false
})

window.addEventListener('blur', () => {
  input.left = false
  input.right = false
  input.jump = false
  input.fire = false
})

bindClick('btn-play', () => startRun())
bindClick('btn-restart', () => startRun())
bindClick('btn-title', () => returnToTitle())
bindClick('btn-resume', () => togglePause())
bindClick('btn-pause', () => togglePause())
bindClick('btn-mute', () => toggleMute())
bindClick('btn-how', () => {
  howScreen.classList.remove('hidden')
})
bindClick('btn-how-back', () => howScreen.classList.add('hidden'))

if (window.matchMedia('(pointer: coarse)').matches) {
  for (const id of ['touch-left', 'touch-right', 'touch-jump', 'touch-fire']) {
    el<HTMLButtonElement>(id).classList.remove('hidden')
  }
}
bindHold('touch-left', () => { input.left = true }, () => { input.left = false })
bindHold('touch-right', () => { input.right = true }, () => { input.right = false })
bindHold('touch-jump', () => { input.jump = true; input.jumpQueued = true }, () => releaseJump())
bindHold('touch-fire', () => { input.fire = true }, () => { input.fire = false })

let lastFrame = 0
function frame(timestamp: number): void {
  const dt = lastFrame === 0 ? 0 : Math.min(0.033, (timestamp - lastFrame) / 1000)
  lastFrame = timestamp
  game.clock += dt
  update(dt)
  render()
  requestAnimationFrame(frame)
}

setScreen('title')
updateHud()
requestAnimationFrame(frame)
