"use client";

import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, CalendarCheck2, CircleAlert } from "lucide-react";
import {
  appliances,
  dayLabel,
  firstDay,
  lastDay,
  matchArea,
  nextOpenings,
  slotProblem,
  visitErrors,
  windows,
  type Coverage,
  type Draft,
  type Field,
  type Openings,
} from "@/lib/visit-rules";
import styles from "./chat.module.css";

type Options = Coverage & { open?: Openings };
type Values = Record<Field, string>;
const order: Field[] = ["name", "phone", "address", "area", "appliance", "brand", "fault", "day", "window"];
const other = "other";

function FieldBox({
  label,
  name,
  error,
  wide,
  children,
}: {
  label: string;
  name: string;
  error?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={wide ? `${styles.field} ${styles.wide}` : styles.field}>
      <label htmlFor={name}>{label}</label>
      {children}
      {error && (
        <p id={name + "-error"} className={styles.problem}>
          <CircleAlert size={14} /> {error}
        </p>
      )}
    </div>
  );
}

export default function VisitForm({
  draft,
  busy,
  onCheck,
  onCancel,
}: {
  draft: Draft;
  busy: boolean;
  onCheck: (details: Values) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [values, setValues] = useState<Values>(
    () => Object.fromEntries(order.map((field) => [field, draft[field] ?? ""])) as Values,
  );
  // Details carried over from the chat are checked straight away. Empty fields wait for the customer.
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({
    area: !!draft.area,
    day: !!draft.day,
    window: !!draft.window,
  });
  const [typing, setTyping] = useState(false);
  // Chat messages can change the visit. Apply only those changes and keep what the customer has typed.
  const [seen, setSeen] = useState(draft);
  if (draft !== seen) {
    setSeen(draft);
    const changed = order.filter((field) => draft[field] && draft[field] !== seen[field]);
    if (changed.length) {
      setValues((current) => ({
        ...current,
        ...Object.fromEntries(changed.map((field) => [field, draft[field]])),
      }));
      setTouched((current) => ({ ...current, ...Object.fromEntries(changed.map((field) => [field, true])) }));
      if (changed.includes("area")) setTyping(false);
    }
  }
  const [options, setOptions] = useState<{ query: string; data: Options }>();
  const [failed, setFailed] = useState("");

  const coverage = options?.data.areas.length ? options.data : undefined;
  const known = coverage && matchArea(values.area, coverage)?.name;
  const place = coverage ? known : values.area;
  const query =
    place && values.appliance
      ? "?" + new URLSearchParams({ area: place, appliance: values.appliance }).toString()
      : "";
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/visits" + query, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw Error();
        const data: Options = await response.json();
        setOptions({ query, data });
        setFailed("");
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(query || "areas");
      });
    return () => controller.abort();
    // A new reply can mean the times have changed, so load them again.
  }, [query, draft]);

  const open = query && options?.query === query ? options.data.open : undefined;
  const missed = failed === (query || "areas");
  const checking = !!query && !open && !missed;
  // Without the list the customer types the neighbourhood and the server checks it.
  const custom = typing || (coverage ? !!values.area && !known : missed);
  const errors = visitErrors(values, coverage, open);
  const shown = (field: Field) => (touched[field] ? errors[field] : undefined);
  const suggestions =
    open && (!values.day || errors.day || errors.window) ? nextOpenings(open, values.day || firstDay) : [];

  function change(field: Field, value: string, show = false) {
    setValues((current) => ({ ...current, [field]: value }));
    if (show) setTouched((current) => ({ ...current, [field]: true }));
  }
  function input(field: Field) {
    return {
      id: id + field,
      name: field,
      value: values[field],
      required: true,
      disabled: !!draft.reschedule && field !== "day" && field !== "window",
      "aria-invalid": !!shown(field),
      "aria-describedby": shown(field) ? id + field + "-error" : undefined,
      onChange: (e: { target: { value: string } }) => change(field, e.target.value),
      onBlur: () => values[field] && setTouched((current) => ({ ...current, [field]: true })),
    };
  }
  function box(field: Field, label: string) {
    return { label, name: id + field, error: shown(field) };
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const first = order.find(
      (field) => errors[field] && (!draft.reschedule || field === "day" || field === "window"),
    );
    if (first) {
      setTouched(Object.fromEntries(order.map((field) => [field, true])));
      document.getElementById(id + first)?.focus();
      return;
    }
    onCheck({ ...values, area: known ?? values.area });
  }

  const details = (
    <>
      <FieldBox {...box("name", "Full name")}>
        <input {...input("name")} autoComplete="name" maxLength={90} />
      </FieldBox>
      <FieldBox {...box("phone", "Phone")}>
        <input {...input("phone")} type="tel" autoComplete="tel" maxLength={24} />
      </FieldBox>
      <FieldBox {...box("address", "Street address")}>
        <input
          {...input("address")}
          autoComplete="address-line1"
          maxLength={150}
          placeholder="e.g. 12 Harbor Road"
        />
      </FieldBox>
      <FieldBox {...box("area", "Neighbourhood")}>
        <select
          {...input("area")}
          id={custom ? id + "choice" : id + "area"}
          name="choice"
          aria-label="Neighbourhood"
          value={custom ? other : (known ?? values.area)}
          onChange={(e) => {
            setTyping(e.target.value === other);
            setTouched((current) => ({ ...current, area: e.target.value !== other }));
            change("area", e.target.value === other ? "" : e.target.value);
          }}
        >
          <option value="">Select neighbourhood</option>
          {!coverage && !custom && values.area && <option>{values.area}</option>}
          {coverage?.areas.map(({ name, zone }) => (
            <option key={name} value={name}>
              {name}
              {zone === "B" ? " (+$25 travel)" : ""}
            </option>
          ))}
          <option value={other}>Other, type it in</option>
        </select>
        {custom && (
          <input
            {...input("area")}
            autoFocus={typing}
            aria-label="Type your neighbourhood"
            maxLength={60}
            placeholder="Type your neighbourhood"
            onBlur={() => {
              if (!values.area.trim()) return;
              if (known) {
                change("area", known);
                setTyping(false);
              }
              setTouched((current) => ({ ...current, area: true }));
            }}
          />
        )}
      </FieldBox>
      <FieldBox {...box("appliance", "Appliance")}>
        <select {...input("appliance")}>
          <option value="">Select appliance</option>
          {appliances.map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
      </FieldBox>
      <FieldBox {...box("brand", "Brand")}>
        <input {...input("brand")} maxLength={60} placeholder="e.g. Bosch" />
      </FieldBox>
      <FieldBox {...box("fault", "What’s wrong?")} wide>
        <input {...input("fault")} maxLength={300} placeholder="e.g. It won’t drain" />
      </FieldBox>
    </>
  );
  return (
    <form className={styles.form} onSubmit={submit} noValidate aria-label="Repair visit">
      <strong>
        <CalendarCheck2 size={19} /> {draft.reschedule ? "Change visit" : "Repair visit"}
      </strong>
      <button type="button" className={styles.cancel} onClick={onCancel} disabled={busy}>
        {draft.reschedule ? "Keep my visit" : "Cancel"}
      </button>
      {!draft.reschedule && details}
      <FieldBox {...box("day", "Date in December 2026")}>
        <input
          {...input("day")}
          type="date"
          min={firstDay}
          max={lastDay}
          // Typing a year fires a change for each digit, so wait for all four.
          onChange={(e) => change("day", e.target.value, e.target.value.startsWith("20"))}
        />
      </FieldBox>
      <FieldBox {...box("window", "Visit window")}>
        <select {...input("window")} onChange={(e) => change("window", e.target.value, true)}>
          <option value="">Select time</option>
          {windows.map((w) => (
            <option key={w} value={w}>
              {w}
              {slotProblem(values.day, w, open).window ? " (unavailable)" : ""}
            </option>
          ))}
        </select>
      </FieldBox>
      <div className={`${styles.openings} ${styles.wide}`} role="status">
        {checking && <span>Checking open times…</span>}
        {missed && <span>Open times couldn’t be loaded. We’ll check when you continue.</span>}
        {open && !Object.keys(open).length && (
          <span>No visits are left in December for this repair. Use “Ask the office” for help.</span>
        )}
        {suggestions.length > 0 && <span>Next open times</span>}
        {suggestions.map(({ day, window }) => (
          <button
            key={day + window}
            type="button"
            onClick={() => {
              change("day", day, true);
              change("window", window, true);
            }}
          >
            {dayLabel(day, "short")}, {window}
          </button>
        ))}
      </div>
      <button className={`${styles.check} ${styles.wide}`} disabled={busy}>
        {draft.reschedule ? "Review new time" : "Review my visit"} <ArrowRight size={17} />
      </button>
      {draft.reschedule && (
        <>
          <p className={styles.locked}>Existing visit details · Read only</p>
          {details}
        </>
      )}
    </form>
  );
}
