import Link from "next/link";

export const metadata = { title: "Staff | Tidewell", robots: { index: false } };

export default function StaffPage() {
  return (
    <main>
      <p className="eyebrow">Staff workspace</p>
      <h1>Staff access is closed</h1>
      <p>Sign-in and the support inbox are still being set up.</p>
      <Link href="/">Return to customer support</Link>
    </main>
  );
}
