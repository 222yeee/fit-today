import type { BodyPart, CardioSetup, Fatigue, Intensity, Mood, Sleep, SegmentKind } from "./types.ts";

export interface CatalogExercise {
  id: string;
  name: string;
  part: BodyPart;
}

export const EXERCISES: CatalogExercise[] = [
  { id: "lat_pulldown", name: "랫풀다운", part: "back" },
  { id: "seated_row", name: "시티드 케이블 로우", part: "back" },
  { id: "db_row", name: "원암 덤벨 로우", part: "back" },
  { id: "pull_up", name: "풀업", part: "back" },
  { id: "back_extension", name: "백 익스텐션", part: "back" },

  { id: "shoulder_press", name: "덤벨 숄더 프레스", part: "shoulder_arm" },
  { id: "lateral_raise", name: "사이드 레터럴 레이즈", part: "shoulder_arm" },
  { id: "db_curl", name: "덤벨 컬", part: "shoulder_arm" },
  { id: "triceps_pushdown", name: "케이블 푸시다운", part: "shoulder_arm" },
  { id: "dips", name: "딥스", part: "shoulder_arm" },

  { id: "bench_press", name: "벤치 프레스", part: "chest" },
  { id: "incline_db_press", name: "인클라인 덤벨 프레스", part: "chest" },
  { id: "chest_press_machine", name: "체스트 프레스 머신", part: "chest" },
  { id: "cable_fly", name: "케이블 플라이", part: "chest" },
  { id: "push_up", name: "푸시업", part: "chest" },

  { id: "hip_thrust", name: "힙 쓰러스트", part: "glute" },
  { id: "romanian_deadlift", name: "루마니안 데드리프트", part: "glute" },
  { id: "cable_kickback", name: "케이블 킥백", part: "glute" },
  { id: "hip_abduction", name: "힙 어브덕션 머신", part: "glute" },
  { id: "glute_bridge", name: "글루트 브릿지", part: "glute" },

  { id: "squat", name: "스쿼트", part: "legs" },
  { id: "leg_press", name: "레그 프레스", part: "legs" },
  { id: "lunge", name: "런지", part: "legs" },
  { id: "leg_extension", name: "레그 익스텐션", part: "legs" },
  { id: "leg_curl", name: "레그 컬", part: "legs" },
];

export const EXERCISE_BY_ID: Record<string, CatalogExercise> = Object.fromEntries(
  EXERCISES.map((e) => [e.id, e]),
);

export const BODY_PART_LABEL: Record<BodyPart, string> = {
  back: "등",
  shoulder_arm: "어깨·팔",
  chest: "가슴",
  glute: "엉덩이",
  legs: "하체",
};

export const SLEEP_LABEL: Record<Sleep, string> = { short: "부족", normal: "보통", enough: "충분" };
export const FATIGUE_LABEL: Record<Fatigue, string> = { low: "낮음", normal: "보통", high: "높음" };
export const MOOD_LABEL: Record<Mood, string> = { bad: "안 좋음", normal: "보통", good: "좋음" };
export const INTENSITY_LABEL: Record<Intensity, string> = {
  light: "가볍게",
  normal: "평소처럼",
  hard: "강하게",
};
export const SETUP_LABEL: Record<CardioSetup, string> = {
  treadmill: "러닝머신 단독",
  stairs: "천국의 계단 단독",
  combo: "러닝머신 + 천국의 계단",
};
export const EQUIPMENT_LABEL = { treadmill: "러닝머신", stairs: "천국의 계단" } as const;
export const SEGMENT_LABEL: Record<SegmentKind, string> = {
  warmup: "워밍업",
  steady: "유지",
  fast: "빠르게",
  recovery: "회복",
  cooldown: "정리운동",
};

/** 세트 시간 추정: 1회 반복 4초 + 세트마다 휴식 + 종목 전환 30초 */
export const SEC_PER_REP = 4;
export const SETUP_SEC_PER_EXERCISE = 30;
export const CARDIO_TOTAL_MIN = 60;

export function estimateExerciseSec(sets: number, reps: number, restSec: number): number {
  return sets * (reps * SEC_PER_REP + restSec) + SETUP_SEC_PER_EXERCISE;
}
