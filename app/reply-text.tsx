import styles from "./chat.module.css";

type Block =
  | { type: "text"; lines: string[] }
  | { type: "list"; lines: string[] }
  | { type: "details"; lines: string[] };

const detail = /^([A-Z][A-Za-z ]{1,18}) · (.+)$/;

function blocks(body: string) {
  const result: Block[] = [];
  for (const line of body.split("\n")) {
    const type = detail.test(line) ? "details" : line.startsWith("• ") ? "list" : "text";
    const last = result.at(-1);
    if (last?.type === type && type !== "text") last.lines.push(line);
    else if (line.trim()) result.push({ type, lines: [line] });
  }
  return result;
}

/** Replies are saved as plain text. "Label · value" lines become a card and "• " lines become a list. */
export default function ReplyText({ body }: { body: string }) {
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
