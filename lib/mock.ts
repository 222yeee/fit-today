// FIT_TODAY_MOCK_AI=1 일 때만 쓰는 규칙 기반 생성기 (키 없이 화면 흐름 시연용).
// AI 응답과 똑같이 validatePlan 을 통과해야 루틴으로 쓰인다.
import { estimateExerciseSec } from "./catalog.ts";
import { MAX_ADDONS, isArmGroup, type StrengthContext } from "./strength.ts";
import type { CardioBlock, CardioRanges, CardioSegment, Equipment, ResolvedPlan, SegmentKind, StrengthCandidate } from "./types.ts";
import type { RawExercise, RawPlan } from "./validate.ts";

export function mockPlan(plan: ResolvedPlan, strength: StrengthContext | null, cardio: CardioRanges): RawPlan {
  return {
    strength: plan.includeStrength && strength ? mockStrength(plan, strength) : null,
    cardio: mockCardio(plan, cardio),
  };
}

function mockStrength(plan: ResolvedPlan, ctx: StrengthContext): RawPlan["strength"] {
  const budget = plan.strengthBudgetMin * 60;
  const rest = plan.effective === "hard" ? 75 : 90;
  // 시연용: 중량이 확정된 종목을 먼저 (팔은 덤벨 우선 순서를 그대로 유지)
  const known = (c: StrengthCandidate) => (c.weight.mode === "kg" && !isArmGroup(c.group) ? 0 : 1);
  const mains = ctx.candidates.filter((c) => c.role === "main").sort((a, b) => known(a) - known(b));
  const addons = ctx.addonGroups ? ctx.candidates.filter((c) => c.role === "addon").slice(0, MAX_ADDONS) : [];
  // 첫 주 운동 → 첫 보조 → 나머지 주 운동 → 나머지 보조 (보조가 시간 밖으로 밀리지 않게)
  const order = [...mains.slice(0, 1), ...addons.slice(0, 1), ...mains.slice(1), ...addons.slice(1)];
  const repsOf = (c: StrengthCandidate) =>
    c.reps.kind === "upTo" ? { min: c.reps.max, max: c.reps.max } : c.reps.options[0];
  // 보조가 필요하면 보조 1세트 자리를 남겨 둔다
  let reserve = addons.length ? estimateExerciseSec(1, repsOf(addons[0]).max, rest) : 0;
  let used = 0;
  const exercises: RawExercise[] = [];
  for (const c of order) {
    const reps = repsOf(c);
    if (c.role === "addon") reserve = 0;
    for (let sets = c.maxSets; sets >= 1; sets--) {
      const sec = estimateExerciseSec(sets, reps.max, rest);
      if (used + sec + reserve <= budget) {
        used += sec;
        exercises.push({
          exerciseId: c.id,
          sets,
          repsMin: reps.min,
          repsMax: reps.max,
          weightKg: c.weight.mode === "kg" ? c.weight.maxKg : null,
          restSec: rest,
        });
        break;
      }
    }
  }
  return { exercises };
}

function mockCardio(plan: ResolvedPlan, ranges: CardioRanges): RawPlan["cardio"] {
  const setup = plan.cardioSetup;
  const base: Equipment = setup === "stairs" ? "stairs" : "treadmill";
  const main: Equipment = setup === "treadmill" ? "treadmill" : "stairs";

  const seg = (kind: SegmentKind, equipment: Equipment, minutes: number, p: number): CardioSegment => {
    const r = equipment === "treadmill" ? ranges.treadmill! : ranges.stairs!;
    const raw = r.min + (r.max - r.min) * p;
    // 빠른 구간만 올림, 나머지는 내림 → 밴드 경계를 지킨다
    const round = kind === "fast" ? Math.ceil : Math.floor;
    const v =
      equipment === "treadmill"
        ? Math.min(r.max, Math.max(r.min, round(raw * 10) / 10))
        : Math.min(r.max, Math.max(r.min, round(raw)));
    return equipment === "treadmill"
      ? { kind, equipment, minutes, speedKmh: v, level: null }
      : { kind, equipment, minutes, speedKmh: null, level: v };
  };
  const one = (name: string, s: CardioSegment[]): CardioBlock => ({ name, repeat: 1, segments: s });

  let blocks: CardioBlock[];
  if (plan.cardioStyle === "easy") {
    blocks = [
      one("워밍업", [seg("warmup", base, 5, 0.1)]),
      { name: "느리게 + 긴 회복", repeat: 5, segments: [seg("steady", main, 4, 0.45), seg("recovery", main, 6, 0.1)] },
      one("정리운동", [seg("cooldown", base, 5, 0)]),
    ];
  } else if (plan.cardioStyle === "steady") {
    blocks = [
      one("워밍업", [seg("warmup", base, 5, 0.2)]),
      one("유지", [seg("steady", base, 15, 0.5)]),
      { name: "가벼운 변화", repeat: 4, segments: [seg("steady", main, 3, 0.75), seg("recovery", main, 3, 0.3)] },
      one("유지", [seg("steady", base, 11, 0.5)]),
      one("정리운동", [seg("cooldown", base, 5, 0.1)]),
    ];
  } else {
    blocks = [
      one("워밍업", [seg("warmup", base, 6, 0.2)]),
      one("올리기", [seg("steady", base, 6, 0.5)]),
      { name: "인터벌", repeat: 8, segments: [seg("fast", main, 2, 0.85), seg("recovery", main, 3, 0.3)] },
      one("정리운동", [seg("cooldown", base, 8, 0.1)]),
    ];
  }
  return { blocks };
}
