import { ArrowUpRight, MapPin } from "lucide-react";
import styles from "./chat.module.css";

type Block = { type: "text" | "list" | "details" | "choices" | "places"; lines: string[] };

const detail = /^([A-Z][A-Za-z ]{1,18}) · (.+)$/;

function typeOf(line: string): Block["type"] {
  if (detail.test(line)) return "details";
  if (line.startsWith("• ")) return "list";
  if (line.startsWith("› ")) return "choices";
  return line.startsWith("📍 ") ? "places" : "text";
}

function blocks(body: string) {
  const result: Block[] = [];
  for (const line of body.split("\n")) {
    const type = typeOf(line);
    const last = result.at(-1);
    if (last?.type === type && type !== "text") last.lines.push(line);
    else if (line.trim()) result.push({ type, lines: [line] });
  }
  return result;
}

/** Replies are saved as plain text. "Label · value" lines become a card, "• " a list, "› " buttons and "📍 " places. */
export default function ReplyText({ body, onPick }: { body: string; onPick?: (label: string) => void }) {
  return (
    <div className={styles.reply}>
      {blocks(body).map(({ type, lines }, i) =>
        type === "details" ? (
          <dl key={i} className={styles.details}>
            {lines.map((line) => {
              const [, label, value] = line.match(detail)!;
              return (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              );
            })}
          </dl>
        ) : type === "choices" ? (
          <div key={i} className={styles.choices}>
            {lines.map((line) => (
              <button key={line} type="button" disabled={!onPick} onClick={() => onPick?.(line.slice(2))}>
                {line.slice(2)}
                <ArrowUpRight size={14} />
              </button>
            ))}
          </div>
        ) : type === "places" ? (
          <ul key={i} className={styles.places}>
            {lines.map((line) => (
              <li key={line}>
                <MapPin size={16} /> {line.slice(3)}
              </li>
            ))}
          </ul>
        ) : type === "list" ? (
          <ul key={i}>
            {lines.map((line) => (
              <li key={line}>{line.slice(2)}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{lines[0]}</p>
        ),
      )}
    </div>
  );
}
