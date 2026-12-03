import { test } from "node:test";
import assert from "node:assert/strict";
import { resolvePlan, missingRequirements } from "../lib/rules.ts";
import { validatePlan, type RawPlan } from "../lib/validate.ts";
import { mockPlan } from "../lib/mock.ts";
import { buildStrengthContext } from "../lib/strength.ts";
import { seedPersonalStore, PERSONAL_BY_ID, PERSONAL_EXERCISES } from "../lib/personal.ts";
import type {
  BodyPart,
  CardioRanges,
  CardioSetup,
  ExerciseBaseline,
  Fatigue,
  Inputs,
  Intensity,
  Mood,
  Sleep,
  StrengthPayload,
} from "../lib/types.ts";

const base: Inputs = {
  sleep: "normal", fatigue: "normal", mood: "normal", desired: "normal",
  mode: "strength_cardio", bodyPart: "back", strengthMinutes: 30, cardioSetup: "combo",
  strengthBasis: "custom", shoulderAddon: false,
};
const customEx: Record<string, ExerciseBaseline> = {
  lat_pulldown: { sets: 4, reps: 12, weightKg: 45, bodyweight: false },
  seated_row: { sets: 4, reps: 12, weightKg: 40, bodyweight: false },
  pull_up: { sets: 3, reps: 8, weightKg: null, bodyweight: true },
  db_row: { sets: 3, reps: 10, weightKg: null, bodyweight: false }, // 중량 모름
};
const custom: StrengthPayload = { basis: "custom", exercises: customEx };
const personal = (): Extract<StrengthPayload, { basis: "personal" }> => ({
  basis: "personal",
  exercises: structuredClone(seedPersonalStore().exercises),
});
const cardio: CardioRanges = { treadmill: { min: 5, max: 10 }, stairs: { min: 4, max: 10 } };

function ctxFor(inputs: Partial<Inputs>, payload: StrengthPayload, choice: "cardio_only" | "keep_strength" | null = null) {
  const plan = resolvePlan({ ...base, strengthBasis: payload.basis, ...inputs }, choice);
  return { plan, ctx: buildStrengthContext(plan, payload) };
}
function run(inputs: Partial<Inputs>, payload: StrengthPayload, choice: "cardio_only" | "keep_strength" | null = null) {
  const { plan, ctx } = ctxFor(inputs, payload, choice);
  const raw = mockPlan(plan, ctx, cardio);
  return { plan, ctx, raw, v: validatePlan(raw, plan, ctx, cardio) };
}

// ── 기존 규칙 ────────────────────────────────────────────
test("기분만으로 강도를 올리지 않는다", () => {
  assert.equal(resolvePlan({ ...base, mood: "good", desired: "normal" }, null).effective, "normal");
});

test("기분이 안 좋아도 몸이 괜찮으면 강하게 가능", () => {
  const p = resolvePlan({ ...base, mood: "bad", desired: "hard" }, null);
  assert.equal(p.effective, "hard");
  assert.equal(p.needsChoice, false);
});

test("수면 부족 + 피로 높음 → 가볍게로 낮추고 이유·선택 요구", () => {
  const { plan, ctx } = ctxFor({ sleep: "short", fatigue: "high", desired: "hard" }, custom);
  assert.equal(plan.effective, "light");
  assert.ok(plan.reasons.some((r) => r.includes("수면")) && plan.reasons.some((r) => r.includes("피로")));
  assert.equal(plan.needsChoice, true);
  assert.ok(missingRequirements(plan, cardio, ctx)[0].includes("골라"));
});

test("근력 유지 선택 시 운동량 감소, 저강도 유산소 선택 시 근력 제외", () => {
  const keep = resolvePlan({ ...base, sleep: "short", fatigue: "high" }, "keep_strength");
  assert.ok(keep.includeStrength && keep.volumeFactor < 1 && keep.strengthBudgetMin < 30);
  const cardioOnly = resolvePlan({ ...base, sleep: "short", fatigue: "high" }, "cardio_only");
  assert.equal(cardioOnly.includeStrength, false);
  assert.equal(cardioOnly.cardioStyle, "easy");
});

test("범위가 없으면 입력 요청", () => {
  const p = resolvePlan({ ...base, cardioSetup: "treadmill" }, null);
  const m = missingRequirements(p, { ...cardio, treadmill: null }, buildStrengthContext(p, custom));
  assert.ok(m.some((x) => x.includes("러닝머신")));
});

