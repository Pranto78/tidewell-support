import QuickHelp from "./quick-help";
import { appliances, areas, windows } from "@/lib/booking";

export default function Home() {
  return (
    <main className="support">
      <QuickHelp appliances={appliances} areas={areas} windows={windows} />
    </main>
  );
}
