// The question maker. Questions are kept on this device under rr_mine; the host page on
// the same device adds them to the game.
(function () {
  const Q = window.Questions;
  const $ = (id) => document.getElementById(id);
  const LS = { mine: 'rr_mine', draft: 'rr_draft' };
  // the same page is also published on its own, away from the game
  const onSite = !document.documentElement.hasAttribute('data-standalone');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // | separates answers in the saved format
  const tidy = (s) => s.replace(/\|/g, '/').replace(/\s+/g, ' ').trim();

  let savesWork = true;
  function load(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }
  function save(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch { savesWork = false; } }

  const blank = () => ({ question: '', answers: [1, 2, 3, 4].map(() => ({ text: '', points: null })), editing: null });
  let mine = load(LS.mine) || [];
  let draft = load(LS.draft) || blank(); // editing: id of the saved question being changed

  const sum = () => draft.answers.reduce((n, a) => n + (a.points || 0), 0);

  // ---- the editor ----
  function drawAnswers() {
    $('answers').innerHTML = draft.answers.map((a, i) => `<div class="answer"><span class="rank">${i + 1}</span>
      <input class="text" id="text${i}" data-i="${i}" maxlength="32" aria-label="Answer ${i + 1}" placeholder="Answer" value="${esc(a.text)}">
      <button class="drop" data-a="drop" data-i="${i}" aria-label="Remove answer ${i + 1}" ${draft.answers.length <= 2 ? 'disabled' : ''}>×</button>
      <div class="points"><div class="bar"><i id="bar${i}"></i></div>
        <div class="pill"><button data-a="step" data-i="${i}" data-by="-1" aria-label="One point less">−</button>
          <input class="num" id="num${i}" data-i="${i}" inputmode="numeric" maxlength="3" aria-label="Points for answer ${i + 1}" placeholder="0" value="${a.points || ''}">
          <button data-a="step" data-i="${i}" data-by="1" aria-label="One point more">+</button></div></div></div>`).join('');
    drawTotals();
  }
  function drawTotals() {
    const n = sum();
    draft.answers.forEach((a, i) => { $(`bar${i}`).style.width = `${Math.min(100, a.points || 0)}%`; });
    $('total').className = `total${n > 100 ? ' over' : ''}`;
    $('total').querySelector('span').textContent = n > 100 ? `${n} points: that's ${n - 100} too many` : `${n} of 100 points`;
    $('total').querySelector('i').style.width = `${Math.min(100, n)}%`;
    $('add').disabled = draft.answers.length >= Q.MAX_ANSWERS;
    save(LS.draft, draft);
  }
  function drawEditor() {
    $('question').value = draft.question;
    $('editing').textContent = draft.editing ? 'Edit question' : 'New question';
    $('save').textContent = draft.check ? 'Save and go to the next one' : draft.editing ? 'Save changes' : 'Save question';
    $('clear').textContent = draft.editing ? 'Cancel editing' : 'Clear';
    $('start').hidden = !!draft.check;
    $('skip').hidden = !draft.check || mine.filter((q) => q.check).length < 2;
    $('problem').textContent = '';
    drawAnswers();
  }

  // the finished question, or a message saying what is missing
  function check() {
    const question = tidy(draft.question).replace(/^#+\s*/, ''); // a line starting with # is a note
    const answers = draft.answers.map((a) => ({ text: tidy(a.text), points: a.points || 0 })).filter((a) => a.text || a.points);
    if (!question) return 'Write a question first.';
    if (answers.some((a) => !a.text)) return 'One answer has points but no words.';
    if (answers.length < 2) return 'Add at least two answers.';
    const none = answers.find((a) => !a.points);
    if (none) return `Give "${none.text}" some points.`;
    if (new Set(answers.map((a) => a.text.toLowerCase())).size < answers.length) return 'The same answer is there twice.';
    const n = answers.reduce((t, a) => t + a.points, 0);
    if (n > 100) return `Take off ${n - 100} points. They can't add up to more than 100.`;
    if (mine.some((q) => q.id !== draft.editing && q.id.toLowerCase() === question.toLowerCase())) return 'You already have that question.';
    return { id: question, question, answers: answers.sort((a, b) => b.points - a.points) };
  }

  // ---- saved questions ----
  function drawList() {
    $('count').textContent = mine.length ? `My questions (${mine.length})` : 'My questions';
    $('copy').disabled = !mine.length;
    // questions that came with made-up points are marked until someone has saved them
    const todo = mine.filter((q) => q.check).length, open = mine.length <= 4 ? 'open' : '';
    $('todo').hidden = !todo;
    $('todo').querySelector('span').textContent = `${todo} ${todo === 1 ? 'question has' : 'questions have'} starting points for you to check.`;
    $('list').innerHTML = mine.length ? mine.map((q, i) => `<details class="sheet saved" ${open}><summary><span>${esc(q.question)}</span>${q.check ? '<em>To check</em>' : ''}</summary>
      <ol>${q.answers.map((a) => `<li><span>${esc(a.text)}</span><b>${a.points}</b></li>`).join('')}</ol>
      <div class="tools"><button class="quiet" data-a="edit" data-i="${i}">Edit</button><button class="quiet" data-a="remove" data-i="${i}">Delete</button></div></details>`).join('')
      : '<p class="note empty">Nothing saved yet. Questions you save will be listed here.</p>';
  }
  function setMine(next) {
    mine = next;
    save(LS.mine, mine);
    drawList();
    if (!savesWork) toast("This browser isn't saving. Copy your questions before you leave");
  }

  let toastTimer;
  function toast(msg) {
    $('toast').textContent = msg;
    $('toast').className = 'show';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').className = ''; }, 2600);
  }

  // the next question after `at` that still has its starting points, going round to the top
  function nextToCheck(at) {
    const after = mine.findIndex((q, i) => i > at && q.check);
    return after >= 0 ? after : mine.findIndex((q, i) => i !== at && q.check);
  }

  const A = {
    add() { draft.answers.push({ text: '', points: null }); drawAnswers(); $(`text${draft.answers.length - 1}`).focus(); },
    drop(i) { draft.answers.splice(i, 1); drawAnswers(); },
    step(i, by) {
      const a = draft.answers[i];
      a.points = Math.max(0, Math.min(100, (a.points || 0) + by)) || null;
      $(`num${i}`).value = a.points || '';
      drawTotals();
    },
    suggest() {
      const named = draft.answers.filter((a) => a.text.trim());
      if (named.length < 2) { $('problem').textContent = 'Write at least two answers first.'; return; }
      const points = Q.suggestPoints(named.map((a) => a.points));
      named.forEach((a, i) => { a.points = points[i]; });
      $('problem').textContent = '';
      drawAnswers();
    },
    save() {
      const q = check();
      if (typeof q === 'string') { $('problem').textContent = q; return; }
      const at = mine.findIndex((x) => x.id === draft.editing);
      setMine(at >= 0 ? mine.map((x, i) => (i === at ? q : x)) : [q, ...mine]);
      const next = draft.check ? nextToCheck(at) : -1, left = mine.filter((x) => x.check).length;
      if (next >= 0) return A.edit(next, 0, null, `Saved. ${left} to go`);
      const last = draft.check;
      draft = blank();
      drawEditor();
      if (savesWork) toast(last ? 'Saved. That was the last one' : 'Saved');
      window.scrollTo(0, 0);
    },
    clear() { draft = blank(); drawEditor(); },
    check() { A.edit(nextToCheck(-1)); },
    skip() { A.edit(nextToCheck(mine.findIndex((x) => x.id === draft.editing))); },
    edit(i, by, b, note) {
      const q = mine[i];
      draft = { question: q.question, answers: q.answers.map((a) => ({ ...a })), editing: q.id, check: !!q.check };
      drawEditor();
      if (note && savesWork) toast(note);
      window.scrollTo(0, 0);
    },
    remove(i, by, b) {
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Tap again to delete'; b.classList.add('warn'); return; }
      if (draft.editing === mine[i].id) { draft.editing = null; draft.check = false; }
      setMine(mine.filter((_, k) => k !== i));
      drawEditor();
    },
    copy() {
      const text = mine.map(Q.formatQuestion).join('\n');
      const byHand = () => { $('paste').value = text; $('paste').select(); toast('Copy the text from the box'); };
      if (!navigator.clipboard) return byHand();
      navigator.clipboard.writeText(text).then(() => toast(`Copied ${mine.length} question${mine.length === 1 ? '' : 's'}`), byHand);
    },
    import() {
      const { questions, problems } = Q.parseQuestions($('paste').value);
      const have = new Set(mine.map((q) => q.id.toLowerCase()));
      const fresh = questions.filter((q) => !have.has(q.id.toLowerCase()));
      const over = fresh.filter((q) => q.answers.reduce((n, a) => n + a.points, 0) > 100);
      const good = fresh.filter((q) => !over.includes(q));
      const notes = [`Added ${good.length}.`];
      if (fresh.length < questions.length) notes.push(`${questions.length - fresh.length} already here.`);
      over.forEach((q) => notes.push(`"${q.question}" adds up to more than 100.`));
      problems.forEach((p) => notes.push(`${p[0].toUpperCase()}${p.slice(1)}.`));
      if (good.length) setMine([...good, ...mine]);
      if (good.length && !problems.length && !over.length) $('paste').value = '';
      $('imported').textContent = notes.join(' ');
    },
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-a]');
    if (b && !b.disabled) A[b.dataset.a](Number(b.dataset.i), Number(b.dataset.by), b);
  });
  document.addEventListener('input', (e) => {
    const t = e.target, a = draft.answers[t.dataset.i];
    if (t.id === 'question') { draft.question = t.value; save(LS.draft, draft); }
    if (!a) return;
    if (t.className === 'text') { a.text = t.value; save(LS.draft, draft); }
    if (t.className === 'num') {
      t.value = t.value.replace(/\D/g, '');
      a.points = Number(t.value) || null;
      drawTotals();
    }
  });

  $('host').hidden = !onSite;
  $('where').textContent = onSite
    ? 'Your questions are saved on this device, and the host page here uses them. To host from another device, copy them and paste them into this page there.'
    : "Your questions are saved in this browser only. To play them, tap Copy, then open /questions on your game's site and paste them there.";
  // Ready-made questions, on the standalone copy only, in batches. rr_starters counts the
  // batches already added, so one that has been deleted or reworded doesn't come back.
  const batches = window.STARTERS || [], added = load('rr_starters') || 0;
  if (added < batches.length) {
    const have = new Set(mine.map((q) => q.id.toLowerCase()));
    mine = mine.concat(Q.parseQuestions(batches.slice(added).join('\n')).questions.filter((q) => !have.has(q.id.toLowerCase())).map((q) => ({ ...q, check: true })));
    save(LS.mine, mine);
    save('rr_starters', batches.length);
  }
  drawEditor();
  drawList();
})();
