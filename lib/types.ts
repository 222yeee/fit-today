// 화면·서버가 공유하는 도메인 타입

export type Sleep = "short" | "normal" | "enough";
export type Fatigue = "low" | "normal" | "high";
export type Mood = "bad" | "normal" | "good";
export type Intensity = "light" | "normal" | "hard";
export type Mode = "strength_cardio" | "cardio";
export type BodyPart = "back" | "shoulder_arm" | "chest" | "glute" | "legs";
export type StrengthMinutes = 20 | 30 | 45;
export type CardioSetup = "treadmill" | "stairs" | "combo";
/** 근력 기준: 내 운동 기준(개인 목록) / 직접 입력한 기준 */
export type StrengthBasis = "personal" | "custom";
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
  strengthBasis: StrengthBasis;
  /** 내 운동 기준 + 가슴/등일 때 어깨 보조 종목을 시간 안에서 함께 넣을지 */
  shoulderAddon: boolean;
}

/** 직접 입력한 기준: 운동별 평소 값. weightKg=null 이고 bodyweight=false 면 "중량 모름" */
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

/** 직접 입력한 기준 + 유산소 기구 범위 (기존 저장 구조 유지) */
export interface Baselines {
  exercises: Record<string, ExerciseBaseline>;
  /** 러닝머신 익숙한 속도 범위 (km/h) */
  treadmill: Range | null;
  /** 천국의 계단 익숙한 레벨 범위 */
  stairs: Range | null;
}

export interface CardioRanges {
  treadmill: Range | null;
  stairs: Range | null;
}

// ── 내 운동 기준 ──────────────────────────────────────────
export type PersonalGroup =
  | "back"
  | "chest"
  | "triceps"
  | "biceps"
  | "lower"
  | "shoulder_front"
  | "shoulder_side"
  | "shoulder_rear"
  | "shoulder_front_side";

export type Equip = "dumbbell" | "barbell" | "machine" | "cable" | "smith" | "plate" | "other";

/** 내 운동 기준: 운동별로 사용자가 정한 값 (운동 목록 자체와 분리) */
export interface PersonalSetting {
  /** 평소 세트 (기본 5). 컨디션·시간에 따라 줄어든다 */
  sets: number;
  /** '가벼운 중량'으로 등록 → 세트당 약 30회도 후보 */
  lightWeight: boolean;
  /** 확정된 실제 kg. null 이면 '기준 중량 확인 필요' */
  weightKg: number | null;
  /** 덤벨 종목: true=한 손 기준, false=양손 합계, null=미확정 */
  perHand: boolean | null;
}

export interface PersonalStore {
  exercises: Record<string, PersonalSetting>;
  /** 상체 전체 참고 범위(kg). 종목에 자동 배정하지 않는다 */
  upperRefKg: Range;
}

/** 생성 요청에는 선택한 기준 하나만 담는다 */
export type StrengthPayload =
  | { basis: "custom"; exercises: Record<string, ExerciseBaseline> }
  | { basis: "personal"; exercises: Record<string, PersonalSetting> };

// ── 유산소 ───────────────────────────────────────────────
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

// ── 근력 후보·결과 ─────────────────────────────────────────
export type WeightMode = "kg" | "bodyweight" | "unknown";

export type RepsRule =
  | { kind: "upTo"; max: number }
  | { kind: "options"; options: { min: number; max: number }[] };

/** 선택한 기준에서 이번 요청에 쓸 수 있는 종목 (서버 검증·프롬프트·시연 생성기가 공유) */
export interface StrengthCandidate {
  id: string;
  name: string;
  role: "main" | "addon";
  group: PersonalGroup | null;
  equipment: Equip | null;
  maxSets: number;
  reps: RepsRule;
  weight: { mode: "kg"; maxKg: number; perHand: boolean | null } | { mode: "bodyweight" } | { mode: "unknown" };
}

export interface StrengthItem {
  exerciseId: string;
  name: string;
  role: "main" | "addon";
  equipment: Equip | null;
  sets: number;
  repsMin: number;
  repsMax: number;
  weightKg: number | null;
  weightMode: WeightMode;
  perHand: boolean | null;
  restSec: number;
  estSec: number;
}

export interface Routine {
  id: string;
  createdAt: string;
  source: "ai" | "mock";
  plan: ResolvedPlan;
  strength: {
    basis: StrengthBasis;
    items: StrengthItem[];
    totalSec: number;
    budgetMin: number;
  } | null;
  cardio: {
    setup: CardioSetup;
    blocks: CardioBlock[];
    totalMin: number;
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
  cardio: CardioRanges;
  strength: StrengthPayload | null;
}

export type RoutineResponse =
  | { ok: true; routine: Routine }
  | { ok: false; error: string; missing?: string[] };
