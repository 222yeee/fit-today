// AI 요청 프롬프트와 출력 스키마 (검증 규칙과 같은 내용을 모델에 알려준다)
import { BODY_PART_LABEL, EQUIPMENT_LABEL, INTENSITY_LABEL, SETUP_LABEL } from "./catalog.ts";
import { availableExercises, maxSetsFor } from "./rules.ts";
import type { Baselines, ResolvedPlan } from "./types.ts";

export const SYSTEM_PROMPT = `당신은 헬스장 루틴을 짜는 코치입니다. 앱이 이미 사용자의 몸 상태로 강도를 결정했으니, 주어진 제약 안에서만 오늘 루틴을 JSON으로 작성하세요.
- 제약을 넘는 값(평소보다 무거운 중량, 상한보다 많은 세트, 등록 범위 밖 속도·레벨)은 절대 쓰지 마세요. 앱이 검증해서 어긋나면 루틴 전체를 버립니다.
- 평소 중량을 모르는 종목은 weightKg 를 null 로 두세요. 숫자를 지어내지 마세요.
- summary, note, name 은 짧은 한국어로 씁니다.`;

export function buildUserPrompt(plan: ResolvedPlan, baselines: Baselines): string {
  const lines: string[] = [];
  lines.push(`적용 강도: ${INTENSITY_LABEL[plan.effective]} (희망: ${INTENSITY_LABEL[plan.inputs.desired]})`);
  if (plan.reasons.length) lines.push(`강도 조정 이유: ${plan.reasons.join(", ")}`);

  if (plan.includeStrength) {
    const exs = availableExercises(plan.inputs, baselines).map((e) => {
      const b = baselines.exercises[e.id];
      const weight = b.bodyweight ? "맨몸(weightKg=null)" : b.weightKg === null ? "모름(weightKg=null)" : `${b.weightKg}kg 이하`;
      return `  - ${e.id} (${e.name}): 세트 최대 ${maxSetsFor(b.sets, plan.volumeFactor)}, 반복 최대 ${b.reps}, 중량 ${weight}`;
    });
    lines.push(
      "",
      `## 근력 (${BODY_PART_LABEL[plan.inputs.bodyPart]})`,
      `휴식 포함 시간 상한: ${plan.strengthBudgetMin}분. 앱 계산식: 종목별 세트×(반복×4초+restSec)+30초, 합계가 상한 이하.`,
      "상한의 70~100%를 채우되 넘지 마세요. restSec 는 30~180 정수. 아래 종목 id 만 사용, 중복 금지:",
      ...exs,
    );
    if (plan.volumeFactor < 1) lines.push("몸 상태 때문에 운동량을 줄인 날입니다. 중량도 평소보다 낮게 잡아도 됩니다.");
  } else {
    lines.push("", "## 근력: 없음 (strength 는 null)");
  }

  const eq: string[] = [];
  if (plan.cardioSetup !== "stairs" && baselines.treadmill)
    eq.push(`  - treadmill (${EQUIPMENT_LABEL.treadmill}): speedKmh ${baselines.treadmill.min}~${baselines.treadmill.max}, 0.1 단위, level=null`);
  if (plan.cardioSetup !== "treadmill" && baselines.stairs)
    eq.push(`  - stairs (${EQUIPMENT_LABEL.stairs}): level ${baselines.stairs.min}~${baselines.stairs.max} 정수, speedKmh=null`);

  const style = {
    easy: "저강도: fast 구간 금지, 모든 구간이 각 기구 범위의 하위 50% 이내. 느린 구간 위주, repeat≥2 블록이면 recovery 시간 합 ≥ 나머지 시간 합(회복을 길게).",
    steady: "평소: 모든 구간이 범위 하위 80% 이내. 꾸준한 유지 구간 위주, 약간의 변화는 허용.",
    interval: "강하게: repeat≥2 블록 안에 fast(범위 상위 30% 이상)와 recovery(하위 40% 이하)를 번갈아 배치.",
  }[plan.cardioStyle];

  lines.push(
    "",
    `## 유산소: ${SETUP_LABEL[plan.cardioSetup]}, 정확히 60분 (근력 시간과 별도)`,
    ...eq,
    plan.cardioSetup === "combo" ? "두 기구를 모두 사용하세요." : "선택한 기구만 사용하세요.",
    style,
    "구성: 첫 블록 repeat=1 이고 첫 구간 kind=warmup, 마지막 블록 repeat=1 이고 마지막 구간 kind=cooldown. 워밍업·정리운동은 범위 하위 40% 이내.",
    "minutes 는 0.5분 단위. 전체 합계 = Σ(블록 repeat × 블록 안 구간 minutes 합) = 60.",
  );
  return lines.join("\n");
}

const nullable = (schema: object) => ({ anyOf: [schema, { type: "null" }] });

export function outputSchema(plan: ResolvedPlan, allowedIds: string[]) {
  const equipment =
    plan.cardioSetup === "combo" ? ["treadmill", "stairs"] : [plan.cardioSetup];
  const strength = plan.includeStrength
    ? {
        type: "object",
        additionalProperties: false,
        required: ["summary", "exercises"],
        properties: {
          summary: { type: "string" },
          exercises: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["exerciseId", "sets", "reps", "weightKg", "restSec", "note"],
              properties: {
                exerciseId: { type: "string", enum: allowedIds },
                sets: { type: "integer" },
                reps: { type: "integer" },
                weightKg: nullable({ type: "number" }),
                restSec: { type: "integer" },
                note: { type: "string" },
              },
            },
          },
        },
      }
    : { type: "null" };

  return {
    type: "object",
    additionalProperties: false,
    required: ["strength", "cardio"],
    properties: {
      strength,
      cardio: {
        type: "object",
        additionalProperties: false,
        required: ["summary", "blocks"],
        properties: {
          summary: { type: "string" },
          blocks: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["name", "repeat", "segments"],
              properties: {
                name: { type: "string" },
                repeat: { type: "integer" },
                segments: {
                  type: "array",
                  items: {
                    type: "object",
                    additionalProperties: false,
                    required: ["kind", "equipment", "minutes", "speedKmh", "level"],
                    properties: {
                      kind: { type: "string", enum: ["warmup", "steady", "fast", "recovery", "cooldown"] },
                      equipment: { type: "string", enum: equipment },
                      minutes: { type: "number" },
                      speedKmh: nullable({ type: "number" }),
                      level: nullable({ type: "integer" }),
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  } as const;
}
