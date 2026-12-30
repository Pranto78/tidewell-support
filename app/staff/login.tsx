"use client";

import { useState } from "react";
import {
  Phone,
  ArrowRight,
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
  LoaderCircle,
  ShieldCheck,
  CircleAlert,
} from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import Brand from "../brand";
import styles from "./staff.module.css";

export default function StaffLogin({ message }: { message: string | null }) {
  const [show, setShow] = useState(false);
  const [pending, setPending] = useState(false);
  return (
    <main className={styles.page}>
      <section className={styles.access}>
        <Brand />
        <div className={styles.center}>
          <div className={styles.intro}>
            <span>
              <ShieldCheck size={16} /> Staff access
            </span>
            <h1>Welcome back</h1>
            <p>Sign in to manage conversations, handoffs and repair visits.</p>
          </div>
          <form method="post" action="/staff/session" onSubmit={() => setPending(true)}>
            <input type="hidden" name="intent" value="login" />
            <label htmlFor="email">Email address</label>
            <div className={styles.field}>
              <Mail size={19} />
              <input
                required
                id="email"
                name="email"
                type="email"
                autoComplete="username"
                placeholder="Your work email"
                maxLength={254}
              />
            </div>
            <label htmlFor="pass">Password</label>
            <div className={styles.field}>
              <LockKeyhole size={19} />
              <input
                required
                id="pass"
                name="password"
                type={show ? "text" : "password"}
                autoComplete="current-password"
                maxLength={128}
                placeholder="Enter your password"
              />
              <button
                type="button"
                aria-label={show ? "Hide password" : "Show password"}
                aria-pressed={show}
                onClick={() => setShow(!show)}
              >
                {show ? <EyeOff size={19} /> : <Eye size={19} />}
              </button>
            </div>
            {message && (
              <p role="alert" className={styles.error}>
                <CircleAlert size={17} />
                {message}
              </p>
            )}
            <button type="submit" disabled={pending} className={styles.signIn}>
              {pending ? (
                <>
                  <LoaderCircle size={19} className="spinning" /> Signing in…
                </>
              ) : (
                <>
                  Sign in <ArrowRight size={18} />
                </>
              )}
            </button>
          </form>
          <div className={styles.bottom}>
            Need help with an appliance? <Link href="/">Chat with us</Link>
          </div>
        </div>
        <a href="tel:+15550100100" className={styles.back}>
          <Phone size={16} /> Harlow Bay office · (555) 010-0100
        </a>
      </section>
      <div className={styles.art}>
        <Image
          fill
          src="/harlow-bay.webp"
          alt=""
          sizes="(max-width: 840px) 0px, 50vw"
          loading="eager"
          unoptimized
        />
      </div>
    </main>
  );
}
