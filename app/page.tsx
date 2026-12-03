"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BODY_PART_LABEL,
  EQUIPMENT_LABEL,
  EXERCISES,
  FATIGUE_LABEL,
  INTENSITY_LABEL,
  MOOD_LABEL,
  SEGMENT_LABEL,
  SETUP_LABEL,
  SLEEP_LABEL,
} from "@/lib/catalog.ts";
import {
  ADDON_GROUPS,
  DEFAULT_PERSONAL_SETTING,
  PERSONAL_EXERCISES,
  autoExcludeReason,
  personalWeightConfirmed,
} from "@/lib/personal.ts";
import { missingRequirements, resolvePlan } from "@/lib/rules.ts";
import { buildStrengthContext, repsLabel } from "@/lib/strength.ts";
import {
  checkKeys,
  type DayRecord,
  EMPTY_BASELINES,
  loadBaselines,
  loadDay,
  loadPersonal,
  localDateKey,
  saveBaselines,
  saveDay,
  savePersonal,
} from "@/lib/storage.ts";
import type {
  Baselines,
  CardioRanges,
  CardioSegment,
  Choice,
  ExerciseBaseline,
  Inputs,
  PersonalSetting,
  PersonalStore,
  Range,
  Routine,
  RoutineResponse,
  StrengthItem,
  StrengthPayload,
} from "@/lib/types.ts";

const BASIS_LABEL = { personal: "내 운동 기준", custom: "직접 입력한 기준" } as const;

/** 생성 요청에는 현재 선택한 근력 기준 하나만 담는다 */
function strengthPayload(inputs: Inputs, baselines: Baselines, personal: PersonalStore | null): StrengthPayload | null {
  if (inputs.mode !== "strength_cardio") return null;
  if (inputs.strengthBasis === "personal") {
    return personal ? { basis: "personal", exercises: personal.exercises } : null;
  }
  const exercises = Object.fromEntries(Object.entries(baselines.exercises).filter(([, e]) => e.sets > 0 && e.reps > 0));
  return { basis: "custom", exercises };
}

function cardioRanges(b: Baselines): CardioRanges {
  const range = (r: Range | null) => (r && r.min > 0 && r.max >= r.min ? r : null);
  return { treadmill: range(b.treadmill), stairs: range(b.stairs) };
}

