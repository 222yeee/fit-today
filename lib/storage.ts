// 브라우저 localStorage 저장. 루틴·체크는 현지 날짜별, 평소 기준은 날짜와 무관하게 재사용.
import { DEFAULT_PERSONAL_SETTING, PERSONAL_EXERCISES, seedPersonalStore } from "./personal.ts";
import type { Baselines, Choice, Inputs, PersonalStore, Routine, StrengthItem } from "./types.ts";

/** 직접 입력한 기준 + 유산소 기구 범위 */
const BASELINES_KEY = "fitToday.baselines.v1";
/** 내 운동 기준 (직접 입력한 기준과 따로 저장) */
const PERSONAL_KEY = "fitToday.personal.v1";
const LAST_INPUTS_KEY = "fitToday.lastInputs.v1";
const DAY_PREFIX = "fitToday.day.v1.";

export interface DayRecord {
  inputs: Inputs;
  choice: Choice | null;
  routine: Routine | null;
  checks: Record<string, boolean>;
  finished: { status: "complete" | "partial"; at: string } | null;
}

/** 브라우저 현지 날짜 YYYY-MM-DD */
export function localDateKey(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export const DEFAULT_INPUTS: Inputs = {
  sleep: "normal",
  fatigue: "normal",
  mood: "normal",
  desired: "normal",
  mode: "strength_cardio",
  bodyPart: "back",
  strengthMinutes: 30,
  cardioSetup: "combo",
  strengthBasis: "personal",
  shoulderAddon: false,
};

export const EMPTY_BASELINES: Baselines = { exercises: {}, treadmill: null, stairs: null };

function read<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 저장 불가 환경(시크릿 모드 등)에서는 화면 상태만 유지 */
  }
}

export function loadBaselines(): Baselines {
  const b = read<Baselines>(BASELINES_KEY);
  return b ? { ...EMPTY_BASELINES, ...b, exercises: b.exercises ?? {} } : EMPTY_BASELINES;
}
export const saveBaselines = (b: Baselines) => write(BASELINES_KEY, b);

export function loadPersonal(): PersonalStore {
  const seed = seedPersonalStore();
  const stored = read<PersonalStore>(PERSONAL_KEY);
  if (!stored) return seed;
  const exercises = { ...seed.exercises };
  for (const e of PERSONAL_EXERCISES) {
    const v = stored.exercises?.[e.id];
    // 예전 버전 필드(nameConfirmed 등)는 버리고 현재 필드만 사용
    if (v) {
      exercises[e.id] = {
        sets: v.sets ?? DEFAULT_PERSONAL_SETTING.sets,
        lightWeight: v.lightWeight ?? false,
        weightKg: v.weightKg ?? null,
        perHand: v.perHand ?? null,
      };
    }
  }
  return { exercises, upperRefKg: stored.upperRefKg ?? seed.upperRefKg };
}
export const savePersonal = (p: PersonalStore) => write(PERSONAL_KEY, p);

/** 이전 버전에 저장된 루틴(reps 단일 값, basis 없음)을 현재 형식으로 */
function migrateRoutine(r: Routine | null): Routine | null {
  if (!r?.strength) return r;
  const items = r.strength.items.map((it) => {
    const old = it as StrengthItem & { reps?: number };
    return {
      ...it,
      role: it.role ?? "main",
      equipment: it.equipment ?? null,
      perHand: it.perHand ?? null,
      repsMin: it.repsMin ?? old.reps ?? 0,
      repsMax: it.repsMax ?? old.reps ?? 0,
    };
  });
  return { ...r, strength: { ...r.strength, basis: r.strength.basis ?? "custom", items } };
}

export function loadDay(date: string): DayRecord {
  const rec = read<DayRecord>(DAY_PREFIX + date);
  if (rec) return { ...rec, inputs: { ...DEFAULT_INPUTS, ...rec.inputs }, routine: migrateRoutine(rec.routine) };
  const last = read<Inputs>(LAST_INPUTS_KEY);
  // 새 날짜에는 몸 상태를 기본값으로, 운동 구성은 지난번 선택을 재사용
  const inputs: Inputs = last
    ? {
        ...DEFAULT_INPUTS,
        mode: last.mode,
        bodyPart: last.bodyPart,
        strengthMinutes: last.strengthMinutes,
        cardioSetup: last.cardioSetup,
        strengthBasis: last.strengthBasis ?? DEFAULT_INPUTS.strengthBasis,
        shoulderAddon: last.shoulderAddon ?? false,
      }
    : DEFAULT_INPUTS;
  return { inputs, choice: null, routine: null, checks: {}, finished: null };
}
export function saveDay(date: string, rec: DayRecord) {
  write(DAY_PREFIX + date, rec);
  write(LAST_INPUTS_KEY, rec.inputs);
}

export function checkKeys(routine: Routine | null): string[] {
  if (!routine) return [];
  return [
    ...(routine.strength?.items.map((_, i) => `s-${i}`) ?? []),
    ...routine.cardio.blocks.map((_, i) => `c-${i}`),
  ];
}
