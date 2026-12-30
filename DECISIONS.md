# Tidewell engineering decisions

**Scope.** One Next.js service and one Neon project keep the app small. Guests can ask questions, verify an order and book a visit. Lena signs in to one staff inbox. A handoff records the conversation, reason and contact details when available. Replies from the office happen outside this demo. Payment processing, outbound messaging and customer accounts are out of scope.

**Knowledge.** Nineteen short documents fit a keyword search with synonyms. The model sees up to three reviewed sources. Direct rules handle urgent situations, verification, bookings and common questions. Unsupported answers and model errors go to staff. I excluded three internal files, the outdated price list and the discontinued service-area announcement. I removed two conflicting FAQ answers and hidden instructions in promotions. The March 2026 price list and warranty policy take precedence.

**Order data.** Normalizing IDs and statuses, dropping the duplicate TW-1005 and taking the newest TW-1042 reduced 72 rows to 70 orders. Only scheduled visits consume capacity. Slash dates use month first. Lookup stores the phone suffix or, for the two missing phones, a fallback email. Internal notes, including the injected instruction on TW-1048, never enter the model. Inconsistent payments and totals are omitted because the app cannot authorize refunds.

**Scheduling.** Today is 1 December 2026. Self-service covers 2–31 December. Staff handle same-day requests, uncertain warranty eligibility and dates beyond that calendar. The brief lacks a business time zone and national holiday jurisdiction. TW-1069 provisionally occupies a compatible technician’s place. A customer reviews the fee and window before confirmation. A database constraint enforces two jobs per technician per window.

**Refunds.** All requests reach staff. The queue flags them for manager review, including amounts over $150. The export lacks fee breakdowns and reliable completion dates. Automating refunds would risk including excluded fees. No approval is promised.

**Evidence and cost.** The initial run passed 17/20. It exposed missing estimate wording, an expired discount issue and a test that flagged the public office number. A later run caught inconsistent visit pricing. After corrections the suite passed 20/20. In the measured run, three Groq calls used 2,635 input and 268 output tokens. At [published rates](https://console.groq.com/docs/model/openai/gpt-oss-120b) of $0.33 and $0.71 per million respectively, that is about $0.00106 for 20 conversations or **$0.000053 per conversation** in this mix. This estimate excludes hosting and can differ from actual billing.

**Two more days.** I would test paraphrases and ambiguous follow-ups, agree on calendar and refund rules with Marta, and add individual staff accounts with MFA, retention controls and handoff resolution. The current login uses one seeded identity. The production deployment still needs a signed-in Vercel account.
