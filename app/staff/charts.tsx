import { useState } from "react";
import { ChartNoAxesColumn, ChartPie, ChevronDown } from "lucide-react";
import type { Day, DashboardProps } from "./dashboard";
import css from "./dashboard.module.css";

const colors = ["#159780", "#f0bc57", "#ee8873", "#8196db", "#a4b7b5"];
const labels = ["Morning", "Afternoon", "Evening"];
const sum = (day: Day) => day.values.reduce((n, v) => n + v, 0);

export default function Charts({
  schedule,
  activity,
  statuses,
}: Pick<DashboardProps, "schedule" | "activity" | "statuses">) {
  const [range, setRange] = useState("first");
  const [hover, setHover] = useState<number>();
  const [slice, setSlice] = useState<number>();
  const support = range === "traffic";
  const keys = support ? ["Customers", "Assistant"] : labels;
  const days = support ? activity : range === "first" ? schedule.slice(0, 14) : schedule.slice(14);
  const top = Math.ceil(Math.max(4, ...days.map(sum)) / 4) * 4;
  const total = statuses.reduce((n, s) => n + s.count, 0);
  const selected = slice === undefined ? null : statuses[slice];
  return (
    <div className={css.charts}>
      <section className={css.card}>
        <div className={css.chartTitle}>
          <h2>
            <ChartNoAxesColumn size={19} />
            {support ? "Chat activity" : "Visit schedule"}
          </h2>
          <label className={css.select}>
            <select
              aria-label="Chart period"
              value={range}
              onChange={(event) => {
                setRange(event.target.value);
                setHover(undefined);
              }}
            >
              <option value="first">1–14 Dec 2026</option>
              <option value="second">15–31 Dec 2026</option>
              <option value="traffic">Last 14 days · Chat</option>
            </select>
            <ChevronDown size={15} />
          </label>
        </div>
        <div className={css.legend}>
          {keys.map((item, i) => (
            <span key={item}>
              <i style={{ background: colors[i] }} />
              {item}
            </span>
          ))}
          <small>
            {support ? "Messages · UTC" : "All visits"} · {days.reduce((n, d) => n + sum(d), 0)}
          </small>
        </div>
        <div className={css.plot} key={range}>
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className={css.line} style={{ bottom: i * 25 + "%" }}>
              <span>{(i * top) / 4}</span>
            </div>
          ))}
          <div className={css.bars}>
            {days.map((d, i) => (
              <button
                key={d.label}
                type="button"
                aria-label={d.label + ", " + keys.map((key, k) => key + " " + d.values[k]).join(", ")}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(undefined)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(undefined)}
                onClick={() => setHover(i)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setHover(undefined);
                }}
                data-active={hover === i}
              >
                <span
                  className={css.column}
                  style={{ height: (100 * sum(d)) / top + "%", animationDelay: i * 20 + "ms" }}
                >
                  {d.values.map(
                    (v, k) =>
                      v > 0 && (
                        <i key={k} style={{ height: (v * 100) / sum(d) + "%", background: colors[k] }} />
                      ),
                  )}
                </span>
                <small>{d.label.slice(0, 2)}</small>
              </button>
            ))}
          </div>
          {hover !== undefined && days[hover] && (
            <div
              className={css.tip}
              style={{
                left: "clamp(0px, calc(" + ((hover + 0.5) * 100) / days.length + "% - 74px), 100% - 148px)",
              }}
            >
              <b>{days[hover].label}</b>
              {keys.map((k, j) => (
                <span key={k}>
                  <i style={{ background: colors[j] }} />
                  {k}
                  <strong>{days[hover].values[j]}</strong>
                </span>
              ))}
            </div>
          )}
        </div>
      </section>
      <section className={css.card}>
        <div className={css.chartTitle}>
          <h2>
            <ChartPie size={18} />
            Order status
          </h2>
          <small>Imported orders</small>
        </div>
        <div className={css.breakdown}>
          <div className={css.ring}>
            <svg viewBox="0 0 120 120" aria-label="Order status distribution" role="img">
              <circle cx="60" cy="60" r="49" fill="none" stroke="#edf2ef" strokeWidth="13" />
              {statuses.map((s, i) => {
                const share = (s.count / total) * 100;
                const start = (statuses.slice(0, i).reduce((n, r) => n + r.count, 0) * 100) / total;
                return (
                  <circle
                    key={s.status}
                    cx="60"
                    cy="60"
                    r="49"
                    pathLength="100"
                    fill="none"
                    stroke={colors[i]}
                    strokeWidth={slice === i ? 16 : 13}
                    strokeDasharray={share - 0.5 + " 100"}
                    strokeDashoffset={-start}
                    transform="rotate(-90 60 60)"
                    opacity={!selected || slice === i ? 1 : 0.36}
                    onMouseEnter={() => setSlice(i)}
                    onMouseLeave={() => setSlice(undefined)}
                  />
                );
              })}
            </svg>
            <div>
              <b>{selected ? Math.round((selected.count * 100) / total) + "%" : total}</b>
              <small>{selected?.status || "Orders"}</small>
            </div>
          </div>
          <div className={css.key}>
            {statuses.map((s, i) => (
              <button
                type="button"
                key={s.status}
                onFocus={() => setSlice(i)}
                onBlur={() => setSlice(undefined)}
                onClick={() => setSlice(i)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setSlice(undefined);
                }}
                onMouseEnter={() => setSlice(i)}
                onMouseLeave={() => setSlice(undefined)}
              >
                <i style={{ background: colors[i] }} />
                {s.status[0].toUpperCase() + s.status.slice(1)}
                <b>{s.count}</b>
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
