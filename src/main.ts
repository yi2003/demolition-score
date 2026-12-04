import './style.css'
import { DemolitionGame, type DemolitionMode } from './game'
import type { ScoreBreakdown } from './score'

const app = document.querySelector<HTMLDivElement>('#app')!

app.innerHTML = `
  <header>
    <div>
      <h1>拆楼打分</h1>
      <p>选一种方式拆楼，尽量快、干净、别砸到车 —— 最后结算分数</p>
    </div>
  </header>

  <div class="toolbar">
    <div class="mode-group" id="modes">
      <button type="button" data-mode="ball" class="active">吊球</button>
      <button type="button" data-mode="blast">爆破</button>
      <button type="button" data-mode="cut">抽梁</button>
      <button type="button" data-mode="push">推撞</button>
    </div>
    <button type="button" id="detonate" class="danger" disabled>引爆</button>
    <button type="button" id="finish" class="primary">结算打分</button>
    <button type="button" id="reset">重开一局</button>
  </div>
  <div class="hint" id="hint">吊球：拖动铁球甩向楼体</div>

  <div class="stage-wrap" id="stage"></div>

  <div class="stats">
    <div class="stat"><div class="label">用时</div><div class="value" id="stat-time">0.0 秒</div></div>
    <div class="stat"><div class="label">仍立着</div><div class="value" id="stat-standing">—</div></div>
    <div class="stat"><div class="label">误伤车辆</div><div class="value" id="stat-cars">0 / 2</div></div>
    <div class="stat"><div class="label">用过方法</div><div class="value" id="stat-methods">1</div></div>
  </div>

  <div class="overlay" id="overlay">
    <div class="score-card">
      <h2>拆除结算</h2>
      <div class="verdict" id="verdict">—</div>
      <div class="total" id="total">0</div>
      <div class="breakdown" id="breakdown"></div>
      <div class="score-actions">
        <button type="button" id="again" class="primary">再拆一次</button>
      </div>
    </div>
  </div>

  <footer>虚线内为安全区 · 碎片飞出越多，「干净」分越低</footer>
`

const stage = document.querySelector<HTMLDivElement>('#stage')!
const overlay = document.querySelector<HTMLDivElement>('#overlay')!
const hint = document.querySelector<HTMLDivElement>('#hint')!
const detonateBtn = document.querySelector<HTMLButtonElement>('#detonate')!

const HINTS: Record<DemolitionMode, string> = {
  ball: '吊球：按住铁球拖动蓄力，松手甩向大楼',
  blast: '爆破：点击楼体放置炸药（最多 4 枚），再点「引爆」',
  cut: '抽梁：点击某一层，抽掉中间承重块，让上层垮塌',
  push: '推撞：点击楼体施加推力，适合补刀',
}

const game = new DemolitionGame(stage)

function setMode(mode: DemolitionMode) {
  game.setMode(mode)
  document.querySelectorAll<HTMLButtonElement>('#modes button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === mode)
  })
  hint.textContent = HINTS[mode]
  detonateBtn.disabled = mode !== 'blast'
}

document.querySelectorAll<HTMLButtonElement>('#modes button').forEach((btn) => {
  btn.addEventListener('click', () => setMode(btn.dataset.mode as DemolitionMode))
})

detonateBtn.addEventListener('click', () => game.detonate())
document.querySelector('#finish')!.addEventListener('click', () => game.finish())
document.querySelector('#reset')!.addEventListener('click', () => {
  overlay.classList.remove('show')
  game.reset()
  setMode(game.getMode())
})
document.querySelector('#again')!.addEventListener('click', () => {
  overlay.classList.remove('show')
  game.reset()
  setMode(game.getMode())
})

game.onStatsUpdate((s) => {
  document.querySelector('#stat-time')!.textContent = `${s.elapsedSec.toFixed(1)} 秒`
  document.querySelector('#stat-standing')!.textContent = `${s.standing} / ${s.initial}`
  document.querySelector('#stat-cars')!.textContent = `${s.carsDamaged} / ${s.carsTotal}`
  document.querySelector('#stat-methods')!.textContent = String(s.methodsUsed)
})

game.onGameEnd((score: ScoreBreakdown) => {
  overlay.classList.add('show')
  document.querySelector('#verdict')!.textContent = score.verdict
  document.querySelector('#total')!.textContent = String(score.total)
  document.querySelector('#breakdown')!.innerHTML = `
    <div class="row"><span>速度</span><span class="pts">+${score.speed}</span></div>
    <div class="row"><span>干净 / 控制</span><span class="pts">+${score.cleanliness}</span></div>
    <div class="row"><span>拆除完成度</span><span class="pts">+${score.completion}</span></div>
    <div class="row bonus"><span>方法多样奖励</span><span class="pts">+${score.methodBonus}</span></div>
    <div class="row penalty"><span>误伤惩罚</span><span class="pts">−${score.collateralPenalty}</span></div>
  `
})

setMode('ball')