test("두 기준 × 모든 조합에서 시연 생성기 결과가 검증 통과", () => {
  const parts: BodyPart[] = ["back", "shoulder_arm", "chest", "glute", "legs"];
  let count = 0;
  for (const sleep of ["short", "normal", "enough"] as Sleep[])
    for (const fatigue of ["low", "high"] as Fatigue[])
      for (const desired of ["light", "normal", "hard"] as Intensity[])
        for (const cardioSetup of ["treadmill", "stairs", "combo"] as CardioSetup[])
          for (const mode of ["strength_cardio", "cardio"] as const)
            for (const choice of [null, "cardio_only", "keep_strength"] as const)
              for (const strengthMinutes of [20, 30, 45] as const)
                for (const bodyPart of parts)
                  for (const payload of [custom, personal()])
                    for (const shoulderAddon of [false, true]) {
                      const inputs = { sleep, fatigue, mood: "good" as Mood, desired, cardioSetup, mode, strengthMinutes, bodyPart, shoulderAddon };
                      const { plan, ctx } = ctxFor(inputs, payload, choice);
                      if (missingRequirements(plan, cardio, ctx).length) continue;
                      const v = validatePlan(mockPlan(plan, ctx, cardio), plan, ctx, cardio);
                      assert.ok(v.ok, JSON.stringify({ inputs, basis: payload.basis, choice, errors: !v.ok && v.errors }));
                      assert.equal(v.cardio.totalMin, 60);
                      if (v.strength) {
                        assert.ok(v.strength.totalSec <= plan.strengthBudgetMin * 60);
                        assert.equal(v.strength.basis, payload.basis);
                      }
                      count++;
                    }
  assert.ok(count > 1000);
});

// ── 내 운동 기준 ─────────────────────────────────────────
test("내 운동 기준: 평소 5세트·15~20회, 컨디션에 따라 세트 감소", () => {
  const good = ctxFor({ bodyPart: "chest" }, personal()).ctx!;
  assert.ok(good.candidates.every((c) => c.maxSets === 5));
  assert.deepEqual(good.candidates[0].reps, { kind: "options", options: [{ min: 15, max: 20 }] });
  const poor = ctxFor({ bodyPart: "chest", sleep: "short", fatigue: "high" }, personal(), "keep_strength").ctx!;
  assert.ok(poor.candidates.every((c) => c.maxSets === 3));
});

test("가벼운 중량이면 약 30회도 후보", () => {
  const p = personal();
  p.exercises.p_chest_press.lightWeight = true;
  const c = ctxFor({ bodyPart: "chest" }, p).ctx!.candidates.find((x) => x.id === "p_chest_press")!;
  assert.deepEqual(c.reps, { kind: "options", options: [{ min: 15, max: 20 }, { min: 30, max: 30 }] });
  const { plan, ctx } = ctxFor({ bodyPart: "chest" }, p);
  const raw = mockPlan(plan, ctx, cardio);
  const ex = raw.strength!.exercises.find((e) => e.exerciseId === "p_chest_press");
  if (ex) {
    ex.repsMin = 30; ex.repsMax = 30; ex.sets = 1;
    assert.ok(validatePlan(raw, plan, ctx, cardio).ok);
  }
  const plain = ctxFor({ bodyPart: "chest" }, personal());
  const raw2 = mockPlan(plain.plan, plain.ctx, cardio);
  raw2.strength!.exercises[0].repsMin = 30; raw2.strength!.exercises[0].repsMax = 30;
  assert.equal(validatePlan(raw2, plain.plan, plain.ctx, cardio).ok, false);
});

test("레그프레스 70kg은 레그프레스에만, 다른 하체 종목은 확인 필요", () => {
  const { ctx, raw, v } = run({ bodyPart: "legs" }, personal());
  const lp = ctx!.candidates.find((c) => c.id === "p_leg_press")!;
  assert.deepEqual(lp.weight, { mode: "kg", maxKg: 70, perHand: null });
  for (const c of ctx!.candidates.filter((c) => c.id !== "p_leg_press")) assert.equal(c.weight.mode, "unknown", c.id);
  assert.ok(v.ok);
  for (const it of v.strength!.items) {
    if (it.exerciseId === "p_leg_press") assert.equal(it.weightKg, 70);
    else { assert.equal(it.weightKg, null); assert.equal(it.weightMode, "unknown"); }
  }
  // AI가 70kg을 핵스쿼트에 옮기면 거부
  const hack = raw.strength!.exercises.find((e) => e.exerciseId === "p_hack_squat") ?? raw.strength!.exercises.find((e) => e.exerciseId !== "p_leg_press")!;
  hack.weightKg = 70;
  const bad = validatePlan(raw, resolvePlan({ ...base, strengthBasis: "personal", bodyPart: "legs" }, null), ctx, cardio);
  assert.ok(!bad.ok && bad.errors.some((e) => e.includes("임의")));
});

