# Tidewell Support

A Next.js and TypeScript support app for a fictional appliance repair company. Customers chat as guests, and each browser keeps its own list of chats. One staff member can read transcripts, answer handoffs and see new bookings. All business dates use Tuesday 1 December 2026. Sessions and timestamps use real time.

## Start on a new machine

Use Node.js 24, npm, a Groq API key and PostgreSQL. In Neon, create two databases named `tidewell_prod` and `tidewell_eval`. Copy each pooled connection string from the Connect dialog.

1. Clone this repository. Place the supplied `tidewell-data-pack/` at the repository root, beside `package.json`. The required inputs are `orders.csv` and `docs/`. The public repository excludes the original client export.
2. Run `npm ci` and copy `.env.example` to `.env.local`. In PowerShell use `Copy-Item .env.example .env.local`.
3. Fill in the values below. Keep the local file out of Git.

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | App database URL |
| `EVAL_DATABASE_URL` | Separate URL ending in `/tidewell_eval` before the query string |
| `GROQ_API_KEY` | Server-side API key |
| `AI_MODEL` | `openai/gpt-oss-120b` |
| `SESSION_SECRET` | 32 random bytes encoded as 64 hexadecimal characters |
| `STAFF_EMAIL` | One staff login identifier. No email is sent. |
| `STAFF_PASSWORD` | Unique random password, 16–128 characters |

Generate the secret with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Then run

```sh
npm run seed
npm run seed:staff
npm run dev
```

Open [customer chat](http://localhost:3000/) and [staff sign-in](http://localhost:3000/staff). The staff credentials are needed only when seeding. Store them in a password manager. To intentionally change them, edit the local values and run `npm run seed:staff -- --rotate`. A change revokes active sessions.

## Try the workflow

- Start a new chat for each scenario. Keep follow-up questions in the same chat. Open the staff dashboard in another tab to check what the assistant actually saved.
- Start with “Hi”, then ask “What types of products are there?” and “What about brands?” Check that the assistant explains the repair service without creating a handoff.
- Ask “How much is a visit in Pinecrest?” followed by “And Eastgate?” The diagnostic fee stays at $79. Travel changes from $25 to no charge.
- Ask “What do I need to make a booking?” The assistant should explain the required details. Then ask “Can you guarantee exactly 9:15 tomorrow?” It should explain visit windows. Neither question should open the form.
- Ask “What is your refund policy?” Check for the 14-day rule and no handoff. Then ask “Please return the $40 I paid for the repair.” Check **Handoffs** for refund review. There should be no new booking or promise of a refund.
- Ask how much a visit costs in Pinecrest. Try an order from the supplied export with its last four phone digits. A name, email or browser cookie never replaces the ID and last four phone digits. If an order has no phone, ask the office for help. A pending ID expires after five minutes. On reopening a chat, tracking results are hidden.
- Choose **Book a repair**, fill in the form and click **Review my visit**. Check the fees and click **Confirm booking** to reserve a place. A dishwasher in Fenwick on 7 December in the morning should show an error beside the visit window and offer other times. The confirmation gives an order ID such as TW-2001. Start a new chat, choose **Order status** and enter that ID with the last four phone digits to track it. Choosing **Other** and typing a neighbourhood outside the service area should also show an error.
- After tracking a scheduled visit in the browser that booked it, choose **Change my visit**. Pick a different date or time, click **Review new time**, then **Confirm new time**. The original place stays reserved until confirmation. The order ID stays the same. After two changes, contact the office.
- To cancel a verified visit, choose **Cancel my visit**, **Yes, cancel visit**, then re-enter its order ID. **Keep my visit** exits without a change. Staff can filter **Bookings** by status. Cancelled visits stay visible and release their places. Imported orders and visits from a different browser require office assistance for changes.
- Choose **Ask the office** and provide a callback number or email. Open the staff inbox and use **Refresh** to see new activity. Select a handoff or booking to see the full conversation. Reply from the handoff. Within about 8 seconds the customer’s chat list shows a red badge, and the reply appears in that chat. The assistant then stays quiet until the customer chooses **Back to the assistant**.
- The demo stores transcripts. Use fictional details. There are no outgoing messages, actual technician dispatches or payments.

## AI Config

In **Staff → AI Config**, choose GPT-OSS 120B or 20B. Both support [strict structured output](https://console.groq.com/docs/structured-outputs). Save with the key field blank to keep your current key. Enter a Groq key to replace it or choose **Remove saved key** to return to the server’s `GROQ_API_KEY`. The app checks new keys against Groq’s model list and stores them encrypted. Re-enter a saved key after rotating `SESSION_SECRET`.

The assistant retries a rejected or rate-limited saved key once with the environment key. [Groq limits](https://console.groq.com/docs/rate-limits) apply across an organization, so two keys can share a quota. The demo budget still applies. Existing installations can apply the idempotent `scripts/schema.sql` in each database before updating. This includes the AI settings table and an index that reserves technician capacity only for active visits.

## Verify

| Command | What it checks |
| --- | --- |
| `npm test` | Offline API, retrieval, conversation, booking, safety and authentication tests |
| `npm run check:data` | Local CSV totals and status normalization |
| `npm run evals` | 20 core conversations, 16 additional regression cases and separate checks for simultaneous bookings, tracking, rescheduling, cancellation, browser privacy and staff replies |
| `npm run evals -- 4` | One scenario by number |
| `npm run lint` and `npm run build` | Lint, type checks and production build |

The evaluation runner checks the connected database name, imports the supplied fixtures, calls the same server function used by chat, checks replies and database effects, and removes its own chats. It needs a working Groq key. It exits unsuccessfully if a check fails. Test cases and expectations are in [evals/run.ts](evals/run.ts).

Cases 1–20 form the assignment suite. Cases 21–36 check additional wording, privacy and follow-ups. The runner prints both groups and a combined pass rate. Separate database checks must also pass. A model failure counts as a failed case even if the chat offers working fallback buttons. See [DECISIONS.md](DECISIONS.md) for the initial failures, assumptions and cost estimate.

## Deploy

Import this repository into Vercel using the Next.js preset and repository root. Seed the target app database locally before testing the deployment. Add only `DATABASE_URL`, `SESSION_SECRET`, `GROQ_API_KEY` and `AI_MODEL` to the production environment. Keep preview builds isolated from production. Use HTTPS for staff sign-in. Test both pages in a private browser and deliver access details privately.

Staff sessions expire after 30 minutes of inactivity or eight hours total. The app limits staff sign-in to ten attempts per minute for the single account and chat to 20 submissions per minute per visitor IP on Vercel. Each database has a 300-call model allowance for this demo. If generation fails or the allowance runs out, the assistant still offers booking and other built-in options. Check the provider quota before review.
