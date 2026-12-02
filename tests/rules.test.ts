import { test } from "node:test";
import assert from "node:assert/strict";
import { resolvePlan, missingRequirements } from "../lib/rules.ts";
import { validatePlan, type RawPlan } from "../lib/validate.ts";
import { mockPlan } from "../lib/mock.ts";
import type { Baselines, Inputs, CardioSetup, Intensity, Sleep, Fatigue, Mood } from "../lib/types.ts";

const base: Inputs = {
  sleep: "normal", fatigue: "normal", mood: "normal", desired: "normal",
  mode: "strength_cardio", bodyPart: "back", strengthMinutes: 30, cardioSetup: "combo",
};
const baselines: Baselines = {
  exercises: {
    lat_pulldown: { sets: 4, reps: 12, weightKg: 45, bodyweight: false },
    seated_row: { sets: 4, reps: 12, weightKg: 40, bodyweight: false },
    pull_up: { sets: 3, reps: 8, weightKg: null, bodyweight: true },
    db_row: { sets: 3, reps: 10, weightKg: null, bodyweight: false }, // 중량 모름
  },
  treadmill: { min: 5, max: 10 },
  stairs: { min: 4, max: 10 },
};

test("기분만으로 강도를 올리지 않는다", () => {
  const p = resolvePlan({ ...base, mood: "good", desired: "normal" }, null);
  assert.equal(p.effective, "normal");
});

test("기분이 안 좋아도 몸이 괜찮으면 강하게 가능", () => {
  const p = resolvePlan({ ...base, mood: "bad", desired: "hard" }, null);
  assert.equal(p.effective, "hard");
  assert.equal(p.needsChoice, false);
});

test("수면 부족 + 피로 높음 → 가볍게로 낮추고 이유·선택 요구", () => {
  const p = resolvePlan({ ...base, sleep: "short", fatigue: "high", desired: "hard" }, null);
  assert.equal(p.effective, "light");
  assert.equal(p.lowered, true);
  assert.ok(p.reasons.some((r) => r.includes("수면")));
  assert.ok(p.reasons.some((r) => r.includes("피로")));
  assert.equal(p.needsChoice, true);
  assert.ok(missingRequirements(p, baselines)[0].includes("골라"));
});

test("근력 유지 선택 시 운동량 감소, 저강도 유산소 선택 시 근력 제외", () => {
  const keep = resolvePlan({ ...base, sleep: "short", fatigue: "high" }, "keep_strength");
  assert.equal(keep.includeStrength, true);
  assert.ok(keep.volumeFactor < 1);
  assert.ok(keep.strengthBudgetMin < 30);
  const cardio = resolvePlan({ ...base, sleep: "short", fatigue: "high" }, "cardio_only");
  assert.equal(cardio.includeStrength, false);
  assert.equal(cardio.cardioStyle, "easy");
});

test("범위가 없으면 입력 요청", () => {
  const p = resolvePlan({ ...base, cardioSetup: "treadmill" }, null);
  const m = missingRequirements(p, { ...baselines, treadmill: null });
  assert.ok(m.some((x) => x.includes("러닝머신")));
});

test("시연 생성기 결과가 모든 조합에서 검증 통과", () => {
  const sleeps: Sleep[] = ["short", "normal", "enough"];
  const fats: Fatigue[] = ["low", "normal", "high"];
  const moods: Mood[] = ["bad", "good"];
  const ds: Intensity[] = ["light", "normal", "hard"];
  const setups: CardioSetup[] = ["treadmill", "stairs", "combo"];
  for (const sleep of sleeps) for (const fatigue of fats) for (const mood of moods) for (const desired of ds)
    for (const cardioSetup of setups) for (const mode of ["strength_cardio", "cardio"] as const)
      for (const choice of [null, "cardio_only", "keep_strength"] as const) for (const strengthMinutes of [20, 30, 45] as const) {
        const plan = resolvePlan({ ...base, sleep, fatigue, mood, desired, cardioSetup, mode, strengthMinutes }, choice);
        if (missingRequirements(plan, baselines).length) continue;
        const v = validatePlan(mockPlan(plan, baselines), plan, baselines);
        assert.ok(v.ok, JSON.stringify({ sleep, fatigue, desired, cardioSetup, mode, choice, errors: !v.ok && v.errors }));
        assert.equal(v.cardio.totalMin, 60);
        if (v.strength) assert.ok(v.strength.totalSec <= plan.strengthBudgetMin * 60);
      }
});

function good(): { plan: ReturnType<typeof resolvePlan>; raw: RawPlan } {
  const plan = resolvePlan({ ...base, desired: "hard", sleep: "enough", fatigue: "low" }, null);
  return { plan, raw: structuredClone(mockPlan(plan, baselines)) };
}

test("검증: 평소보다 무거운 중량 거부", () => {
  const { plan, raw } = good();
  raw.strength!.exercises[0].weightKg = 50;
  const v = validatePlan(raw, plan, baselines);
  assert.equal(v.ok, false);
});

test("검증: 모르는 중량에 숫자를 채우면 거부", () => {
  const { plan, raw } = good();
  raw.strength!.exercises.push({ exerciseId: "db_row", sets: 1, reps: 10, weightKg: 20, restSec: 60, note: "" });
  const v = validatePlan(raw, plan, baselines);
  assert.equal(v.ok, false);
  assert.ok(!v.ok && v.errors.some((e) => e.includes("임의")));
});

test("검증: 미등록 종목, 시간 합계, 범위 밖 속도, 반복 수 거부", () => {
  let { plan, raw } = good();
  raw.strength!.exercises[0].exerciseId = "squat";
  assert.equal(validatePlan(raw, plan, baselines).ok, false);

  ({ plan, raw } = good());
  raw.cardio.blocks[0].segments[0].minutes += 1;
  assert.ok(!validatePlan(raw, plan, baselines).ok);

  ({ plan, raw } = good());
  const tm = raw.cardio.blocks[0].segments[0];
  tm.speedKmh = 12;
  assert.ok(!validatePlan(raw, plan, baselines).ok);

  ({ plan, raw } = good());
  raw.cardio.blocks[2].repeat = 0;
  assert.ok(!validatePlan(raw, plan, baselines).ok);

  ({ plan, raw } = good());
  raw.strength!.exercises[0].reps = 20;
  assert.ok(!validatePlan(raw, plan, baselines).ok);
});

test("검증: 근력 시간 초과 거부", () => {
  const { plan, raw } = good();
  for (const e of raw.strength!.exercises) e.restSec = 180;
  raw.strength!.exercises = raw.strength!.exercises.map((e) => ({ ...e, sets: baselines.exercises[e.exerciseId].sets }));
  const v = validatePlan(raw, plan, baselines);
  assert.ok(!v.ok && v.errors.some((e) => e.includes("상한")));
});

test("검증: 강하게인데 인터벌이 없으면 거부", () => {
  const { plan, raw } = good();
  raw.cardio.blocks[2].segments = raw.cardio.blocks[2].segments.map((s) => ({ ...s, kind: "steady" as const }));
  assert.ok(!validatePlan(raw, plan, baselines).ok);
});