test("중량 미등록·덤벨 한 손/양손 미확정이면 확인 필요", () => {
  const p = personal();
  p.exercises.p_db_fly.weightKg = 10; // perHand 미정
  p.exercises.p_chest_press.weightKg = 40;
  const ctx = ctxFor({ bodyPart: "chest" }, p).ctx!;
  assert.equal(ctx.candidates.find((c) => c.id === "p_db_fly")!.weight.mode, "unknown");
  assert.equal(ctx.candidates.find((c) => c.id === "p_chest_press")!.weight.mode, "kg");
  assert.equal(ctx.candidates.find((c) => c.id === "p_bench_press")!.weight.mode, "unknown");
  p.exercises.p_db_fly.perHand = true;
  assert.deepEqual(ctxFor({ bodyPart: "chest" }, p).ctx!.candidates.find((c) => c.id === "p_db_fly")!.weight, { mode: "kg", maxKg: 10, perHand: true });
  // 상체 참고 범위 10~20은 어디에도 배정되지 않음
  assert.ok(ctxFor({ bodyPart: "chest" }, personal()).ctx!.candidates.every((c) => c.weight.mode === "unknown"));
});

test("가슴 + 전면·측면 어깨 보조", () => {
  const { ctx, v } = run({ bodyPart: "chest", shoulderAddon: true }, personal());
  const addonGroups = new Set(ctx!.candidates.filter((c) => c.role === "addon").map((c) => c.group));
  assert.deepEqual([...addonGroups].sort(), ["shoulder_front", "shoulder_front_side", "shoulder_side"]);
  assert.ok(v.ok);
  const addons = v.strength!.items.filter((i) => i.role === "addon");
  assert.ok(addons.length >= 1 && addons.length <= 2);
  assert.ok(v.strength!.items.some((i) => i.role === "main" && PERSONAL_BY_ID[i.exerciseId].group === "chest"));
});

test("등 + 후면 어깨 보조 (비하인드 제외)", () => {
  const { ctx, v } = run({ bodyPart: "back", shoulderAddon: true }, personal());
  const addonIds = ctx!.candidates.filter((c) => c.role === "addon").map((c) => c.id);
  assert.deepEqual(addonIds.sort(), ["p_face_pull", "p_reverse_pecdeck"]);
  assert.ok(v.ok && v.strength!.items.some((i) => i.role === "addon"));
});

test("어깨 보조를 끄면 보조 종목 금지, 켜면 1개 이상 필수", () => {
  const off = run({ bodyPart: "chest", shoulderAddon: false }, personal());
  assert.ok(off.ctx!.candidates.every((c) => c.role === "main"));
  const on = run({ bodyPart: "chest", shoulderAddon: true }, personal());
  on.raw.strength!.exercises = on.raw.strength!.exercises.filter((e) => on.ctx!.candidates.find((c) => c.id === e.exerciseId)!.role === "main");
  assert.equal(validatePlan(on.raw, on.plan, on.ctx, cardio).ok, false);
});

test("기구명 불명확 항목은 목록에서 삭제, 비하인드는 목록에 두고 추천 제외", () => {
  for (const id of ["p_pull_machine", "p_glute_squeeze_machine", "p_short_range_raise", "p_hinge_db_short_raise"])
    assert.equal(PERSONAL_BY_ID[id], undefined, id);
  assert.ok(PERSONAL_EXERCISES.every((e) => !/확인\)/.test(e.name)));
  assert.ok(PERSONAL_BY_ID.p_latpulldown_behind);
  const back = ctxFor({ bodyPart: "back" }, personal()).ctx!.candidates.map((c) => c.id);
  assert.ok(!back.includes("p_latpulldown_behind"));
  const arm = ctxFor({ bodyPart: "shoulder_arm" }, personal()).ctx!.candidates.map((c) => c.id);
  assert.ok(!arm.includes("p_behind_barbell_press") && !arm.includes("p_barbell_press_back"));
});

