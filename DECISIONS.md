# Tidewell engineering decisions

## Why Next.js instead of FastAPI?

Next.js route handlers let the chat and dashboard share TypeScript validation and deploy together on Vercel. A separate FastAPI backend would add another runtime and deployment. I’d reconsider it if we needed a Python model or an API shared by several products.

## Why keyword search instead of pgvector?

With 19 approved documents, I can inspect why [keyword search](lib/retrieval.ts) picked a source. It recognizes synonyms like “fridge” and “refrigerator” and sends up to three matches to Groq. This avoids generating and maintaining embeddings. If unfamiliar wording repeatedly causes misses, I’d test whether adding pgvector improves accuracy on those same questions.

## Client data and privacy

- **Documents.** I excluded internal files, outdated prices and an obsolete service announcement. Current pricing and warranty policies override conflicting FAQ answers. I stripped hidden promotional instructions and kept order notes out of prompts.
- **Orders.** Normalizing IDs and statuses, dropping the duplicate TW-1005 and keeping the latest TW-1042 left 70 orders from 72 rows. I interpreted slash dates as month first and provisionally assigned a qualified technician to TW-1069.
- **Verification.** Tracking requires the order ID and last four phone digits. Staff verify missing-phone cases manually, even though the policy allows email. Online changes also require the original browser.

## Scope and handoffs

The brief fixes today at 1 December 2026. Customers can book 2–31 December. PostgreSQL limits each technician to two jobs per window. Staff handle same-day visits, uncertain warranty claims and unanswered questions.

I routed refunds to staff because completion dates and fee breakdowns were unreliable. I skipped customer accounts, payments, email and SMS to focus on the four required chat tasks.

## Testing and cost

The first run passed 17/20. Later testing caught “return the $40 I paid” opening a booking form. The latest run passed 20/20 core and 16/16 extra cases. Three Groq calls used 5,339 input and 235 output tokens. At the [rates used](https://console.groq.com/docs/model/openai/gpt-oss-120b) ($0.33 and $0.71 per million respectively), that averages **$0.000054 per conversation** excluding hosting. Rules handled most turns.

## With two more days

I’d test more paraphrases, confirm scheduling and refund rules with Marta, and give each staff member a separate login.
