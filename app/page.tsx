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
import { missingRequirements, resolvePlan } from "@/lib/rules.ts";
import {
  checkKeys,
  type DayRecord,
  EMPTY_BASELINES,
  loadBaselines,
  loadDay,
  localDateKey,
  saveBaselines,
  saveDay,
} from "@/lib/storage.ts";
import type {
  Baselines,
  CardioSegment,
  Choice,
  ExerciseBaseline,
  Inputs,
  Range,
  Routine,
  RoutineResponse,
  StrengthItem,
} from "@/lib/types.ts";

export default function Page() {
  const [date, setDate] = useState<string | null>(null);
  const [day, setDay] = useState<DayRecord | null>(null);
  const [baselines, setBaselines] = useState<Baselines>(EMPTY_BASELINES);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; missing?: string[] } | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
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

  const plan = useMemo(() => (day ? resolvePlan(day.inputs, day.choice) : null), [day]);
  const missing = useMemo(() => (plan ? missingRequirements(plan, baselines) : []), [plan, baselines]);

  if (!day || !plan || !date) {
    return <main className="wrap"><p className="muted">불러오는 중…</p></main>;
  }

  const setInput = <K extends keyof Inputs>(k: K, v: Inputs[K]) =>
    updateDay((d) => ({ ...d, inputs: { ...d.inputs, [k]: v } }));

  const keys = checkKeys(day.routine);
  const checkedCount = keys.filter((k) => day.checks[k]).length;
  const hasChecks = checkedCount > 0;

  async function generate() {
    if (!day) return;
    setConfirmReplace(false);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/routine", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inputs: day.inputs, choice: day.choice, baselines: completeBaselines(baselines) }),
      });
      const data = (await res.json().catch(() => null)) as RoutineResponse | null;
      if (!data) throw new Error("서버 응답을 읽지 못했어요");
      if (!data.ok) {
        // 실패: 이전 루틴·체크·입력은 그대로 둔다
        setError({ message: data.error, missing: data.missing });
        return;
      }
      updateDay((d) => ({ ...d, routine: data.routine, checks: {}, finished: null }));
    } catch (e) {
      setError({ message: e instanceof Error ? e.message : "네트워크 오류가 났어요" });
    } finally {
      setBusy(false);
    }
  }

  function onGenerateClick() {
    if (hasChecks) setConfirmReplace(true);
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

  /** 루틴 안에서 '중량 입력 필요' 항목에 값을 넣으면 평소 기준에도 저장 */
  function fillWeight(item: StrengthItem, idx: number, weight: number | "bodyweight") {
    const bodyweight = weight === "bodyweight";
    const kg = bodyweight ? null : weight;
    updateBaselines((b) => ({
      ...b,
      exercises: { ...b.exercises, [item.exerciseId]: { ...b.exercises[item.exerciseId], weightKg: kg, bodyweight } },
    }));
    updateDay((d) => {
      if (!d.routine?.strength) return d;
      const items = d.routine.strength.items.map((it, i) =>
        i === idx ? { ...it, weightKg: kg, weightMode: bodyweight ? ("bodyweight" as const) : ("kg" as const) } : it,
      );
      return { ...d, routine: { ...d.routine, strength: { ...d.routine.strength, items } } };
    });
  }

  const showStrength = day.inputs.mode === "strength_cardio";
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
            <Seg label="근력 부위" value={day.inputs.bodyPart} options={BODY_PART_LABEL} onChange={(v) => setInput("bodyPart", v)} wrap />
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

      <AdjustmentCard
        plan={plan}
        onChoose={(c) => updateDay((d) => ({ ...d, choice: c }))}
      />

      <BaselineEditor inputs={day.inputs} showStrength={plan.includeStrength} baselines={baselines} onChange={updateBaselines} />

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
            {day.routine && <div>이전 루틴과 체크 상태는 그대로 두었어요.</div>}
          </div>
        )}
      </section>

      {confirmReplace && (
        <div className="modal-bg" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
          <div className="modal">
            <h3 id="confirm-title">체크한 루틴을 바꿀까요?</h3>
            <p>{checkedCount}개 항목을 체크했어요. 새 루틴을 만들면 지금 루틴과 체크 기록이 사라져요. (생성에 실패하면 지금 루틴이 유지돼요)</p>
            <div className="row">
              <button onClick={() => setConfirmReplace(false)}>취소</button>
              <button className="primary" onClick={() => void generate()}>새 루틴 만들기</button>
            </div>
          </div>
        </div>
      )}

      {day.routine && (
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
  const show = plan.reasons.length > 0 || plan.notes.length > 0;
  if (!show) {
    return (
      <section className="card ok">
        <p>
          적용 강도: <strong>{INTENSITY_LABEL[plan.effective]}</strong> — 희망 강도를 그대로 반영해요.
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
            <span><strong>저강도 유산소 60분만</strong><br /><small>근력은 쉬고 느린 구간 위주로</small></span>
          </label>
          <label className={plan.choice === "keep_strength" ? "opt on" : "opt"}>
            <input type="radio" name="choice" checked={plan.choice === "keep_strength"} onChange={() => onChoose("keep_strength")} />
            <span><strong>근력 유지 (운동량 줄임)</strong><br /><small>세트 수와 근력 시간을 줄여서 + 유산소 60분</small></span>
          </label>
        </fieldset>
      )}
      {plan.notes.map((n) => <p key={n} className="muted small">{n}</p>)}
    </section>
  );
}