test("팔: 덤벨 우선, 머신·케이블도 후보 유지", () => {
  const { ctx, raw, plan, v } = run({ bodyPart: "shoulder_arm" }, personal());
  const tri = ctx!.candidates.filter((c) => c.group === "triceps").map((c) => c.equipment);
  assert.ok(tri.includes("cable"));
  assert.ok(tri.indexOf("dumbbell") < tri.indexOf("cable"));
  assert.ok(v.ok);
  // 삼두를 케이블만으로 구성하면 거부
  raw.strength!.exercises = [{ exerciseId: "p_cable_pushdown", sets: 2, repsMin: 15, repsMax: 20, weightKg: null, restSec: 60 }];
  const bad = validatePlan(raw, plan, ctx, cardio);
  assert.ok(!bad.ok && bad.errors.some((e) => e.includes("덤벨")));
});

test("기준을 섞지 않음: 다른 기준의 종목 id 는 거부", () => {
  const { plan, ctx, raw } = run({ bodyPart: "back" }, personal());
  raw.strength!.exercises.push({ exerciseId: "lat_pulldown", sets: 1, repsMin: 12, repsMax: 12, weightKg: 45, restSec: 60 });
  const v = validatePlan(raw, plan, ctx, cardio);
  assert.ok(!v.ok && v.errors.some((e) => e.includes("후보가 아닌")));
  // custom 기준 후보에는 개인 목록 종목이 없음
  assert.ok(ctxFor({ bodyPart: "back" }, custom).ctx!.candidates.every((c) => !c.id.startsWith("p_")));
});

test("유산소만이면 근력 기준 무시", () => {
  const { ctx, v } = run({ mode: "cardio", bodyPart: "chest", shoulderAddon: true }, personal());
  assert.equal(ctx, null);
  assert.ok(v.ok && v.strength === null);
});

// ── 검증 (직접 입력한 기준) ─────────────────────────────
function good() {
  const r = run({ desired: "hard", sleep: "enough", fatigue: "low" }, custom);
  return { plan: r.plan, ctx: r.ctx, raw: structuredClone(r.raw) as RawPlan };
}

test("검증: 평소보다 무거운 중량 거부", () => {
  const { plan, ctx, raw } = good();
  raw.strength!.exercises[0].weightKg = 50;
  assert.equal(validatePlan(raw, plan, ctx, cardio).ok, false);
});

test("검증: 모르는 중량에 숫자를 채우면 거부", () => {
  const { plan, ctx, raw } = good();
  raw.strength!.exercises = raw.strength!.exercises.filter((e) => e.exerciseId !== "db_row");
  raw.strength!.exercises.push({ exerciseId: "db_row", sets: 1, repsMin: 10, repsMax: 10, weightKg: 20, restSec: 60 });
  const v = validatePlan(raw, plan, ctx, cardio);
  assert.ok(!v.ok && v.errors.some((e) => e.includes("임의")));
});

test("검증: 미등록 종목, 시간 합계, 범위 밖 속도, 반복 수 거부", () => {
  let { plan, ctx, raw } = good();
  raw.strength!.exercises[0].exerciseId = "squat";
  assert.equal(validatePlan(raw, plan, ctx, cardio).ok, false);

  ({ plan, ctx, raw } = good());
  raw.cardio.blocks[0].segments[0].minutes += 1;
  assert.ok(!validatePlan(raw, plan, ctx, cardio).ok);

  ({ plan, ctx, raw } = good());
  raw.cardio.blocks[0].segments[0].speedKmh = 12;
  assert.ok(!validatePlan(raw, plan, ctx, cardio).ok);

  ({ plan, ctx, raw } = good());
  raw.cardio.blocks[2].repeat = 0;
  assert.ok(!validatePlan(raw, plan, ctx, cardio).ok);

  ({ plan, ctx, raw } = good());
  raw.strength!.exercises[0].repsMin = 20;
  raw.strength!.exercises[0].repsMax = 20;
  assert.ok(!validatePlan(raw, plan, ctx, cardio).ok);
});

test("검증: 근력 시간 초과 거부", () => {
  const { plan, ctx, raw } = good();
  raw.strength!.exercises = Object.entries(customEx).map(([id, b]) => ({
    exerciseId: id, sets: b.sets, repsMin: b.reps, repsMax: b.reps,
    weightKg: b.bodyweight || b.weightKg === null ? null : b.weightKg, restSec: 180,
  }));
  const v = validatePlan(raw, plan, ctx, cardio);
  assert.ok(!v.ok && v.errors.some((e) => e.includes("상한")));
});

test("검증: 강하게인데 인터벌이 없으면 거부", () => {
  const { plan, ctx, raw } = good();
  raw.cardio.blocks[2].segments = raw.cardio.blocks[2].segments.map((s) => ({ ...s, kind: "steady" as const }));
  assert.ok(!validatePlan(raw, plan, ctx, cardio).ok);
});
