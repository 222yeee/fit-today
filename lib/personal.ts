// 내 운동 기준: 사용자가 쓰는 부위별 운동 목록과 초기값.
// 이름은 사용자가 쓰는 표현을 그대로 보존한다.
import type { BodyPart, Equip, PersonalGroup, PersonalSetting, PersonalStore } from "./types.ts";

export interface PersonalExercise {
  id: string;
  /** 사용자가 쓰는 이름 그대로 */
  name: string;
  group: PersonalGroup;
  /** 이 부위를 고르면 주 운동 후보 */
  parts: BodyPart[];
  equipment: Equip;
  /** 비하인드 동작 → 목록에는 보존, 자동 추천에서는 항상 제외 */
  behind?: boolean;
}

const BACK: BodyPart[] = ["back"];
const CHEST: BodyPart[] = ["chest"];
const ARM: BodyPart[] = ["shoulder_arm"];

export const PERSONAL_EXERCISES: PersonalExercise[] = [
  // 등
  { id: "p_latpulldown_under", name: "랫풀다운(언더그립)", group: "back", parts: BACK, equipment: "machine" },
  { id: "p_latpulldown_behind", name: "랫풀다운(비하인드 변형)", group: "back", parts: BACK, equipment: "machine", behind: true },
  { id: "p_seated_row_machine", name: "시티드 로우 머신", group: "back", parts: BACK, equipment: "machine" },
  { id: "p_cable_seated_row", name: "케이블 시티드 로우(D자 손잡이·스트레이트 바)", group: "back", parts: BACK, equipment: "cable" },
  { id: "p_straight_arm_pulldown", name: "스트레이트 암 풀다운", group: "back", parts: BACK, equipment: "cable" },
  { id: "p_onearm_db_row", name: "원암 덤벨 로우", group: "back", parts: BACK, equipment: "dumbbell" },
  { id: "p_barbell_row", name: "바벨 로우", group: "back", parts: BACK, equipment: "barbell" },
  { id: "p_onearm_highrow_machine", name: "원암 하이로우 머신", group: "back", parts: BACK, equipment: "machine" },
  { id: "p_incline_db_row", name: "인클라인 덤벨 로우", group: "back", parts: BACK, equipment: "dumbbell" },

  // 가슴
  { id: "p_db_fly", name: "덤벨 플라이(인클라인·플랫)", group: "chest", parts: CHEST, equipment: "dumbbell" },
  { id: "p_chest_press", name: "체스트 프레스", group: "chest", parts: CHEST, equipment: "machine" },
  { id: "p_bench_press", name: "벤치프레스", group: "chest", parts: CHEST, equipment: "barbell" },
  { id: "p_bench_press_machine", name: "벤치프레스 머신(인클라인·플랫)", group: "chest", parts: CHEST, equipment: "machine" },
  { id: "p_incline_smith_bench", name: "인클라인 스미스 벤치프레스", group: "chest", parts: CHEST, equipment: "smith" },
  { id: "p_pullover", name: "풀오버", group: "chest", parts: CHEST, equipment: "other" },

  // 팔 — 삼두
  { id: "p_overhead_triceps_ext", name: "오버헤드 트라이셉스 익스텐션", group: "triceps", parts: ARM, equipment: "other" },
  { id: "p_db_kickback", name: "덤벨 킥백", group: "triceps", parts: ARM, equipment: "dumbbell" },
  { id: "p_cable_pushdown", name: "케이블 푸시다운(스트레이트 바 또는 로프)", group: "triceps", parts: ARM, equipment: "cable" },
  // 팔 — 이두
  { id: "p_biceps_curl_machine", name: "바이셉스 컬 머신", group: "biceps", parts: ARM, equipment: "machine" },
  { id: "p_db_curl", name: "덤벨 컬", group: "biceps", parts: ARM, equipment: "dumbbell" },
  { id: "p_hammer_curl", name: "해머 컬", group: "biceps", parts: ARM, equipment: "dumbbell" },

  // 하체·엉덩이
  { id: "p_stiff_leg_deadlift", name: "스티프 레그 데드리프트", group: "lower", parts: ["legs", "glute"], equipment: "other" },
  { id: "p_hack_squat", name: "핵스쿼트", group: "lower", parts: ["legs"], equipment: "machine" },
  { id: "p_leg_curl", name: "레그컬", group: "lower", parts: ["legs"], equipment: "machine" },
  { id: "p_leg_press", name: "레그프레스", group: "lower", parts: ["legs"], equipment: "machine" },
  { id: "p_hip_abduction", name: "앉아서 다리 벌리기(힙 어브덕션)", group: "lower", parts: ["glute"], equipment: "machine" },
  { id: "p_smith_hip_thrust", name: "스미스 머신 힙쓰러스트", group: "lower", parts: ["glute"], equipment: "smith" },
  { id: "p_hinge_leg_back", name: "힙힌지 자세에서 한 다리씩 뒤로 뻗기", group: "lower", parts: ["glute"], equipment: "other" },

  // 어깨 — 전면
  { id: "p_plate_front_raise", name: "원판 프론트 레이즈", group: "shoulder_front", parts: ARM, equipment: "plate" },
  { id: "p_onearm_db_front_raise", name: "원암 덤벨 프론트 레이즈", group: "shoulder_front", parts: ARM, equipment: "dumbbell" },
  { id: "p_rope_cable_front_raise", name: "로프 케이블 프론트 레이즈", group: "shoulder_front", parts: ARM, equipment: "cable" },
  { id: "p_barbell_press_front", name: "바벨 프레스(앞)", group: "shoulder_front", parts: ARM, equipment: "barbell" },
  { id: "p_barbell_press_back", name: "바벨 프레스(뒤 변형)", group: "shoulder_front", parts: ARM, equipment: "barbell", behind: true },
  // 어깨 — 측면
  { id: "p_db_lateral_raise", name: "덤벨 사이드 레터럴 레이즈", group: "shoulder_side", parts: ARM, equipment: "dumbbell" },
  { id: "p_pole_onearm_lateral", name: "기둥 등을 잡고 몸을 기울이는 원암 사이드 레터럴 레이즈", group: "shoulder_side", parts: ARM, equipment: "dumbbell" },
  // 어깨 — 후면
  { id: "p_reverse_pecdeck", name: "리버스 펙덱 플라이", group: "shoulder_rear", parts: ARM, equipment: "machine" },
  { id: "p_face_pull", name: "페이스풀", group: "shoulder_rear", parts: ARM, equipment: "cable" },
  { id: "p_behind_barbell_press", name: "비하인드 바벨 프레스", group: "shoulder_rear", parts: ARM, equipment: "barbell", behind: true },
  // 어깨 — 전면·측면 조합
  { id: "p_seated_db_shoulder_press", name: "시티드 덤벨 숄더 프레스", group: "shoulder_front_side", parts: ARM, equipment: "dumbbell" },
  { id: "p_barbell_upright_row", name: "바벨 업라이트 로우", group: "shoulder_front_side", parts: ARM, equipment: "barbell" },
];

