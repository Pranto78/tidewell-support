import Link from "next/link";
import { cookies } from "next/headers";
import { cookieName, getStaff } from "@/lib/staff";
import styles from "./staff.module.css";

export const metadata = { title: "Staff | Tidewell", robots: { index: false } };

export default async function StaffPage({ searchParams }: PageProps<"/staff">) {
  const token = (await cookies()).get(cookieName)?.value;
  const staff = await getStaff(token).catch(() => undefined);
  const { error } = await searchParams;
  const unavailable = staff === undefined || error === "unavailable";
  const message = unavailable
    ? "We couldn’t complete your request. Please try again."
    : error === "limited"
      ? "Too many attempts. Please wait a minute before trying again."
      : error === "invalid" ? "Email or password is incorrect." : null;

  return (
    <main className={styles.workspace}>
      <p className="eyebrow">Staff workspace</p>
      <h1>{staff ? "Support dashboard" : "Staff sign in"}</h1>
      <form className={styles.card} method="post" action="/staff/session">
        {staff ? (
          <>
            <input type="hidden" name="intent" value="logout" />
            <p>Signed in as <strong>{staff.email}</strong></p>
            <p>The conversation inbox, handoffs and bookings are still being set up.</p>
          </>
        ) : (
          <>
            <input type="hidden" name="intent" value="login" />
            <label>
              Email address
              <input required name="email" type="email" autoComplete="username" maxLength={254} />
            </label>
            <label>
              Password
              <input required name="password" type="password" autoComplete="current-password" maxLength={128} />
            </label>
          </>
        )}
        {message && <p role="alert" className={styles.error}>{message}</p>}
        <button type="submit">{staff ? "Sign out" : "Sign in"}</button>
      </form>
      <Link href="/">Return to customer support</Link>
    </main>
  );
}
