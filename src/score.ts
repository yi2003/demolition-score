export type ScoreInput = {
  elapsedSec: number
  initialBlocks: number
  remainingStanding: number
  carsDamaged: number
  carsTotal: number
  methodsUsed: number
  /** Rough debris spill past safe zone (0–1+) */
  messRatio: number
}

export type ScoreBreakdown = {
  total: number
  speed: number
  cleanliness: number
  completion: number
  collateralPenalty: number
  methodBonus: number
  verdict: string
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n))
}

export function computeScore(input: ScoreInput): ScoreBreakdown {
  const demolished = input.initialBlocks - input.remainingStanding
  const completionRatio = input.initialBlocks === 0 ? 0 : demolished / input.initialBlocks

  // Speed: under ~25s is excellent, after 90s near zero
  const speed = clamp(Math.round(35 * (1 - (input.elapsedSec - 15) / 75)), 0, 35)

  // Cleanliness: low mess + little car damage
  const carHitRatio = input.carsTotal === 0 ? 0 : input.carsDamaged / input.carsTotal
  const cleanlinessRaw = 25 * (1 - clamp(input.messRatio, 0, 1.2) / 1.2) * (1 - carHitRatio * 0.5)
  const cleanliness = clamp(Math.round(cleanlinessRaw), 0, 25)

  // Completion: how much of the building is down
  const completion = clamp(Math.round(30 * completionRatio), 0, 30)

  // Penalty for hitting cars (misinjury)
  const collateralPenalty = clamp(Math.round(carHitRatio * 20 + (input.carsDamaged > 0 ? 5 : 0)), 0, 25)

  // Bonus for using multiple methods
  const methodBonus = clamp((input.methodsUsed - 1) * 5, 0, 15)

  const total = clamp(speed + cleanliness + completion - collateralPenalty + methodBonus, 0, 100)

  let verdict = '勉强交差'
  if (total >= 90) verdict = '神级爆破手！'
  else if (total >= 75) verdict = '专业拆楼队'
  else if (total >= 60) verdict = '合格工地师傅'
  else if (total >= 40) verdict = '还得练练手'
  else if (total >= 20) verdict = '邻居要投诉了'
  else verdict = '灾难现场……'

  return {
    total,
    speed,
    cleanliness,
    completion,
    collateralPenalty,
    methodBonus,
    verdict,
  }
}
