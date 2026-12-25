// Parses questions.txt. One question per line: Question | Answer:points | Answer:points
const MAX_ANSWERS = 8; // what fits on the board

function parseQuestions(text) {
  const questions = [];
  const problems = [];
  const seen = new Set();
  text.replace(/^\uFEFF/, '').split(/\r?\n/).forEach((line, i) => {
    if (!line.trim() || line.trim().startsWith('#')) return;
    const bad = (why) => problems.push(`line ${i + 1} skipped: ${why}`);
    const [question, ...parts] = line.split('|').map((p) => p.trim());
    const answers = [];
    for (const part of parts.filter(Boolean)) {
      const m = /^(.+?)\s*:\s*(\d+)$/.exec(part);
      if (!m || !Number(m[2])) return bad(`"${part}" should look like Answer:25`);
      answers.push({ text: m[1], points: Number(m[2]) });
    }
    if (!question) return bad('no question');
    if (answers.length < 2 || answers.length > MAX_ANSWERS) return bad(`needs 2 to ${MAX_ANSWERS} answers, has ${answers.length}`);
    if (seen.has(question.toLowerCase())) return bad('same question twice');
    seen.add(question.toLowerCase());
    answers.sort((a, b) => b.points - a.points);
    questions.push({ id: question, question, answers });
  });
  return { questions, problems };
}

module.exports = { parseQuestions };
