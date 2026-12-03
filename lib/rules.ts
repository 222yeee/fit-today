// 몸 상태 → 강도 결정 규칙. 화면(미리보기)과 서버(강제)가 같은 함수를 사용한다.
import { INTENSITY_LABEL } from "./catalog.ts";
import type { StrengthContext } from "./strength.ts";
import type {
  BodyStatus,
  CardioRanges,
  Choice,
  Inputs,
  Intensity,
  ResolvedPlan,
} from "./types.ts";

const ORDER: Intensity[] = ["light", "normal", "hard"];
const minIntensity = (a: Intensity, b: Intensity): Intensity =>
  ORDER.indexOf(a) <= ORDER.indexOf(b) ? a : b;

/**
 * 몸 상태는 수면·피로만으로 판단한다. 기분은 강도 계산에 쓰지 않는다.
 * - 수면 부족 + 피로 높음 → poor (최대 '가볍게')
 * - 둘 중 하나 → caution (최대 '평소처럼')
 * - 그 외 → good (희망 강도 그대로)
 */
export function assessBody(inputs: Pick<Inputs, "sleep" | "fatigue">): {
  status: BodyStatus;
  cap: Intensity;
  reasons: string[];
} {
  const reasons: string[] = [];
  if (inputs.sleep === "short") reasons.push("수면이 부족해요");
  if (inputs.fatigue === "high") reasons.push("피로도가 높아요");
  if (reasons.length === 2) return { status: "poor", cap: "light", reasons };
  if (reasons.length === 1) return { status: "caution", cap: "normal", reasons };
  return { status: "good", cap: "hard", reasons };
}

const BODY_VOLUME: Record<BodyStatus, number> = { good: 1, caution: 0.75, poor: 0.6 };

export function resolvePlan(inputs: Inputs, choice: Choice | null): ResolvedPlan {
  const body = assessBody(inputs);
  const notBodyGood = body.status !== "good";
  const needsChoice = inputs.mode === "strength_cardio" && notBodyGood;
  const effectiveChoice: Choice | null = needsChoice ? choice : null;
  const includeStrength =
    inputs.mode === "strength_cardio" && effectiveChoice !== "cardio_only";

  let effective = minIntensity(inputs.desired, body.cap);
  if (effectiveChoice === "cardio_only") effective = "light";
  const lowered = effective !== inputs.desired;

  const reasons: string[] = [];
  if (lowered || notBodyGood) {
    reasons.push(...body.reasons);
    if (lowered) {
      reasons.push(
        `희망 강도 '${INTENSITY_LABEL[inputs.desired]}' 대신 '${INTENSITY_LABEL[effective]}'로 낮췄어요`,
      );
    }
  }

  let volumeFactor = BODY_VOLUME[body.status];
  if (inputs.desired === "light") volumeFactor = Math.min(volumeFactor, 0.8);
  const strengthBudgetMin = includeStrength
    ? Math.max(10, Math.floor(inputs.strengthMinutes * BODY_VOLUME[body.status]))
    : 0;

  const notes: string[] = [];
  if (includeStrength) {
    notes.push(inputs.strengthBasis === "personal" ? "근력은 '내 운동 기준'으로 만들어요" : "근력은 '직접 입력한 기준'으로 만들어요");
  }
  if (inputs.mood !== "normal") {
    notes.push("기분은 강도를 올리거나 낮추는 데 쓰지 않았어요");
  }
  if (includeStrength && notBodyGood) {
    notes.push(
      `근력은 운동량을 줄였어요 (세트 상한 ×${volumeFactor}, 시간 ${strengthBudgetMin}분 이내)`,
    );
  }

  return {
    inputs,
    choice: effectiveChoice,
    body: body.status,
    cap: body.cap,
    effective,
    lowered,
    reasons,
    needsChoice,
    includeStrength,
    volumeFactor,
    strengthBudgetMin,
    cardioStyle: effective === "light" ? "easy" : effective === "normal" ? "steady" : "interval",
    cardioSetup: inputs.cardioSetup,
    notes,
  };
}

/** 근력 세트 상한 (평소 세트 × 비율, 최소 1) */
export function maxSetsFor(baselineSets: number, volumeFactor: number): number {
  return Math.max(1, Math.round(baselineSets * volumeFactor));
}

/** 생성 전에 사용자에게 입력을 요청해야 하는 항목 */
export function missingRequirements(
  plan: ResolvedPlan,
  cardio: CardioRanges,
  strength: StrengthContext | null,
): string[] {
  const missing: string[] = [];
  if (plan.needsChoice && !plan.choice) {
    missing.push("몸 상태가 좋지 않아요. '저강도 유산소 60분만' 또는 '근력 유지' 중 하나를 골라 주세요");
  }
  const setup = plan.cardioSetup;
  if ((setup === "treadmill" || setup === "combo") && !validRange(cardio.treadmill)) {
    missing.push("러닝머신 익숙한 속도 범위(km/h)를 입력해 주세요");
  }
  if ((setup === "stairs" || setup === "combo") && !validRange(cardio.stairs)) {
    missing.push("천국의 계단 익숙한 레벨 범위를 입력해 주세요");
  }
  if (plan.includeStrength) {
    if (!strength || strength.basis !== plan.inputs.strengthBasis) {
      missing.push("선택한 근력 기준 데이터가 없어요");
    } else if (!strength.candidates.some((c) => c.role === "main")) {
      missing.push(
        strength.basis === "custom"
          ? "선택한 부위 운동의 평소 세트·반복을 하나 이상 입력해 주세요"
          : "선택한 부위에 추천할 수 있는 운동이 없어요",
      );
    }
  }
  return missing;
}

export function validRange(r: { min: number; max: number } | null | undefined): boolean {
  return !!r && Number.isFinite(r.min) && Number.isFinite(r.max) && r.min > 0 && r.max >= r.min;
}
