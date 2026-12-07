/** Pieces of the first-run setup: the progress indicator and the duration choice. */
import type { MouseEvent, ReactNode } from "react";
import { COPY } from "../copy";
import { UNIT_MS, type DurationChoice, type DurationUnit, type Preset } from "./durations";
import { STEPS, followLink, type Step } from "./routes";

const S = COPY.setup;

/** Step n of 4, and the four steps with the done ones ticked. */
export function Stepper({ step, done }: { step: Step; done: (s: Step) => boolean }) {
  const at = STEPS.indexOf(step);
  return (
    <div className="stepper">
      <p className="stepper-count">{S.progress(at + 1, STEPS.length)}</p>
      <ol>
        {STEPS.map((s, n) => {
          const state = s === step ? "current" : done(s) ? "done" : "todo";
          return (
            <li key={s} className={`step-${state}`} aria-current={s === step ? "step" : undefined}>
              <span className="step-dot" aria-hidden="true">
                {state === "done" ? (
                  <svg viewBox="0 0 16 16" focusable="false">
                    <path d="m4 8.4 2.6 2.6L12 5.6" />
                  </svg>
                ) : (
                  n + 1
                )}
              </span>
              <span className="step-label">{S.steps[s]}</span>
              {state === "done" && <span className="visually-hidden">{` (${S.done})`}</span>}
            </li>
          );
        })}
      </ol>
      <div className="stepper-bar" aria-hidden="true">
        <span style={{ width: `${((at + 1) / STEPS.length) * 100}%` }} />
      </div>
    </div>
  );
}

/** A set of preset cards, plus "Custom" with a number and a unit. */
export function DurationPicker(props: {
  name: string;
  legend: string;
  help?: ReactNode;
  presets: Preset[];
  labels: Record<string, string>;
  value: DurationChoice;
  onChange: (c: DurationChoice) => void;
}) {
  const { name, legend, help, presets, labels, value, onChange } = props;
  const custom = value.kind === "custom" ? value : undefined;
  return (
    <fieldset className="duration-choices">
      <legend>{legend}</legend>
      <div className="choice-grid">
        {presets.map((p) => (
          <label key={p.id} className={p.demo ? "choice-card demo" : "choice-card"}>
            <input type="radio" name={name} checked={value.kind === "preset" && value.id === p.id} onChange={() => onChange({ kind: "preset", id: p.id })} />
            <span>{labels[p.id]}</span>
          </label>
        ))}
        <label className="choice-card">
          <input type="radio" name={name} checked={!!custom} onChange={() => onChange({ kind: "custom", value: "", unit: "days" })} />
          <span>{S.timing.custom}</span>
        </label>
      </div>
      {custom && (
        <div className="custom-duration">
          <label>
            {S.timing.number}
            <input inputMode="numeric" value={custom.value} size={6} autoFocus onChange={(e) => onChange({ ...custom, value: e.target.value.trim() })} />
          </label>
          <label>
            {S.timing.unit}
            <select value={custom.unit} onChange={(e) => onChange({ ...custom, unit: e.target.value as DurationUnit })}>
              {(Object.keys(UNIT_MS) as DurationUnit[]).map((u) => (
                <option key={u} value={u}>
                  {COPY.units[u]}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {help && <small>{help}</small>}
    </fieldset>
  );
}

/** How a choice reads on the review screen. */
export function choiceText(c: DurationChoice, labels: Record<string, string>, every: boolean): string {
  if (c.kind === "preset") return labels[c.id] ?? c.id;
  return (every ? S.review.every : S.review.custom)(c.value, COPY.units[c.unit]);
}

/** Back and Next at the foot of a step. */
export function StepActions({ back, next, nextLabel, nextDisabled, children }: { back?: string; next?: string; nextLabel?: string; nextDisabled?: boolean; children?: ReactNode }) {
  const go = (href: string) => (e: MouseEvent<HTMLAnchorElement>) => followLink(e, href);
  return (
    <div className="step-actions">
      {back ? (
        <a className="button secondary" href={back} onClick={go(back)}>
          {S.back}
        </a>
      ) : (
        <span />
      )}
      {children}
      {next &&
        (nextDisabled ? (
          <button type="button" disabled>
            {nextLabel ?? S.next}
          </button>
        ) : (
          <a className="button" href={next} onClick={go(next)}>
            {nextLabel ?? S.next}
          </a>
        ))}
    </div>
  );
}
