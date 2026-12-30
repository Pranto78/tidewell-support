# Tidewell Support

A Next.js and TypeScript starter for appliance repair support. The customer page offers four reviewed quick answers through `POST /api/chat`. The staff page is closed while authentication is pending.

## Local setup

Use Node.js 24 and npm. From the repository root run

```sh
npm ci
npm run dev
```

Open [customer support](http://localhost:3000) or [the staff page](http://localhost:3000/staff). The starter runs without API keys or a database.

## Checks

- `npm test` runs four API smoke tests.
- `npm run lint` checks source files.
- `npm run build` builds the production app and checks types.
- `npm run check:data` verifies order counts and status normalization locally. Place the supplied folder at `tidewell-data-pack/` next to `package.json` for this command. It reads the CSV without writing to a database.

## Project structure

| Path | Purpose |
| --- | --- |
| `app/` | Customer UI, staff page and chat route |
| `lib/` | Reviewed answers, question matching and order normalization |
| `scripts/` | Local data validation |
| `evals/` | Starter API tests |

## Configuration and next steps

Keep the supplied files and `.env.local` outside version control. For future integrations, copy `.env.example` to `.env.local` and supply the Neon connection strings, Groq key and staff secrets. Use a separate database for evaluations. Keep its URL out of deployment settings.

For Vercel, import the repository with the Next.js preset and use the repository root.

Free-text AI chat, persistent order lookup, bookings, staff authentication, handoffs and the full conversation evaluation suite are still pending.