export default function Page() {
  const [date, setDate] = useState<string | null>(null);
  const [day, setDay] = useState<DayRecord | null>(null);
  const [baselines, setBaselines] = useState<Baselines>(EMPTY_BASELINES);
  const [personal, setPersonal] = useState<PersonalStore | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; missing?: string[] } | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  /** 다시 만들기 진행 중: 아래 루틴을 비워서 보여 준다 (실패하면 이전 루틴이 다시 보임) */
  const [regenerating, setRegenerating] = useState(false);
  const routineRef = useRef<HTMLDivElement>(null);
  const dateRef = useRef<string | null>(null);

  // 복원 (현지 날짜 기준). 탭이 다시 보일 때 날짜가 바뀌었으면 새 날짜로 전환.
  useEffect(() => {
    const sync = () => {
      const today = localDateKey();
      if (dateRef.current === today) return;
      dateRef.current = today;
      setDate(today);
      setDay(loadDay(today));
      setError(null);
    };
    setBaselines(loadBaselines());
    setPersonal(loadPersonal());
    sync();
    const onVis = () => document.visibilityState === "visible" && sync();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const updateDay = useCallback(
    (fn: (d: DayRecord) => DayRecord) => {
      setDay((prev) => {
        if (!prev || !date) return prev;
        const next = fn(prev);
        saveDay(date, next);
        return next;
      });
    },
    [date],
  );

  const updateBaselines = useCallback((fn: (b: Baselines) => Baselines) => {
    setBaselines((prev) => {
      const next = fn(prev);
      saveBaselines(next);
      return next;
    });
  }, []);

  const updatePersonal = useCallback((fn: (p: PersonalStore) => PersonalStore) => {
    setPersonal((prev) => {
      if (!prev) return prev;
      const next = fn(prev);
      savePersonal(next);
      return next;
    });
  }, []);

  const plan = useMemo(() => (day ? resolvePlan(day.inputs, day.choice) : null), [day]);
  const payload = useMemo(
    () => (day ? strengthPayload(day.inputs, baselines, personal) : null),
    [day, baselines, personal],
  );
  const cardio = useMemo(() => cardioRanges(baselines), [baselines]);
  const missing = useMemo(
    () => (plan ? missingRequirements(plan, cardio, buildStrengthContext(plan, payload)) : []),
    [plan, cardio, payload],
  );

  if (!day || !plan || !date || !personal) {
    return <main className="wrap"><p className="muted">불러오는 중…</p></main>;
  }

  const setInput = <K extends keyof Inputs>(k: K, v: Inputs[K]) =>
    updateDay((d) => ({ ...d, inputs: { ...d.inputs, [k]: v } }));

  const keys = checkKeys(day.routine);
  const checkedCount = keys.filter((k) => day.checks[k]).length;
  const hasChecks = checkedCount > 0;

  async function generate() {
    if (!day || !plan) return;
    setConfirmReplace(false);
    setBusy(true);
    setError(null);
    // 기존 루틴이 있으면 아래 결과·체크를 바로 비우고 새로 만든다
    setRegenerating(!!day.routine);
    let replaced = false;
    try {
      const res = await fetch("/api/routine", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inputs: day.inputs,
          choice: day.choice,
          cardio,
          strength: plan.includeStrength ? payload : null,
        }),
      });
      const data = (await res.json().catch(() => null)) as RoutineResponse | null;
      if (!data) throw new Error("서버 응답을 읽지 못했어요");
      if (!data.ok) {
        // 실패: 이전 루틴·체크·입력은 그대로 둔다
        setError({ message: data.error, missing: data.missing });
        return;
      }
      updateDay((d) => ({ ...d, routine: data.routine, checks: {}, finished: null }));
      replaced = true;
    } catch (e) {
      setError({ message: e instanceof Error ? e.message : "네트워크 오류가 났어요" });
    } finally {
      setBusy(false);
      setRegenerating(false);
      if (replaced) requestAnimationFrame(() => routineRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  }

  function onGenerateClick() {
    // 루틴이 이미 있으면 항상 확인을 받는다
    if (day?.routine) setConfirmReplace(true);
    else void generate();
  }

  function toggleCheck(key: string) {
    updateDay((d) => ({ ...d, checks: { ...d.checks, [key]: !d.checks[key] }, finished: null }));
  }

  function finish() {
    if (!hasChecks) return;
    updateDay((d) => ({
      ...d,
      finished: { status: checkedCount === keys.length ? "complete" : "partial", at: new Date().toISOString() },
    }));
  }

  /** 루틴의 '기준 중량 확인 필요' 항목에 값을 넣으면, 그 루틴을 만든 기준에만 저장 */
  function fillWeight(item: StrengthItem, idx: number, w: WeightInput) {
    const basis = day?.routine?.strength?.basis;
    const bodyweight = w === "bodyweight";
    const kg = bodyweight ? null : w.kg;
    const perHand = bodyweight ? null : w.perHand;
    if (basis === "personal") {
      updatePersonal((p) => ({
        ...p,
        exercises: {
          ...p.exercises,
          [item.exerciseId]: { ...(p.exercises[item.exerciseId] ?? DEFAULT_PERSONAL_SETTING), weightKg: kg, perHand },
        },
      }));
    } else {
      updateBaselines((b) => ({
        ...b,
        exercises: { ...b.exercises, [item.exerciseId]: { ...b.exercises[item.exerciseId], weightKg: kg, bodyweight } },
      }));
    }
    updateDay((d) => {
      if (!d.routine?.strength) return d;
      const items = d.routine.strength.items.map((it, i) =>
        i === idx
          ? { ...it, weightKg: kg, perHand, weightMode: bodyweight ? ("bodyweight" as const) : ("kg" as const) }
          : it,
      );
      return { ...d, routine: { ...d.routine, strength: { ...d.routine.strength, items } } };
    });
  }

  const showStrength = day.inputs.mode === "strength_cardio";
  const addonGroups = ADDON_GROUPS[day.inputs.bodyPart];
  const canGenerate = missing.length === 0 && !busy;

  return (
    <main className="wrap">
      <header className="top">
        <h1>오늘 운동, 이만큼</h1>
        <span className="muted">{date}</span>
      </header>

      <section className="card">
        <h2>오늘 몸 상태</h2>
        <Seg label="수면" value={day.inputs.sleep} options={SLEEP_LABEL} onChange={(v) => setInput("sleep", v)} />
        <Seg label="피로도" value={day.inputs.fatigue} options={FATIGUE_LABEL} onChange={(v) => setInput("fatigue", v)} />
        <Seg label="기분" value={day.inputs.mood} options={MOOD_LABEL} onChange={(v) => setInput("mood", v)} />
        <Seg label="희망 강도" value={day.inputs.desired} options={INTENSITY_LABEL} onChange={(v) => setInput("desired", v)} />
      </section>

      <section className="card">
        <h2>운동 구성</h2>
        <Seg
          label="운동"
          value={day.inputs.mode}
          options={{ strength_cardio: "근력 + 유산소", cardio: "유산소만" }}
          onChange={(v) => setInput("mode", v)}
        />
        {showStrength && (
          <>
            <Seg label="근력 기준" value={day.inputs.strengthBasis} options={BASIS_LABEL} onChange={(v) => setInput("strengthBasis", v)} />
            <Seg label="근력 부위" value={day.inputs.bodyPart} options={BODY_PART_LABEL} onChange={(v) => setInput("bodyPart", v)} wrap />
            {day.inputs.strengthBasis === "personal" && addonGroups && (
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={day.inputs.shoulderAddon}
                  onChange={(e) => setInput("shoulderAddon", e.target.checked)}
                />
                <span>{day.inputs.bodyPart === "chest" ? "전면·측면 어깨" : "후면 어깨"} 함께</span>
              </label>
            )}
            <Seg
              label="근력 시간"
              value={String(day.inputs.strengthMinutes) as "20" | "30" | "45"}
              options={{ "20": "20분", "30": "30분", "45": "45분" }}
              onChange={(v) => setInput("strengthMinutes", Number(v) as 20 | 30 | 45)}
            />
          </>
        )}
        <Seg label="유산소 기구 (60분)" value={day.inputs.cardioSetup} options={SETUP_LABEL} onChange={(v) => setInput("cardioSetup", v)} wrap />
      </section>

      <AdjustmentCard plan={plan} onChoose={(c) => updateDay((d) => ({ ...d, choice: c }))} />

      {/* 루틴이 생기면 기준 편집기는 접어 둔다 (입력이 부족하면 펼침) */}
      <CardioRangeEditor
        open={!day.routine || missing.some((m) => m.includes("범위"))}
        inputs={day.inputs}
        baselines={baselines}
        onChange={updateBaselines}
      />

      {plan.includeStrength &&
        (day.inputs.strengthBasis === "personal" ? (
          <PersonalEditor open={!day.routine} inputs={day.inputs} personal={personal} onChange={updatePersonal} />
        ) : (
          <CustomEditor open={!day.routine || missing.length > 0} inputs={day.inputs} baselines={baselines} onChange={updateBaselines} />
        ))}

      <section className="actions">
        {missing.length > 0 && (
          <ul className="missing" aria-live="polite">
            {missing.map((m) => <li key={m}>{m}</li>)}
          </ul>
        )}
        <button className="primary" disabled={!canGenerate} onClick={onGenerateClick}>
          {busy ? "루틴 만드는 중…" : day.routine ? "루틴 다시 만들기" : "오늘 루틴 만들기"}
        </button>
        {error && (
          <div className="error" role="alert">
            <strong>{error.message}</strong>
            {error.missing?.map((m) => <div key={m}>· {m}</div>)}
          </div>
        )}
      </section>

      {confirmReplace && (
        <div className="modal-bg" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
          <div className="modal">
            <h3 id="confirm-title">루틴을 다시 만들까요?</h3>
            {hasChecks && <p>체크한 {checkedCount}개도 초기화돼요.</p>}
            <div className="row">
              <button onClick={() => setConfirmReplace(false)}>취소</button>
              <button className="primary" onClick={() => void generate()}>새 루틴 만들기</button>
            </div>
          </div>
        </div>
      )}

      <div ref={routineRef} />
      {regenerating && (
        <section className="card regenerating" aria-live="polite">
          <p>새 루틴을 만드는 중…</p>
        </section>
      )}
      {day.routine && !regenerating && (
        <RoutineView
          routine={day.routine}
          checks={day.checks}
          onToggle={toggleCheck}
          onFillWeight={fillWeight}
          checkedCount={checkedCount}
          total={keys.length}
          finished={day.finished}
          onFinish={finish}
        />
      )}
    </main>
  );
}

