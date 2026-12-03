// AI 응답 검증: 종목·구간·반복·시간 합계·강도 범위. 통과하지 못하면 루틴으로 쓰지 않는다.
import { CARDIO_TOTAL_MIN, estimateExerciseSec } from "./catalog.ts";
import { MAX_ADDONS, type StrengthContext } from "./strength.ts";
import type {
  CardioBlock,
  CardioRanges,
  CardioSegment,
  Equipment,
  Range,
  ResolvedPlan,
  Routine,
  SegmentKind,
  StrengthCandidate,
  StrengthItem,
} from "./types.ts";

export interface RawExercise {
  exerciseId: string;
  sets: number;
  repsMin: number;
  repsMax: number;
  weightKg: number | null;
  restSec: number;
}
export interface RawPlan {
  strength: { exercises: RawExercise[] } | null;
  cardio: { blocks: CardioBlock[] };
}

const KINDS: SegmentKind[] = ["warmup", "steady", "fast", "recovery", "cooldown"];
const isInt = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n);
const isNum = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

export type ValidationResult =
  | { ok: true; strength: Routine["strength"]; cardio: Routine["cardio"] }
  | { ok: false; errors: string[] };

export function validatePlan(
  raw: unknown,
  plan: ResolvedPlan,
  strengthCtx: StrengthContext | null,
  cardio: CardioRanges,
): ValidationResult {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object") return { ok: false, errors: ["응답이 객체가 아님"] };
  const r = raw as Partial<RawPlan>;

  const strength = validateStrength(r.strength ?? null, plan, strengthCtx, errors);
  const cardioOut = validateCardio(r.cardio, plan, cardio, errors);
  if (errors.length || !cardioOut) return { ok: false, errors };
  return { ok: true, strength, cardio: cardioOut };
}

function repsAllowed(c: StrengthCandidate, min: unknown, max: unknown): boolean {
  if (!isInt(min) || !isInt(max)) return false;
  if (c.reps.kind === "upTo") return min === max && min >= 1 && min <= c.reps.max;
  return c.reps.options.some((o) => o.min === min && o.max === max);
}
function repsRuleText(c: StrengthCandidate): string {
  return c.reps.kind === "upTo"
    ? `repsMin=repsMax, 1~${c.reps.max}`
    : c.reps.options.map((o) => `(${o.min},${o.max})`).join(" 또는 ");
}

