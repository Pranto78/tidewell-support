import type { DashboardProps } from "./dashboard";
import css from "./dashboard.module.css";

function Bar({ width = "100%", height = 13 }: { width?: string; height?: number }) {
  return <i className={css.placeholder} style={{ width, height }} />;
}

export default function Skeleton({ view }: { view: DashboardProps["active"] }) {
  const home = view === "Dashboard";
  const short = view === "Bookings" || view === "Handoffs";
  return (
    <div role="status" aria-label={"Loading " + view} className={css.loading}>
      {view === "AI Config" ? (
        <div className={css.card} style={{ maxWidth: 720, gap: 24 }}>
          <Bar width="36%" height={24} />
          <Bar width="56%" />
          <div className={css.charts} style={{ gridTemplateColumns: "1fr 1fr" }}>
            <Bar height={76} />
            <Bar height={76} />
          </div>
          <Bar width="28%" />
          <Bar height={44} />
          <Bar height={90} />
          <Bar width="32%" height={42} />
        </div>
      ) : (
        <>
          {home && (
            <>
              <div className={css.metrics}>
                {[1, 2, 3, 4].map((i) => (
                  <div className={css.card} key={i} style={{ gap: 16 }}>
                    <Bar width="68%" />
                    <Bar width="34%" height={32} />
                    <Bar width="52%" />
                  </div>
                ))}
              </div>
              <div className={css.charts}>
                {[1, 2].map((i) => (
                  <div className={css.card} key={i} style={{ gap: 24 }}>
                    <Bar width="46%" height={18} />
                    <Bar height={218} />
                  </div>
                ))}
              </div>
            </>
          )}
          <div className={css.records}>
            <div className={css.tools}>
              <Bar width="20%" height={20} />
              <Bar width="36%" height={34} />
            </div>
            <div className={css.table} data-short={short}>
              <div className={css.thead}>
                <Bar width="48%" />
                <Bar width="45%" />
                <Bar width="55%" />
                <Bar width="52%" />
              </div>
              {Array.from({ length: home ? 5 : 7 }, (_, i) => (
                <div key={i} className={css.row}>
                  <span>
                    <Bar width={i % 2 ? "55%" : "71%"} height={16} />
                  </span>
                  <span>
                    <Bar width={i % 3 ? "74%" : "60%"} />
                    {short && <Bar width="34%" height={19} />}
                  </span>
                  <span>
                    <Bar width="52%" />
                  </span>
                  <span>
                    <Bar width="67%" />
                  </span>
                  {!short && (
                    <span>
                      <Bar width="76%" />
                    </span>
                  )}
                  <span>
                    <Bar width="12px" />
                  </span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