function Seg<T extends string>({
  label,
  value,
  options,
  onChange,
  wrap,
}: {
  label: string;
  value: T;
  options: Record<T, string>;
  onChange: (v: T) => void;
  wrap?: boolean;
}) {
  return (
    <fieldset className="field">
      <legend>{label}</legend>
      <div className={wrap ? "seg wrap" : "seg"}>
        {(Object.keys(options) as T[]).map((k) => (
          <button key={k} type="button" aria-pressed={k === value} className={k === value ? "on" : ""} onClick={() => onChange(k)}>
            {options[k]}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function AdjustmentCard({ plan, onChoose }: { plan: ReturnType<typeof resolvePlan>; onChoose: (c: Choice) => void }) {
  const show = plan.reasons.length > 0 || plan.needsChoice;
  if (!show) {
    return (
      <section className="card ok">
        <p>
          적용 강도: <strong>{INTENSITY_LABEL[plan.effective]}</strong>
        </p>
      </section>
    );
  }
  return (
    <section className={plan.body === "good" ? "card ok" : "card warn"}>
      <p>
        적용 강도: <strong>{INTENSITY_LABEL[plan.effective]}</strong>
        {plan.lowered && <span className="muted"> (희망: {INTENSITY_LABEL[plan.inputs.desired]})</span>}
      </p>
      {plan.reasons.length > 0 && (
        <>
          <h3>강도를 조정한 이유</h3>
          <ul>{plan.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
        </>
      )}
      {plan.needsChoice && (
        <fieldset className="choice">
          <legend>몸 상태가 좋지 않아요. 어떻게 할까요?</legend>
          <label className={plan.choice === "cardio_only" ? "opt on" : "opt"}>
            <input type="radio" name="choice" checked={plan.choice === "cardio_only"} onChange={() => onChoose("cardio_only")} />
            <span><strong>저강도 유산소 60분만</strong></span>
          </label>
          <label className={plan.choice === "keep_strength" ? "opt on" : "opt"}>
            <input type="radio" name="choice" checked={plan.choice === "keep_strength"} onChange={() => onChoose("keep_strength")} />
            <span><strong>근력 유지 (운동량 줄임)</strong></span>
          </label>
        </fieldset>
      )}
    </section>
  );
}

function numOrNull(s: string): number | null {
  if (s.trim() === "") return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function CardioRangeEditor({
  open,
  inputs,
  baselines,
  onChange,
}: {
  open: boolean;
  inputs: Inputs;
  baselines: Baselines;
  onChange: (fn: (b: Baselines) => Baselines) => void;
}) {
  const needTm = inputs.cardioSetup !== "stairs";
  const needSt = inputs.cardioSetup !== "treadmill";
  const setRange = (k: "treadmill" | "stairs", patch: Partial<Range>) =>
    onChange((b) => ({ ...b, [k]: { min: 0, max: 0, ...(b[k] ?? {}), ...patch } }));
  return (
    <details className="card" open={open}>
      <summary><h2>유산소 기구 기준</h2></summary>
      {needTm && (
        <RangeInput label="러닝머신 속도 km/h" step={0.1} value={baselines.treadmill} onChange={(p) => setRange("treadmill", p)} />
      )}
      {needSt && (
        <RangeInput label="천국의 계단 레벨" step={1} value={baselines.stairs} onChange={(p) => setRange("stairs", p)} />
      )}
    </details>
  );
}

function CustomEditor({
  open,
  inputs,
  baselines,
  onChange,
}: {
  open: boolean;
  inputs: Inputs;
  baselines: Baselines;
  onChange: (fn: (b: Baselines) => Baselines) => void;
}) {
  const exercises = EXERCISES.filter((e) => e.part === inputs.bodyPart);
  const setEx = (id: string, patch: Partial<ExerciseBaseline>) =>
    onChange((b) => {
      const cur: ExerciseBaseline = b.exercises[id] ?? { sets: 0, reps: 0, weightKg: null, bodyweight: false };
      return { ...b, exercises: { ...b.exercises, [id]: { ...cur, ...patch } } };
    });

  return (
    <details className="card" open={open} data-basis="custom">
      <summary>
        <h2>직접 입력한 기준 · {BODY_PART_LABEL[inputs.bodyPart]}</h2>
      </summary>
      <div className="exlist">
        {exercises.map((e) => {
          const b = baselines.exercises[e.id];
          return (
            <div className="exrow" key={e.id}>
              <span className="exname">{e.name}</span>
              <label>세트<input inputMode="numeric" type="number" min={1} max={20} value={b?.sets || ""} onChange={(ev) => setEx(e.id, { sets: Math.round(numOrNull(ev.target.value) ?? 0) })} /></label>
              <label>반복<input inputMode="numeric" type="number" min={1} max={100} value={b?.reps || ""} onChange={(ev) => setEx(e.id, { reps: Math.round(numOrNull(ev.target.value) ?? 0) })} /></label>
              <label>kg<input inputMode="decimal" type="number" min={0} step={0.5} disabled={b?.bodyweight} placeholder={b?.bodyweight ? "맨몸" : "모름"} value={b?.weightKg ?? ""} onChange={(ev) => setEx(e.id, { weightKg: numOrNull(ev.target.value) })} /></label>
              <label className="bw"><input type="checkbox" checked={!!b?.bodyweight} onChange={(ev) => setEx(e.id, { bodyweight: ev.target.checked, weightKg: null })} />맨몸</label>
            </div>
          );
        })}
      </div>
    </details>
  );
}

function PersonalEditor({
  open,
  inputs,
  personal,
  onChange,
}: {
  open: boolean;
  inputs: Inputs;
  personal: PersonalStore;
  onChange: (fn: (p: PersonalStore) => PersonalStore) => void;
}) {
  const part = inputs.bodyPart;
  const addonGroups = inputs.shoulderAddon ? ADDON_GROUPS[part] : undefined;
  const mains = PERSONAL_EXERCISES.filter((e) => e.parts.includes(part));
  const addons = addonGroups ? PERSONAL_EXERCISES.filter((e) => !e.parts.includes(part) && addonGroups.includes(e.group)) : [];

  const setEx = (id: string, patch: Partial<PersonalSetting>) =>
    onChange((p) => ({
      ...p,
      exercises: { ...p.exercises, [id]: { ...(p.exercises[id] ?? DEFAULT_PERSONAL_SETTING), ...patch } },
    }));

  const row = (e: (typeof PERSONAL_EXERCISES)[number], addon: boolean) => {
    const s = personal.exercises[e.id] ?? DEFAULT_PERSONAL_SETTING;
    const excluded = autoExcludeReason(e);
    const confirmed = personalWeightConfirmed(e, s);
    return (
      <div className={excluded ? "pxrow excluded" : "pxrow"} key={e.id} data-ex={e.id}>
        <div className="pxhead">
          <span className="exname">{e.name}</span>
          <span className="tags">
            {addon && <span className="tag addon">어깨 보조</span>}
            {excluded && <span className="tag">{excluded}</span>}
          </span>
        </div>
        <div className="pxfields">
          <label>세트<input inputMode="numeric" type="number" min={1} max={10} value={s.sets || ""} onChange={(ev) => setEx(e.id, { sets: Math.max(1, Math.round(numOrNull(ev.target.value) ?? 1)) })} /></label>
          <label>kg<input inputMode="decimal" type="number" min={0} step={0.5} value={s.weightKg ?? ""} onChange={(ev) => setEx(e.id, { weightKg: numOrNull(ev.target.value) })} /></label>
          <label className="bw"><input type="checkbox" checked={s.lightWeight} onChange={(ev) => setEx(e.id, { lightWeight: ev.target.checked })} />가벼운 중량</label>
        </div>
        {e.equipment === "dumbbell" && (
          <div className="perhand" role="group" aria-label={`${e.name} 덤벨 중량 기준`}>
            <button type="button" className={s.perHand === true ? "on" : ""} aria-pressed={s.perHand === true} onClick={() => setEx(e.id, { perHand: true })}>한 손</button>
            <button type="button" className={s.perHand === false ? "on" : ""} aria-pressed={s.perHand === false} onClick={() => setEx(e.id, { perHand: false })}>양손 합계</button>
          </div>
        )}
        {!confirmed && !excluded && <p className="wstate need">기준 중량 확인 필요</p>}
      </div>
    );
  };

  return (
    <details className="card" open={open} data-basis="personal">
      <summary>
        <h2>내 운동 기준 · {BODY_PART_LABEL[part]}</h2>
      </summary>
      <div className="exlist">{mains.map((e) => row(e, false))}</div>
      {addons.length > 0 && (
        <>
          <h3>어깨 보조</h3>
          <div className="exlist">{addons.map((e) => row(e, true))}</div>
        </>
      )}
    </details>
  );
}

function RangeInput({ label, step, value, onChange }: { label: string; step: number; value: Range | null; onChange: (p: Partial<Range>) => void }) {
  return (
    <div className="range">
      <span>{label}</span>
      <input aria-label={`${label} 최소`} type="number" inputMode="decimal" step={step} min={0} placeholder="최소" value={value?.min || ""} onChange={(e) => onChange({ min: numOrNull(e.target.value) ?? 0 })} />
      <span>~</span>
      <input aria-label={`${label} 최대`} type="number" inputMode="decimal" step={step} min={0} placeholder="최대" value={value?.max || ""} onChange={(e) => onChange({ max: numOrNull(e.target.value) ?? 0 })} />
    </div>
  );
}

function fmtMin(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return s ? `${m}분 ${s}초` : `${m}분`;
}
function segIntensity(s: CardioSegment) {
  return s.equipment === "treadmill" ? `${s.speedKmh} km/h` : `레벨 ${s.level}`;
}
function weightText(it: StrengthItem) {
  if (it.weightMode === "bodyweight") return "맨몸";
  if (it.weightMode === "kg") return `${it.weightKg}kg${it.perHand === true ? " (한 손)" : it.perHand === false ? " (양손 합계)" : ""}`;
  return null;
}
type WeightInput = { kg: number; perHand: boolean | null } | "bodyweight";

function RoutineView({
  routine,
  checks,
  onToggle,
  onFillWeight,
  checkedCount,
  total,
  finished,
  onFinish,
}: {
  routine: Routine;
  checks: Record<string, boolean>;
  onToggle: (k: string) => void;
  onFillWeight: (item: StrengthItem, idx: number, w: WeightInput) => void;
  checkedCount: number;
  total: number;
  finished: DayRecord["finished"];
  onFinish: () => void;
}) {
  const pct = total ? Math.round((checkedCount / total) * 100) : 0;
  const personal = routine.strength?.basis === "personal";
  return (
    <section className="routine">
      <div className="progress card">
        <div className="row between">
          <strong>진행률 {checkedCount}/{total}</strong>
          <span>{pct}%</span>
        </div>
        <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><i style={{ width: `${pct}%` }} /></div>
        <button className="primary" disabled={checkedCount === 0} onClick={onFinish}>오늘 운동 마무리</button>
        {finished && (
          <p className={finished.status === "complete" ? "done" : "partial"}>
            {finished.status === "complete" ? "완료" : "일부 완료"}
          </p>
        )}
      </div>

      {routine.strength && (
        <div className="card strength-card">
          <div className="row between">
            <h2>근력 <span className="tag basis">{BASIS_LABEL[routine.strength.basis]}</span></h2>
            <span className="muted small">약 {fmtMin(routine.strength.totalSec)}</span>
          </div>
          <ul className="checklist">
            {routine.strength.items.map((it, i) => {
              const w = weightText(it);
              const isDumbbell = it.equipment === "dumbbell";
              return (
                <li key={it.exerciseId} className={checks[`s-${i}`] ? "checked" : ""} data-ex={it.exerciseId}>
                  <label className="chk">
                    <input type="checkbox" checked={!!checks[`s-${i}`]} onChange={() => onToggle(`s-${i}`)} />
                    <span>
                      <strong>{it.name}</strong>
                      {it.role === "addon" && <span className="tag addon inline">어깨 보조</span>}
                      <span className="spec">
                        {it.sets}세트 × {repsLabel(it.repsMin, it.repsMax)} · {w ?? <em className="need">기준 중량 확인 필요</em>}
                        {" "}· 휴식 {it.restSec}초
                      </span>
                    </span>
                  </label>
                  {it.weightMode === "unknown" && (
                    <WeightPrompt
                      dumbbell={isDumbbell}
                      allowBodyweight={!personal}
                      onSave={(v) => onFillWeight(it, i, v)}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="card">
        <div className="row between">
          <h2>유산소</h2>
          <span className="muted small">{routine.cardio.totalMin}분</span>
        </div>
        <ul className="checklist">
          {routine.cardio.blocks.map((b, i) => {
            const blockMin = b.segments.reduce((a, s) => a + s.minutes, 0);
            return (
              <li key={i} className={checks[`c-${i}`] ? "checked" : ""}>
                <label className="chk">
                  <input type="checkbox" checked={!!checks[`c-${i}`]} onChange={() => onToggle(`c-${i}`)} />
                  <span>
                    <strong>{b.name}</strong>{" "}
                    <span className="muted small">{b.repeat > 1 ? `${b.repeat}회 반복 · ` : ""}{blockMin * b.repeat}분</span>
                    <table className="segs">
                      <tbody>
                        {b.segments.map((s, j) => (
                          <tr key={j}>
                            <td>{SEGMENT_LABEL[s.kind]}</td>
                            <td>{EQUIPMENT_LABEL[s.equipment]}</td>
                            <td>{s.minutes}분</td>
                            <td>{segIntensity(s)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

function WeightPrompt({
  dumbbell,
  allowBodyweight,
  onSave,
}: {
  dumbbell: boolean;
  allowBodyweight: boolean;
  onSave: (w: WeightInput) => void;
}) {
  const [v, setV] = useState("");
  const [perHand, setPerHand] = useState<boolean | null>(null);
  const n = numOrNull(v);
  const ready = n !== null && (!dumbbell || perHand !== null);
  return (
    <div className="weightprompt">
      <input type="number" inputMode="decimal" step={0.5} min={0} placeholder="kg" value={v} onChange={(e) => setV(e.target.value)} />
      {dumbbell && (
        <>
          <button type="button" className={perHand === true ? "on" : ""} aria-pressed={perHand === true} onClick={() => setPerHand(true)}>한 손</button>
          <button type="button" className={perHand === false ? "on" : ""} aria-pressed={perHand === false} onClick={() => setPerHand(false)}>양손 합계</button>
        </>
      )}
      <button disabled={!ready} onClick={() => ready && onSave({ kg: n!, perHand: dumbbell ? perHand : null })}>저장</button>
      {allowBodyweight && <button onClick={() => onSave("bodyweight")}>맨몸</button>}
    </div>
  );
}