function validateStrength(
  s: RawPlan["strength"],
  plan: ResolvedPlan,
  ctx: StrengthContext | null,
  errors: string[],
): Routine["strength"] {
  if (!plan.includeStrength) {
    if (s && s.exercises?.length) errors.push("근력을 포함하지 않는 루틴인데 strength 가 있음");
    return null;
  }
  if (!ctx || ctx.basis !== plan.inputs.strengthBasis) {
    errors.push("선택한 근력 기준과 후보가 일치하지 않음");
    return null;
  }
  if (!s || !Array.isArray(s.exercises) || s.exercises.length === 0) {
    errors.push("strength.exercises 가 비어 있음");
    return null;
  }
  const byId = new Map(ctx.candidates.map((c) => [c.id, c]));
  const seen = new Set<string>();
  const items: StrengthItem[] = [];
  s.exercises.forEach((ex, i) => {
    const at = `strength.exercises[${i}]`;
    const c = byId.get(ex.exerciseId);
    if (!c) {
      errors.push(`${at}: 선택한 기준의 후보가 아닌 종목 ${ex.exerciseId}`);
      return;
    }
    if (seen.has(c.id)) errors.push(`${at}: 중복 종목 ${c.id}`);
    seen.add(c.id);
    if (!isInt(ex.sets) || ex.sets < 1 || ex.sets > c.maxSets)
      errors.push(`${at}: sets=${ex.sets} 은 1~${c.maxSets} 이어야 함`);
    if (!repsAllowed(c, ex.repsMin, ex.repsMax))
      errors.push(`${at}: reps=(${ex.repsMin},${ex.repsMax}) 허용값 ${repsRuleText(c)}`);
    if (!isInt(ex.restSec) || ex.restSec < 30 || ex.restSec > 180)
      errors.push(`${at}: restSec=${ex.restSec} 은 30~180 이어야 함`);

    if (c.weight.mode === "kg") {
      if (!isNum(ex.weightKg) || ex.weightKg <= 0 || ex.weightKg > c.weight.maxKg)
        errors.push(`${at}: weightKg=${ex.weightKg} 은 0 초과 ${c.weight.maxKg}kg(등록) 이하`);
    } else if (ex.weightKg !== null) {
      errors.push(
        c.weight.mode === "bodyweight"
          ? `${at}: 맨몸 운동은 weightKg=null`
          : `${at}: 기준 중량이 확정되지 않은 종목은 weightKg=null (임의 값 금지)`,
      );
    }
    const repsMax = isInt(ex.repsMax) ? ex.repsMax : 0;
    items.push({
      exerciseId: c.id,
      name: c.name,
      role: c.role,
      equipment: c.equipment,
      sets: ex.sets,
      repsMin: ex.repsMin,
      repsMax: ex.repsMax,
      weightKg: c.weight.mode === "kg" ? ex.weightKg : null,
      weightMode: c.weight.mode,
      perHand: c.weight.mode === "kg" ? c.weight.perHand : null,
      restSec: ex.restSec,
      estSec: estimateExerciseSec(ex.sets, repsMax, ex.restSec),
    });
  });

  if (!items.some((it) => it.role === "main")) errors.push("선택한 부위의 주 운동이 하나 이상 있어야 함");
  const addons = items.filter((it) => it.role === "addon").length;
  if (ctx.addonGroups) {
    if (addons < 1 || addons > MAX_ADDONS) errors.push(`어깨 보조 종목은 1~${MAX_ADDONS}개`);
  } else if (addons > 0) {
    errors.push("어깨 보조를 선택하지 않았는데 보조 종목이 있음");
  }
  // 팔: 같은 그룹(삼두/이두)에서 머신·케이블 등을 쓰려면 그 그룹의 덤벨 종목을 먼저 포함
  for (const g of ["triceps", "biceps"] as const) {
    const inGroup = items.filter((it) => byId.get(it.exerciseId)?.group === g);
    const dbAvailable = ctx.candidates.some((c) => c.group === g && c.equipment === "dumbbell");
    if (inGroup.length && dbAvailable && !inGroup.some((it) => it.equipment === "dumbbell"))
      errors.push(`팔(${g === "triceps" ? "삼두" : "이두"})은 덤벨 종목을 우선 포함해야 함`);
  }

  const totalSec = items.reduce((a, it) => a + it.estSec, 0);
  if (totalSec > plan.strengthBudgetMin * 60) {
    errors.push(
      `근력 예상 시간 ${Math.ceil(totalSec / 60)}분이 상한 ${plan.strengthBudgetMin}분을 넘음 (세트×(최대 반복×4초+휴식)+종목당 30초)`,
    );
  }
  return {
    basis: ctx.basis,
    items,
    totalSec,
    budgetMin: plan.strengthBudgetMin,
  };
}

/** 등록 범위 안에서의 상대 위치 (0=최저, 1=최고) */
function position(v: number, range: Range): number {
  const span = range.max - range.min;
  return span <= 0 ? 0 : (v - range.min) / span;
}