/** 세트·반복이 채워진 운동만 서버로 보낸다 */
function completeBaselines(b: Baselines): Baselines {
  const exercises = Object.fromEntries(Object.entries(b.exercises).filter(([, e]) => e.sets > 0 && e.reps > 0));
  const range = (r: Range | null) => (r && r.min > 0 && r.max >= r.min ? r : null);
  return { exercises, treadmill: range(b.treadmill), stairs: range(b.stairs) };
}

function numOrNull(s: string): number | null {
  if (s.trim() === "") return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function BaselineEditor({
  inputs,
  showStrength,
  baselines,
  onChange,
}: {
  inputs: Inputs;
  showStrength: boolean;
  baselines: Baselines;
  onChange: (fn: (b: Baselines) => Baselines) => void;
}) {
  const needTm = inputs.cardioSetup !== "stairs";
  const needSt = inputs.cardioSetup !== "treadmill";
  const exercises = EXERCISES.filter((e) => e.part === inputs.bodyPart);

  const setEx = (id: string, patch: Partial<ExerciseBaseline>) =>
    onChange((b) => {
      const cur: ExerciseBaseline = b.exercises[id] ?? { sets: 0, reps: 0, weightKg: null, bodyweight: false };
      return { ...b, exercises: { ...b.exercises, [id]: { ...cur, ...patch } } };
    });
  const setRange = (k: "treadmill" | "stairs", patch: Partial<Range>) =>
    onChange((b) => ({ ...b, [k]: { min: 0, max: 0, ...(b[k] ?? {}), ...patch } }));

  return (
    <details className="card" open>
      <summary><h2>평소 기준</h2><span className="muted small">한 번 입력하면 다음에도 재사용해요</span></summary>

      {(needTm || needSt) && <h3>유산소 기구 (익숙한 범위)</h3>}
      {needTm && (
        <RangeInput label="러닝머신 속도 km/h" step={0.1} value={baselines.treadmill} onChange={(p) => setRange("treadmill", p)} />
      )}
      {needSt && (
        <RangeInput label="천국의 계단 레벨" step={1} value={baselines.stairs} onChange={(p) => setRange("stairs", p)} />
      )}

      {showStrength && (
        <>
          <h3>{BODY_PART_LABEL[inputs.bodyPart]} 운동 (세트 · 반복 · 중량)</h3>
          <p className="muted small">세트·반복을 입력한 운동만 루틴에 써요. 중량을 비워 두면 루틴에서 입력을 요청해요.</p>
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
  onFillWeight: (item: StrengthItem, idx: number, w: number | "bodyweight") => void;
  checkedCount: number;
  total: number;
  finished: DayRecord["finished"];
  onFinish: () => void;
}) {
  const pct = total ? Math.round((checkedCount / total) * 100) : 0;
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
            {finished.status === "complete" ? "완료! 오늘 루틴을 모두 끝냈어요." : `일부 완료 — ${checkedCount}/${total}개를 했어요.`}
          </p>
        )}
      </div>

      {routine.strength && (
        <div className="card">
          <div className="row between">
            <h2>근력</h2>
            <span className="muted small">휴식 포함 약 {fmtMin(routine.strength.totalSec)} / {routine.strength.budgetMin}분 이내</span>
          </div>
          {routine.strength.summary && <p className="muted small">{routine.strength.summary}</p>}
          <ul className="checklist">
            {routine.strength.items.map((it, i) => (
              <li key={it.exerciseId} className={checks[`s-${i}`] ? "checked" : ""}>
                <label className="chk">
                  <input type="checkbox" checked={!!checks[`s-${i}`]} onChange={() => onToggle(`s-${i}`)} />
                  <span>
                    <strong>{it.name}</strong>
                    <span className="spec">
                      {it.sets}세트 × {it.reps}회 ·{" "}
                      {it.weightMode === "kg" ? `${it.weightKg}kg` : it.weightMode === "bodyweight" ? "맨몸" : <em className="need">중량 입력 필요</em>}
                      {" "}· 휴식 {it.restSec}초
                    </span>
                    {it.note && <small className="muted">{it.note}</small>}
                  </span>
                </label>
                {it.weightMode === "unknown" && <WeightPrompt onSave={(w) => onFillWeight(it, i, w)} />}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="card">
        <div className="row between">
          <h2>유산소</h2>
          <span className="muted small">{SETUP_LABEL[routine.cardio.setup]} · 합계 {routine.cardio.totalMin}분</span>
        </div>
        {routine.cardio.summary && <p className="muted small">{routine.cardio.summary}</p>}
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
      <p className="muted small center">{routine.source === "mock" ? "시연용 생성기로 만든 루틴" : "AI가 만들고 앱이 검증한 루틴"}</p>
    </section>
  );
}

function WeightPrompt({ onSave }: { onSave: (w: number | "bodyweight") => void }) {
  const [v, setV] = useState("");
  const n = numOrNull(v);
  return (
    <div className="weightprompt">
      <span className="small">평소 중량을 알려 주세요</span>
      <input type="number" inputMode="decimal" step={0.5} min={0} placeholder="kg" value={v} onChange={(e) => setV(e.target.value)} />
      <button disabled={n === null} onClick={() => n !== null && onSave(n)}>저장</button>
      <button onClick={() => onSave("bodyweight")}>맨몸</button>
    </div>
  );
}
