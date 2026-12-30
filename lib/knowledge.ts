// Reviewed public answers for the starter UI. Keep raw client files off the web.
export const topics = [
  {
    question: "How much is a visit?",
    source: "pricing/price-list-march-2026.md",
    answer:
      "A diagnostic visit costs $79. We waive that fee if you approve the repair during the visit. Travel to Zone B adds $25.",
  },
  {
    question: "Do you cover my area?",
    source: "company/service-areas.md",
    answer:
      "We cover Harlow Bay Central, Eastgate and Marlow Heights without a travel fee. Pinecrest, Old Harbor and Fenwick are in Zone B, with a $25 travel fee.",
  },
  {
    question: "What does the warranty cover?",
    source: "policies/warranty-policy.md",
    answer:
      "We cover labour for 90 days and parts we install for 12 months. If the same fault returns and qualifies for warranty service, the visit has no diagnostic or travel fee.",
  },
  {
    question: "When can I call?",
    source: "company/about-tidewell.md",
    answer:
      "Our office is open Monday to Friday, 8 am to 6 pm, and Saturday, 9 am to 2 pm. We’re closed on Sundays and holidays.",
  },
] as const;
