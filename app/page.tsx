import QuickHelp from "./quick-help";
import { appliances, areas, windows } from "@/lib/booking";

export default function Home() {
  return <QuickHelp appliances={appliances} areas={areas} windows={windows} />;
}
