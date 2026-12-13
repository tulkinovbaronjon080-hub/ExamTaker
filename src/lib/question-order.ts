import { optionOrder } from "./exam-rules";
import { groupsOf, type QuestionSectionKey, type TestContent } from "./test-schema";

/**
 * Each student's own order of the questions (Grammar, Vocabulary and Multiple Choice).
 *
 * Questions change places only inside their group, so every question stays under its instructions. The student
 * sees new numbers (1, 2, 3 … in the new order); answers are still saved and marked under the test's own numbers.
 * Not for Listening and Reading, whose questions follow the recording and the text.
 */
const SHUFFLED: Partial<Record<QuestionSectionKey, string>> = { grammar: "G", vocabulary: "V", mcq: "M" };

type Group = { type: string; title?: string; questions: { n: number }[] };

/** The group's questions in this student's order. A group with a heading is one text or form: it keeps its order. */
export function shuffleGroup<G extends Group>(attemptId: number, prefix: string, group: G): G {
  if (group.title) return group;
  const order = optionOrder(attemptId, `${prefix}${group.questions[0]?.n}:order`, group.questions.length);
  return { ...group, questions: order.map((i) => group.questions[i]) };
}

/** The number shown for each question: the group's own numbers, dealt out again from the top ({ 7: 1, 3: 2 … }). */
function numbersFor(groups: Group[]): Record<number, number> {
  const shown: Record<number, number> = {};
  for (const g of groups) {
    const numbers = g.questions.map((q) => q.n).sort((a, b) => a - b);
    g.questions.forEach((q, i) => (shown[q.n] = numbers[i]));
  }
  return shown;
}

/** The question numbers this student saw in a section, by the test's own number; null when they are the same. */
export function shownNumbers(
  content: TestContent,
  section: QuestionSectionKey,
  attempt: { id: number; shuffleQuestions: boolean | null },
): Record<number, number> | null {
  const prefix = SHUFFLED[section];
  const groups = groupsOf(content, section);
  if (!attempt.shuffleQuestions || !prefix || !groups) return null;
  return numbersFor(groups.map((g) => shuffleGroup(attempt.id, prefix, g)));
}

/** Marked questions with the numbers, and in the order, the student saw them. */
export function asSeen<Q extends { n: number }>(marked: Q[], seen: Record<number, number> | null): Q[] {
  return seen ? marked.map((q) => ({ ...q, n: seen[q.n] ?? q.n })).sort((a, b) => a.n - b.n) : marked;
}
