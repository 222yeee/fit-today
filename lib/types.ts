// 화면·서버가 공유하는 도메인 타입

export type Sleep = "short" | "normal" | "enough";
export type Fatigue = "low" | "normal" | "high";
export type Mood = "bad" | "normal" | "good";
export type Intensity = "light" | "normal" | "hard";
export type Mode = "strength_cardio" | "cardio";
export type BodyPart = "back" | "shoulder_arm" | "chest" | "glute" | "legs";
export type StrengthMinutes = 20 | 30 | 45;
export type CardioSetup = "treadmill" | "stairs" | "combo";
/** 몸 상태가 좋지 않을 때 근력+유산소 사용자에게 받는 선택 */
export type Choice = "cardio_only" | "keep_strength";

export interface Inputs {
  sleep: Sleep;
  fatigue: Fatigue;
  mood: Mood;
  desired: Intensity;
  mode: Mode;
  bodyPart: BodyPart;
  strengthMinutes: StrengthMinutes;
  cardioSetup: CardioSetup;
}

/** 운동별 평소 기준. weightKg=null 이고 bodyweight=false 면 "중량 모름" */
export interface ExerciseBaseline {
  sets: number;
  reps: number;
  weightKg: number | null;
  bodyweight: boolean;
}

export interface Range {
  min: number;
  max: number;
}

export interface Baselines {
  exercises: Record<string, ExerciseBaseline>;
  /** 러닝머신 익숙한 속도 범위 (km/h) */
  treadmill: Range | null;
  /** 천국의 계단 익숙한 레벨 범위 */
  stairs: Range | null;
}

export type Equipment = "treadmill" | "stairs";
export type SegmentKind = "warmup" | "steady" | "fast" | "recovery" | "cooldown";

export interface CardioSegment {
  kind: SegmentKind;
  equipment: Equipment;
  minutes: number;
  speedKmh: number | null;
  level: number | null;
}

export interface CardioBlock {
  name: string;
  repeat: number;
  segments: CardioSegment[];
}

export type WeightMode = "kg" | "bodyweight" | "unknown";

export interface StrengthItem {
  exerciseId: string;
  name: string;
  sets: number;
  reps: number;
  weightKg: number | null;
  weightMode: WeightMode;
  restSec: number;
  estSec: number;
  note: string;
}

export interface Routine {
  id: string;
  createdAt: string;
  source: "ai" | "mock";
  plan: ResolvedPlan;
  strength: {
    items: StrengthItem[];
    totalSec: number;
    budgetMin: number;
    summary: string;
  } | null;
  cardio: {
    setup: CardioSetup;
    blocks: CardioBlock[];
    totalMin: number;
    summary: string;
  };
}

export type BodyStatus = "good" | "caution" | "poor";

export interface ResolvedPlan {
  inputs: Inputs;
  choice: Choice | null;
  body: BodyStatus;
  /** 몸 상태가 허용하는 최대 강도 */
  cap: Intensity;
  /** 실제 적용 강도 */
  effective: Intensity;
  lowered: boolean;
  reasons: string[];
  needsChoice: boolean;
  includeStrength: boolean;
  /** 근력 세트 상한에 곱하는 비율 (1 = 평소 그대로) */
  volumeFactor: number;
  /** 휴식 포함 근력 시간 상한(분) */
  strengthBudgetMin: number;
  cardioStyle: "easy" | "steady" | "interval";
  cardioSetup: CardioSetup;
  notes: string[];
}

export interface RoutineRequest {
  inputs: Inputs;
  choice: Choice | null;
  baselines: Baselines;
}

export type RoutineResponse =
  | { ok: true; routine: Routine }
  | { ok: false; error: string; missing?: string[] };
