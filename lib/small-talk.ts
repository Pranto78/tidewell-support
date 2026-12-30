import { buttons, menu } from "./choices";

// A message is small talk only when nothing is left after its polite words. "Thanks, how much is a visit?" is not.
const only = (text: string, words: string) => {
  const allowed = new Set(words.split(" "));
  return text.split(" ").every((word) => allowed.has(word));
};
const polite =
  "a an the so very much lot lots many for your you u this that it all of and i im am really ok okay great good nice perfect awesome wonderful amazing cool excellent brilliant got again now then alright well anyway anyways understood sure sounds fine to too dear sir madam maam mate bro friend team tidewell everyone guys there please";
const thanks =
  "thank thanks thankyou thankx thanx thnx thx tnx tysm ty cheers appreciate appreciated grateful help helping helped helpful support service time answer answers info information quick fast reply assistance kind";
const greetings =
  "hi hii hiii hello helo hellow hellooo hey heyy hiya yo greetings morning afternoon evening day hola namaste salam salaam assalamualaikum assalamu alaikum how are r doing is going it today been whats up sup nice meet";
const goodbyes =
  "bye byee goodbye see later soon take care have day night evening weekend one no thats nothing else done day";
const requests = "can could would you help me need some want assistance with something what who are do";

export const greeting =
  /^(?:hi+|he+l+o+w?|hey+|hiya|greetings|hola|namaste|good (?:morning|afternoon|evening|day)|(?:as)?salaa?mu?(?: ?u?alaikum)?|👋)(?=$|[\s,.!?👋])/iu;

export function smallTalk(text: string) {
  const words = text
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\s]/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
  if (!words) return /👋/u.test(text) ? welcome : undefined;
  const thanked = /\b(?:thank\w*|thanx|thnx|thx|tnx|tysm|ty|cheers|appreciated?|grateful)\b/.test(words);
  if (
    /\b(?:bye+|goodbye|good night|see you|take care|thats all|all good|nothing else|im done|have a (?:\w+ )?(?:day|night|evening|weekend))\b/.test(
      words,
    ) &&
    only(words, [polite, thanks, goodbyes].join(" "))
  )
    return (thanked ? "You’re welcome!" : "Thanks for stopping by.") + " Have a good day!";
  // "No thanks" answers a question, so the chat handles it.
  if (thanked && !/^no\b/.test(words) && only(words, [polite, thanks, "hi hello hey"].join(" ")))
    return (
      "You’re welcome! Is there anything else I can help with?" +
      buttons(["Book a repair", "Order status", "That’s all"])
    );
  if (
    /\bhow (?:are|r) (?:you|u)\b|\bhows it going\b/.test(words) &&
    only(words, polite + " hows " + greetings)
  )
    return "Hi! I’m here and ready to help. What can I do for you today?" + menu;
  if (
    (greeting.test(text.trim()) || /^(?:yo|sup|whats up)\b/.test(words)) &&
    only(words, polite + " " + greetings)
  )
    return welcome;
  const rest = text.trim().replace(greeting, "") === text.trim() ? words : words.replace(/^\S+ ?/, "");
  if (
    /^(?:what can you do|who are you)$/.test(rest) ||
    (/\b(?:help|assistance)\b/.test(rest) && only(rest, [polite, requests].join(" ")))
  )
    return "I’m Tidewell’s AI assistant. What would you like to do?" + menu;
}

const welcome = "Hi! Welcome to Tidewell Appliance Repair. How can I help you today?" + menu;

/** A plain "ok" or "great". It ends a topic unless we just asked something. */
export const acknowledges = (text: string) =>
  /^(?:ok(?:ay)?|k|great|good|nice|perfect|awesome|cool|excellent|alright|all right|got it|i see|understood|sounds good)(?:[, ]+(?:great|good|perfect|cool|got it|then))*[.! 👍]*$/iu.test(
    text.trim(),
  );
