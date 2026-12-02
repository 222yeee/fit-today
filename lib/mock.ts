// FIT_TODAY_MOCK_AI=1 일 때만 쓰는 규칙 기반 생성기 (키 없이 화면 흐름 시연용).
// AI 응답과 똑같이 validatePlan 을 통과해야 루틴으로 쓰인다.
import { estimateExerciseSec } from "./catalog.ts";
import { availableExercises, maxSetsFor } from "./rules.ts";
import type { Baselines, CardioBlock, CardioSegment, Equipment, ResolvedPlan, SegmentKind } from "./types.ts";
import type { RawExercise, RawPlan } from "./validate.ts";

export function mockPlan(plan: ResolvedPlan, baselines: Baselines): RawPlan {
  return { strength: plan.includeStrength ? mockStrength(plan, baselines) : null, cardio: mockCardio(plan, baselines) };
}

function mockStrength(plan: ResolvedPlan, baselines: Baselines): RawPlan["strength"] {
  const budget = plan.strengthBudgetMin * 60;
  const rest = plan.effective === "hard" ? 75 : 90;
  let used = 0;
  const exercises: RawExercise[] = [];
  for (const e of availableExercises(plan.inputs, baselines)) {
    const b = baselines.exercises[e.id];
    for (let sets = maxSetsFor(b.sets, plan.volumeFactor); sets >= 1; sets--) {
      const sec = estimateExerciseSec(sets, b.reps, rest);
      if (used + sec <= budget) {
        used += sec;
        exercises.push({
          exerciseId: e.id,
          sets,
          reps: b.reps,
          weightKg: b.bodyweight || b.weightKg === null ? null : b.weightKg,
          restSec: rest,
          note: "",
        });
        break;
      }
    }
  }
  return { summary: "평소 기준 안에서 시간에 맞춰 구성했어요", exercises };
}

function mockCardio(plan: ResolvedPlan, baselines: Baselines): RawPlan["cardio"] {
  const setup = plan.cardioSetup;
  const base: Equipment = setup === "stairs" ? "stairs" : "treadmill";
  const main: Equipment = setup === "treadmill" ? "treadmill" : "stairs";

  const seg = (kind: SegmentKind, equipment: Equipment, minutes: number, p: number): CardioSegment => {
    const r = equipment === "treadmill" ? baselines.treadmill! : baselines.stairs!;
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
  return { summary: "등록한 익숙한 범위 안에서 60분을 구성했어요", blocks };
}
