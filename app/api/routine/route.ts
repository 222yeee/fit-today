import { NextResponse } from "next/server";
import { z } from "zod";
import { RoutineGenerationError, generateValidated } from "@/lib/ai.ts";
import { EXERCISE_BY_ID } from "@/lib/catalog.ts";
import { PERSONAL_BY_ID } from "@/lib/personal.ts";
import { missingRequirements, resolvePlan } from "@/lib/rules.ts";
import { buildStrengthContext } from "@/lib/strength.ts";
import type { Routine, RoutineResponse } from "@/lib/types.ts";

export const runtime = "nodejs";
export const maxDuration = 300;

const range = z.strictObject({ min: z.number().positive(), max: z.number().positive() }).nullable();

const customExercise = z.strictObject({
  sets: z.number().int().min(1).max(20),
  reps: z.number().int().min(1).max(100),
  weightKg: z.number().positive().max(1000).nullable(),
  bodyweight: z.boolean(),
});
const personalExercise = z.strictObject({
  sets: z.number().int().min(1).max(10),
  lightWeight: z.boolean(),
  weightKg: z.number().positive().max(1000).nullable(),
  perHand: z.boolean().nullable(),
});

// 두 기준은 모양이 다르고 strict 이라 한 요청에 섞이면 거부된다. 종목 id 도 각 기준의 목록에 있어야 한다.
const strengthPayload = z.discriminatedUnion("basis", [
  z.strictObject({
    basis: z.literal("custom"),
    exercises: z.record(z.string(), customExercise).refine((r) => Object.keys(r).every((id) => id in EXERCISE_BY_ID), "직접 입력한 기준에 없는 종목"),
  }),
  z.strictObject({
    basis: z.literal("personal"),
    exercises: z.record(z.string(), personalExercise).refine((r) => Object.keys(r).every((id) => id in PERSONAL_BY_ID), "내 운동 기준에 없는 종목"),
  }),
]);

const RequestSchema = z.strictObject({
  inputs: z.strictObject({
    sleep: z.enum(["short", "normal", "enough"]),
    fatigue: z.enum(["low", "normal", "high"]),
    mood: z.enum(["bad", "normal", "good"]),
    desired: z.enum(["light", "normal", "hard"]),
    mode: z.enum(["strength_cardio", "cardio"]),
    bodyPart: z.enum(["back", "shoulder_arm", "chest", "glute", "legs"]),
    strengthMinutes: z.union([z.literal(20), z.literal(30), z.literal(45)]),
    cardioSetup: z.enum(["treadmill", "stairs", "combo"]),
    strengthBasis: z.enum(["personal", "custom"]),
    shoulderAddon: z.boolean(),
  }),
  choice: z.enum(["cardio_only", "keep_strength"]).nullable(),
  cardio: z.strictObject({ treadmill: range, stairs: range }),
  strength: strengthPayload.nullable(),
});

function reply(body: RoutineResponse, status = 200) {
  return NextResponse.json(body, { status });
}

export async function POST(req: Request) {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return reply({ ok: false, error: "요청 형식이 올바르지 않아요" }, 400);
  }
  const parsed = RequestSchema.safeParse(json);
  if (!parsed.success) return reply({ ok: false, error: "입력값이 올바르지 않아요" }, 400);
  const { inputs, choice, cardio, strength } = parsed.data;

  // 강도는 서버에서 다시 계산한다 (클라이언트 값을 믿지 않음)
  const plan = resolvePlan(inputs, choice);
  if (plan.includeStrength && strength && strength.basis !== inputs.strengthBasis) {
    return reply({ ok: false, error: "선택한 근력 기준과 보낸 기준 데이터가 달라요" }, 400);
  }
  const strengthCtx = buildStrengthContext(plan, plan.includeStrength ? strength : null);
  const missing = missingRequirements(plan, cardio, strengthCtx);
  if (missing.length) return reply({ ok: false, error: "먼저 입력이 필요해요", missing }, 422);

  try {
    const { result, source } = await generateValidated(plan, strengthCtx, cardio);
    const routine: Routine = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      source,
      plan,
      strength: result.strength,
      cardio: result.cardio,
    };
    return reply({ ok: true, routine });
  } catch (err) {
    if (err instanceof RoutineGenerationError) return reply({ ok: false, error: err.message }, 502);
    console.error("[routine] unexpected", err);
    return reply({ ok: false, error: "루틴을 만들지 못했어요" }, 500);
  }
}
