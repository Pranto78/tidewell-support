import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tidewell | Appliance repair support",
  description:
    "Visit prices, service areas, warranty coverage and office hours for Tidewell Appliance Repair.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        <header>
          <Link className="brand" href="/">
            <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
              <rect width="36" height="36" rx="12" fill="currentColor" />
              <path
                d="M7 15Q12 10 18 15T29 15M7 22Q12 17 18 22T29 22"
                fill="none"
                stroke="#a4f3d9"
                strokeWidth="2.7"
                strokeLinecap="round"
              />
            </svg>
            Tidewell
          </Link>
          <a href="tel:+15550100100">(555) 010-0100</a>
        </header>
        {children}
      </body>
    </html>
  );
}
