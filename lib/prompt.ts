// AI 요청 프롬프트와 출력 스키마 (검증 규칙과 같은 내용을 모델에 알려준다)
import { BODY_PART_LABEL, EQUIPMENT_LABEL, INTENSITY_LABEL, SETUP_LABEL } from "./catalog.ts";
import { EQUIP_LABEL, GROUP_LABEL } from "./personal.ts";
import { MAX_ADDONS, type StrengthContext } from "./strength.ts";
import type { CardioRanges, ResolvedPlan, StrengthCandidate } from "./types.ts";

export const SYSTEM_PROMPT = `당신은 헬스장 루틴을 짜는 코치입니다. 앱이 이미 사용자의 몸 상태로 강도를 결정했으니, 주어진 제약 안에서만 오늘 루틴을 JSON으로 작성하세요.
- 제약을 넘는 값(등록보다 무거운 중량, 상한보다 많은 세트, 허용되지 않은 반복, 등록 범위 밖 속도·레벨)은 절대 쓰지 마세요. 앱이 검증해서 어긋나면 루틴 전체를 버립니다.
- 기준 중량이 확정되지 않은 종목은 weightKg 를 null 로 두세요. 숫자를 지어내거나 다른 종목의 중량을 옮겨 쓰지 마세요.
- 블록 name 은 짧은 한국어로 씁니다.`;

function candidateLine(c: StrengthCandidate): string {
  const reps =
    c.reps.kind === "upTo"
      ? `반복 1~${c.reps.max} (repsMin=repsMax)`
      : `반복 ${c.reps.options.map((o) => `(repsMin=${o.min}, repsMax=${o.max})`).join(" 또는 ")} 중 하나`;
  const weight =
    c.weight.mode === "kg"
      ? `중량 ${c.weight.maxKg}kg 이하${c.weight.perHand === true ? "(덤벨 한 손 기준)" : c.weight.perHand === false ? "(양손 합계)" : ""}`
      : c.weight.mode === "bodyweight"
        ? "맨몸(weightKg=null)"
        : "기준 중량 확인 필요(weightKg=null)";
  const tag = [c.group ? GROUP_LABEL[c.group] : null, c.equipment ? EQUIP_LABEL[c.equipment] : null]
    .filter(Boolean)
    .join("·");
  return `  - ${c.id} (${c.name}${tag ? `, ${tag}` : ""}): 세트 최대 ${c.maxSets}, ${reps}, ${weight}`;
}

export function buildUserPrompt(plan: ResolvedPlan, strength: StrengthContext | null, cardio: CardioRanges): string {
  const lines: string[] = [];
  lines.push(`적용 강도: ${INTENSITY_LABEL[plan.effective]} (희망: ${INTENSITY_LABEL[plan.inputs.desired]})`);
  if (plan.reasons.length) lines.push(`강도 조정 이유: ${plan.reasons.join(", ")}`);

  if (plan.includeStrength && strength) {
    const mains = strength.candidates.filter((c) => c.role === "main");
    const addons = strength.candidates.filter((c) => c.role === "addon");
    lines.push(
      "",
      `## 근력 (${BODY_PART_LABEL[plan.inputs.bodyPart]}, ${strength.basis === "personal" ? "내 운동 기준" : "직접 입력한 기준"})`,
      `휴식 포함 시간 상한: ${plan.strengthBudgetMin}분. 앱 계산식: 종목별 세트×(repsMax×4초+restSec)+30초, 합계가 상한 이하.`,
      "상한의 70~100%를 채우되 넘지 마세요. restSec 는 30~180 정수. 아래 종목 id 만 사용, 중복 금지.",
      "세트 수는 상한 이하에서 시간과 컨디션에 맞게 줄여도 됩니다.",
      "주 운동 후보 (하나 이상 포함):",
      ...mains.map(candidateLine),
    );
    if (strength.addonGroups && addons.length) {
      lines.push(`어깨 보조 후보 (주 운동 뒤에 1~${MAX_ADDONS}개 포함):`, ...addons.map(candidateLine));
    }
    if (mains.some((c) => c.group === "triceps" || c.group === "biceps")) {
      lines.push("팔(삼두·이두)은 덤벨 종목을 우선하세요. 같은 그룹의 머신·케이블을 쓰려면 그 그룹 덤벨 종목도 함께 넣으세요.");
    }
    if (plan.volumeFactor < 1) lines.push("몸 상태 때문에 운동량을 줄인 날입니다. 중량도 등록값보다 낮게 잡아도 됩니다.");
  } else {
    lines.push("", "## 근력: 없음 (strength 는 null)");
  }

  const eq: string[] = [];
  if (plan.cardioSetup !== "stairs" && cardio.treadmill)
    eq.push(`  - treadmill (${EQUIPMENT_LABEL.treadmill}): speedKmh ${cardio.treadmill.min}~${cardio.treadmill.max}, 0.1 단위, level=null`);
  if (plan.cardioSetup !== "treadmill" && cardio.stairs)
    eq.push(`  - stairs (${EQUIPMENT_LABEL.stairs}): level ${cardio.stairs.min}~${cardio.stairs.max} 정수, speedKmh=null`);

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
  const equipment = plan.cardioSetup === "combo" ? ["treadmill", "stairs"] : [plan.cardioSetup];
  const strength =
    plan.includeStrength && allowedIds.length
      ? {
          type: "object",
          additionalProperties: false,
          required: ["exercises"],
          properties: {
            exercises: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["exerciseId", "sets", "repsMin", "repsMax", "weightKg", "restSec"],
                properties: {
                  exerciseId: { type: "string", enum: allowedIds },
                  sets: { type: "integer" },
                  repsMin: { type: "integer" },
                  repsMax: { type: "integer" },
                  weightKg: nullable({ type: "number" }),
                  restSec: { type: "integer" },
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
        required: ["blocks"],
        properties: {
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
