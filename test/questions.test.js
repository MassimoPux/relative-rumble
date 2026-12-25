const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { parseQuestions } = require('../lib/questions');

test('reads questions, sorts answers, and reports bad lines', () => {
  const r = parseQuestions('# note\n\nQ one | Low:5 | Time: 9:30 : 40\r\nQ two | Only:10\nQ three | A:1 | B\nQ ONE | A:1 | B:2');
  assert.deepEqual(r.questions, [{ id: 'Q one', question: 'Q one', answers: [{ text: 'Time: 9:30', points: 40 }, { text: 'Low', points: 5 }] }]);
  assert.equal(r.problems.length, 3);
});

test('questions.txt is all usable and no board adds up to more than 100', () => {
  const r = parseQuestions(fs.readFileSync(path.join(__dirname, '../questions.txt'), 'utf8'));
  assert.deepEqual(r.problems, []);
  assert.ok(r.questions.length >= 3);
  for (const q of r.questions) assert.ok(q.answers.reduce((n, a) => n + a.points, 0) <= 100, q.question);
});
