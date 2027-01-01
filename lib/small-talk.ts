// Route purely conversational messages without forcing a template or a document lookup.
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

export function isSmallTalk(text: string) {
  const words = text
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\s]/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
  if (!words) return /👋/u.test(text);
  const thanked = /\b(?:thank\w*|thanx|thnx|thx|tnx|tysm|ty|cheers|appreciated?|grateful)\b/.test(words);
  if (
    /\b(?:bye+|goodbye|good night|see you|take care|thats all|all good|nothing else|im done|have a (?:\w+ )?(?:day|night|evening|weekend))\b/.test(
      words,
    ) &&
    only(words, [polite, thanks, goodbyes].join(" "))
  )
    return true;
  // "No thanks" answers a question, so the chat handles it.
  if (thanked && !/^no\b/.test(words) && only(words, [polite, thanks, "hi hello hey"].join(" "))) return true;
  if (
    /\bhow (?:are|r) (?:you|u)\b|\bhows it going\b/.test(words) &&
    only(words, polite + " hows " + greetings)
  )
    return true;
  if (
    (greeting.test(text.trim()) || /^(?:yo|sup|whats up)\b/.test(words)) &&
    only(words, polite + " " + greetings)
  )
    return true;
  const rest = text.trim().replace(greeting, "") === text.trim() ? words : words.replace(/^\S+ ?/, "");
  return (
    /^(?:what can you do|who are you)$/.test(rest) ||
    (/\b(?:help|assistance)\b/.test(rest) && only(rest, [polite, requests].join(" ")))
  );
}

/** A plain "ok" or "great". It ends a topic unless we just asked something. */
export const acknowledges = (text: string) =>
  /^(?:ok(?:ay)?|k|great|good|nice|perfect|awesome|cool|excellent|alright|all right|got it|i see|understood|sounds good)(?:[, ]+(?:great|good|perfect|cool|got it|then))*[.! 👍]*$/iu.test(
    text.trim(),
  );
