import { NextResponse } from "next/server";
import { z } from "zod";
import { RoutineGenerationError, generateValidated } from "@/lib/ai.ts";
import { missingRequirements, resolvePlan } from "@/lib/rules.ts";
import type { Routine, RoutineResponse } from "@/lib/types.ts";

export const runtime = "nodejs";
export const maxDuration = 300;

const range = z.object({ min: z.number().positive(), max: z.number().positive() }).nullable();

const RequestSchema = z.object({
  inputs: z.object({
    sleep: z.enum(["short", "normal", "enough"]),
    fatigue: z.enum(["low", "normal", "high"]),
    mood: z.enum(["bad", "normal", "good"]),
    desired: z.enum(["light", "normal", "hard"]),
    mode: z.enum(["strength_cardio", "cardio"]),
    bodyPart: z.enum(["back", "shoulder_arm", "chest", "glute", "legs"]),
    strengthMinutes: z.union([z.literal(20), z.literal(30), z.literal(45)]),
    cardioSetup: z.enum(["treadmill", "stairs", "combo"]),
  }),
  choice: z.enum(["cardio_only", "keep_strength"]).nullable(),
  baselines: z.object({
    exercises: z.record(
      z.string(),
      z.object({
        sets: z.number().int().min(1).max(20),
        reps: z.number().int().min(1).max(100),
        weightKg: z.number().positive().max(1000).nullable(),
        bodyweight: z.boolean(),
      }),
    ),
    treadmill: range,
    stairs: range,
  }),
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
  const { inputs, choice, baselines } = parsed.data;

  // 강도는 서버에서 다시 계산한다 (클라이언트 값을 믿지 않음)
  const plan = resolvePlan(inputs, choice);
  const missing = missingRequirements(plan, baselines);
  if (missing.length) return reply({ ok: false, error: "먼저 입력이 필요해요", missing }, 422);

  try {
    const { result, source } = await generateValidated(plan, baselines);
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
