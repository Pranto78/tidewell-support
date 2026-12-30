import { topics } from "./knowledge";

// Only offer reviewed quick replies until the model and staff queue are connected.
export function answerQuestion(message: string) {
  const topic = topics.find(({ question }) => question === message.trim());
  if (!topic) return null;
  return { reply: topic.answer, source: topic.source };
}