function validateCardio(
  c: RawPlan["cardio"] | undefined,
  plan: ResolvedPlan,
  ranges: CardioRanges,
  errors: string[],
): Routine["cardio"] | null {
  if (!c || !Array.isArray(c.blocks) || c.blocks.length < 2) {
    errors.push("cardio.blocks 는 2개 이상이어야 함 (워밍업~정리운동)");
    return null;
  }
  const allowedEq: Equipment[] =
    plan.cardioSetup === "combo" ? ["treadmill", "stairs"] : [plan.cardioSetup];
  const used = new Set<Equipment>();
  let total = 0;
  const pos: { seg: CardioSegment; p: number; blockIdx: number }[] = [];
  const rangeOf = (eq: Equipment) => (eq === "treadmill" ? ranges.treadmill : ranges.stairs);

  c.blocks.forEach((blk, bi) => {
    const at = `cardio.blocks[${bi}]`;
    if (!isInt(blk.repeat) || blk.repeat < 1 || blk.repeat > 20)
      errors.push(`${at}: repeat=${blk.repeat} 은 1~20 정수여야 함`);
    if (!Array.isArray(blk.segments) || blk.segments.length === 0) {
      errors.push(`${at}: segments 비어 있음`);
      return;
    }
    let blockMin = 0;
    blk.segments.forEach((seg, si) => {
      const sat = `${at}.segments[${si}]`;
      if (!KINDS.includes(seg.kind)) errors.push(`${sat}: kind 오류`);
      if (!allowedEq.includes(seg.equipment)) {
        errors.push(`${sat}: 선택하지 않은 기구 ${seg.equipment}`);
        return;
      }
      used.add(seg.equipment);
      if (!isNum(seg.minutes) || seg.minutes <= 0 || !near(seg.minutes * 2, Math.round(seg.minutes * 2)))
        errors.push(`${sat}: minutes=${seg.minutes} 은 0.5분 단위 양수여야 함`);
      blockMin += isNum(seg.minutes) ? seg.minutes : 0;
      const range = rangeOf(seg.equipment)!;
      let value: number | null = null;
      if (seg.equipment === "treadmill") {
        if (seg.level !== null) errors.push(`${sat}: 러닝머신은 level=null`);
        if (!isNum(seg.speedKmh) || !near(seg.speedKmh * 10, Math.round(seg.speedKmh * 10)))
          errors.push(`${sat}: speedKmh 는 0.1 단위 숫자`);
        else value = seg.speedKmh;
      } else {
        if (seg.speedKmh !== null) errors.push(`${sat}: 천국의 계단은 speedKmh=null`);
        if (!isInt(seg.level)) errors.push(`${sat}: level 은 정수`);
        else value = seg.level;
      }
      if (value !== null) {
        if (value < range.min - 1e-6 || value > range.max + 1e-6)
          errors.push(`${sat}: 강도 ${value} 가 등록 범위 ${range.min}~${range.max} 밖`);
        pos.push({ seg, p: position(value, range), blockIdx: bi });
      }
    });
    total += blockMin * (isInt(blk.repeat) ? blk.repeat : 0);
  });

  if (!near(total, CARDIO_TOTAL_MIN)) errors.push(`유산소 합계 ${total}분 ≠ ${CARDIO_TOTAL_MIN}분`);
  if (plan.cardioSetup === "combo" && used.size < 2) errors.push("조합 선택 시 두 기구를 모두 사용해야 함");

  const first = c.blocks[0];
  const last = c.blocks[c.blocks.length - 1];
  if (first.repeat !== 1 || first.segments?.[0]?.kind !== "warmup")
    errors.push("첫 블록은 repeat=1, 첫 구간 kind=warmup 이어야 함");
  if (last.repeat !== 1 || last.segments?.[last.segments.length - 1]?.kind !== "cooldown")
    errors.push("마지막 블록은 repeat=1, 마지막 구간 kind=cooldown 이어야 함");
  for (const { seg, p } of pos) {
    if ((seg.kind === "warmup" || seg.kind === "cooldown") && p > 0.4 + 1e-6)
      errors.push(`${seg.kind} 구간은 등록 범위 하위 40% 이내여야 함`);
  }

  // 컨디션별 패턴
  if (plan.cardioStyle === "easy") {
    for (const { seg, p } of pos) {
      if (seg.kind === "fast") errors.push("저강도 루틴에는 fast 구간을 넣지 않음");
      if (p > 0.5 + 1e-6) errors.push("저강도 루틴은 모든 구간이 등록 범위 하위 50% 이내");
    }
    c.blocks.forEach((blk, bi) => {
      if (blk.repeat < 2) return;
      const rec = sum(blk.segments.filter((s) => s.kind === "recovery").map((s) => s.minutes));
      const work = sum(blk.segments.filter((s) => s.kind !== "recovery").map((s) => s.minutes));
      if (rec < work) errors.push(`cardio.blocks[${bi}]: 저강도 반복 블록은 회복 시간이 작업 시간 이상`);
    });
  } else if (plan.cardioStyle === "steady") {
    for (const { p } of pos) if (p > 0.8 + 1e-6) errors.push("평소 강도 루틴은 등록 범위 상위 20%를 쓰지 않음");
  } else {
    const hasInterval = c.blocks.some((blk, bi) => {
      if (blk.repeat < 2) return false;
      const ps = pos.filter((x) => x.blockIdx === bi);
      return (
        ps.some((x) => x.seg.kind === "fast" && x.p >= 0.7 - 1e-6) &&
        ps.some((x) => x.seg.kind === "recovery" && x.p <= 0.4 + 1e-6)
      );
    });
    if (!hasInterval)
      errors.push("강한 루틴은 repeat≥2 블록 안에 빠른 구간(범위 상위 30%)과 회복 구간(하위 40%)을 번갈아 넣어야 함");
  }

  return {
    setup: plan.cardioSetup,
    blocks: c.blocks.map((b) => ({
      name: String(b.name ?? "").slice(0, 40),
      repeat: b.repeat,
      segments: b.segments.map((s) => ({ ...s })),
    })),
    totalMin: total,
  };
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + (isNum(b) ? b : 0), 0);
