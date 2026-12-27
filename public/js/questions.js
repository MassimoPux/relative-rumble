// The question format, shared by the server, the host page and the question maker.
// One question per line: Question | Answer:points | Answer:points
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Questions = api;
})(typeof self !== 'undefined' ? self : this, function () {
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

  const formatQuestion = (q) => [q.question, ...q.answers.map((a) => `${a.text}:${a.points}`)].join(' | ');

  // Points for the blanks (null) in a list that runs from most to least popular. They share
  // what is left of about 95 people, each getting roughly two thirds of the one before.
  function suggestPoints(points) {
    const blanks = points.filter((p) => !p).length;
    if (!blanks) return suggestPoints(points.map(() => null));
    const left = Math.max(blanks, 95 - points.reduce((n, p) => n + (p || 0), 0));
    const weights = Array.from({ length: blanks }, (_, i) => Math.pow(0.66, i));
    const total = weights.reduce((a, b) => a + b);
    const spare = left - blanks; // everyone gets at least 1
    let k = 0;
    return points.map((p) => p || 1 + Math.floor((spare * weights[k++]) / total));
  }

  return { MAX_ANSWERS, parseQuestions, formatQuestion, suggestPoints };
});
