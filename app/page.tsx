import { topics } from "@/lib/knowledge";
import QuickHelp from "./quick-help";

export default function Home() {
  return (
    <main>
      <p className="eyebrow">Appliance repair · Harlow Bay</p>
      <h1>How can we help?</h1>
      <p>Choose a question for a quick answer.</p>
      <QuickHelp questions={topics.map(({ question }) => question)} />
      <p className="contact">
        For bookings or order updates, <a href="tel:+15550100100">call the office</a>.
      </p>
    </main>
  );
}