export const PERSONAL_BY_ID: Record<string, PersonalExercise> = Object.fromEntries(
  PERSONAL_EXERCISES.map((e) => [e.id, e]),
);

export const GROUP_LABEL: Record<PersonalGroup, string> = {
  back: "등",
  chest: "가슴",
  triceps: "삼두",
  biceps: "이두",
  lower: "하체·엉덩이",
  shoulder_front: "어깨 전면",
  shoulder_side: "어깨 측면",
  shoulder_rear: "어깨 후면",
  shoulder_front_side: "어깨 전면·측면",
};

export const EQUIP_LABEL: Record<Equip, string> = {
  dumbbell: "덤벨",
  barbell: "바벨",
  machine: "머신",
  cable: "케이블",
  smith: "스미스",
  plate: "원판",
  other: "기타",
};

/** 가슴 → 전면·측면 어깨, 등 → 후면 어깨를 보조로 함께 넣을 수 있다 */
export const ADDON_GROUPS: Partial<Record<BodyPart, PersonalGroup[]>> = {
  chest: ["shoulder_front", "shoulder_side", "shoulder_front_side"],
  back: ["shoulder_rear"],
};

export const PERSONAL_DEFAULT_SETS = 5;
export const PERSONAL_REPS = { min: 15, max: 20 } as const;
export const PERSONAL_LIGHT_REPS = { min: 30, max: 30 } as const;

export const DEFAULT_PERSONAL_SETTING: PersonalSetting = {
  sets: PERSONAL_DEFAULT_SETS,
  lightWeight: false,
  weightKg: null,
  perHand: null,
};

/** 자동 추천 제외 사유 (없으면 null) */
export function autoExcludeReason(ex: PersonalExercise): string | null {
  return ex.behind ? "추천 제외" : null;
}

/** 덤벨은 한 손/양손 기준까지 확정돼야 중량을 쓴다 */
export function personalWeightConfirmed(ex: PersonalExercise, s: PersonalSetting | undefined): boolean {
  if (!s || s.weightKg === null || !(s.weightKg > 0)) return false;
  return ex.equipment !== "dumbbell" || s.perHand !== null;
}

/** 처음 쓰는 사용자의 내 운동 기준 */
export function seedPersonalStore(): PersonalStore {
  const exercises: Record<string, PersonalSetting> = {};
  for (const e of PERSONAL_EXERCISES) exercises[e.id] = { ...DEFAULT_PERSONAL_SETTING };
  // 레그프레스만 평소 약 70kg. 다른 하체 종목에는 복사하지 않는다.
  exercises.p_leg_press = { ...DEFAULT_PERSONAL_SETTING, weightKg: 70 };
  return { exercises, upperRefKg: { min: 10, max: 20 } };
}
