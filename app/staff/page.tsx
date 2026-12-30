import StaffLogin from "./login";
import { cookies } from "next/headers";
import { cookieName, getStaff } from "@/lib/staff";

import Dashboard from "./dashboard";

export const metadata = { title: "Staff | Tidewell", robots: { index: false } };

export default async function StaffPage({ searchParams }: PageProps<"/staff">) {
  const token = (await cookies()).get(cookieName)?.value;
  const staff = await getStaff(token).catch(() => undefined);
  const { error, tab, item } = await searchParams;
  if (staff)
    return (
      <Dashboard
        email={staff.email}
        tab={typeof tab === "string" ? tab : undefined}
        selected={typeof item === "string" ? item : undefined}
        error={error === "unavailable"}
      />
    );
  const unavailable = staff === undefined || error === "unavailable";
  const message = unavailable
    ? "We couldn’t complete your request. Please try again."
    : error === "limited"
      ? "Too many attempts. Please wait a minute before trying again."
      : error === "invalid"
        ? "Email or password is incorrect."
        : null;

  return <StaffLogin message={message} />;
}
