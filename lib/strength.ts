// 선택한 근력 기준 하나에서 이번 요청의 후보 종목을 만든다.
// 두 기준의 값은 절대 섞지 않는다: custom 이면 catalog+직접 입력 값, personal 이면 개인 목록+개인 값만.
import { EXERCISES } from "./catalog.ts";
import {
  ADDON_GROUPS,
  DEFAULT_PERSONAL_SETTING,
  PERSONAL_EXERCISES,
  PERSONAL_LIGHT_REPS,
  PERSONAL_REPS,
  autoExcludeReason,
  personalWeightConfirmed,
} from "./personal.ts";
import { maxSetsFor } from "./rules.ts";
import type { PersonalGroup, ResolvedPlan, StrengthBasis, StrengthCandidate, StrengthPayload } from "./types.ts";

export interface StrengthContext {
  basis: StrengthBasis;
  candidates: StrengthCandidate[];
  /** 어깨 보조 종목을 넣어야 하는지 (내 운동 기준 + 가슴/등 + 사용자가 켬) */
  addonGroups: PersonalGroup[] | null;
}

export const MAX_ADDONS = 2;

export function buildStrengthContext(plan: ResolvedPlan, payload: StrengthPayload | null): StrengthContext | null {
  if (!plan.includeStrength || !payload) return null;
  return payload.basis === "custom" ? customContext(plan, payload.exercises) : personalContext(plan, payload.exercises);
}

function customContext(
  plan: ResolvedPlan,
  exercises: Extract<StrengthPayload, { basis: "custom" }>["exercises"],
): StrengthContext {
  const candidates: StrengthCandidate[] = [];
  for (const e of EXERCISES) {
    if (e.part !== plan.inputs.bodyPart) continue;
    const b = exercises[e.id];
    if (!b || !(b.sets > 0) || !(b.reps > 0)) continue;
    candidates.push({
      id: e.id,
      name: e.name,
      role: "main",
      group: null,
      equipment: null,
      maxSets: maxSetsFor(b.sets, plan.volumeFactor),
      reps: { kind: "upTo", max: b.reps },
      weight: b.bodyweight
        ? { mode: "bodyweight" }
        : b.weightKg === null
          ? { mode: "unknown" }
          : { mode: "kg", maxKg: b.weightKg, perHand: null },
    });
  }
  return { basis: "custom", candidates, addonGroups: null };
}

function personalContext(
  plan: ResolvedPlan,
  exercises: Extract<StrengthPayload, { basis: "personal" }>["exercises"],
): StrengthContext {
  const part = plan.inputs.bodyPart;
  const addonGroups = plan.inputs.shoulderAddon ? (ADDON_GROUPS[part] ?? null) : null;
  const candidates: StrengthCandidate[] = [];
  for (const e of PERSONAL_EXERCISES) {
    const isMain = e.parts.includes(part);
    const isAddon = !isMain && !!addonGroups?.includes(e.group);
    if (!isMain && !isAddon) continue;
    // 값이 없으면 기본값(중량 없음)으로 — 서버가 중량을 지어내지 않는다
    const s = exercises[e.id] ?? DEFAULT_PERSONAL_SETTING;
    if (autoExcludeReason(e)) continue;
    candidates.push({
      id: e.id,
      name: e.name,
      role: isMain ? "main" : "addon",
      group: e.group,
      equipment: e.equipment,
      maxSets: maxSetsFor(s.sets, plan.volumeFactor),
      reps: {
        kind: "options",
        options: s.lightWeight ? [{ ...PERSONAL_REPS }, { ...PERSONAL_LIGHT_REPS }] : [{ ...PERSONAL_REPS }],
      },
      weight: personalWeightConfirmed(e, s)
        ? { mode: "kg", maxKg: s.weightKg!, perHand: e.equipment === "dumbbell" ? s.perHand : null }
        : { mode: "unknown" },
    });
  }
  // 팔은 덤벨 종목 우선: 같은 그룹 안에서 덤벨을 앞에 둔다 (머신·케이블도 후보로 유지)
  candidates.sort((a, b) => armRank(a) - armRank(b));
  return { basis: "personal", candidates, addonGroups };
}

const ARM_GROUPS: (PersonalGroup | null)[] = ["triceps", "biceps"];
function armRank(c: StrengthCandidate): number {
  if (!ARM_GROUPS.includes(c.group)) return 0;
  return c.equipment === "dumbbell" ? 0 : 1;
}
export const isArmGroup = (g: PersonalGroup | null) => ARM_GROUPS.includes(g);

/** 반복 표시: 15~20회 / 약 30회 / 12회 */
export function repsLabel(min: number, max: number): string {
  if (min === max) return min >= 30 ? `약 ${min}회` : `${min}회`;
  return `${min}~${max}회`;
}
