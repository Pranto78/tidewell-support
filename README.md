# Tidewell Support

A Next.js and TypeScript starter for appliance repair support. Guests can use four reviewed quick answers through `POST /api/chat`. Staff access requires a seeded email and password.

## Local setup

Use Node.js 24 and npm. From the repository root run

```sh
npm ci
npm run dev
```

Open [customer support](http://localhost:3000). Quick answers run without a database or API keys.

## Staff access

1. For a new checkout, copy `.env.example` to `.env.local`. Set `DATABASE_URL` to the Neon app connection string.
2. Set `STAFF_EMAIL` to the login identifier and `STAFF_PASSWORD` to a unique, randomly generated password of 16–128 characters. Use a separate 64-character hex value for `SESSION_SECRET`. Generate it with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
3. Run `npm run seed:staff` once, restart the dev server and open [staff sign-in](http://localhost:3000/staff). There is one staff account and no public registration. The email is an identifier only. No mail is sent.

The seed command checks existing credentials. To replace them, update the local values and run `npm run seed:staff -- --rotate`. A change revokes existing sessions. Store the login in a password manager. The two staff credentials are needed only for seeding and can be removed from the local environment after setup.

The app checks a salted scrypt hash in Postgres. The staff login allows 10 attempts per minute across the single account. Sessions expire after 30 minutes of inactivity or eight hours total. Signing out revokes the server session. Production requires HTTPS. Each future staff data endpoint must check the session on the server.

## Checks

- `npm test` runs quick-answer and staff authentication tests without a database.
- `npm run lint` checks source files.
- `npm run build` builds the production app and checks types.
- `npm run check:data` verifies order counts and status normalization locally. Place the supplied folder at `tidewell-data-pack/` next to `package.json` for this command. It reads the CSV without writing to a database.

## Project structure

| Path | Purpose |
| --- | --- |
| `app/` | Customer UI, staff page and chat route |
| `lib/` | Reviewed answers, order normalization, database access and staff sessions |
| `scripts/` | Local data validation and staff seeding |
| `evals/` | Starter API tests |

## Configuration and next steps

Keep the supplied files and `.env.local` outside version control. Keep `EVAL_DATABASE_URL`, `STAFF_EMAIL` and `STAFF_PASSWORD` out of deployment settings.

For Vercel, import the repository with the Next.js preset and use the repository root. Set `DATABASE_URL` and `SESSION_SECRET` in the production environment. Keep preview deployments isolated from the production database.

Free-text AI chat, persistent order lookup, bookings, staff inbox data, handoffs and the full conversation evaluation suite are still pending.
