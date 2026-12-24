function el(tag, name = '', text) {
  const node = document.createElement(tag);
  if (name) node.className = 'rv-' + name;
  if (text != null) node.textContent = text;
  return node;
}

function button(label, click, name = 'button') {
  const node = el('button', name, label);
  node.type = 'button';
  node.addEventListener('click', click);
  return node;
}

function field(value, label, placeholder, limit, input) {
  const box = el('textarea', 'field');
  box.value = value;
  box.maxLength = limit;
  box.placeholder = placeholder;
  box.setAttribute('aria-label', label);
  box.addEventListener('input', () => input(box.value));
  return box;
}

function drawDocument(main, rail, review, editing, changed, toast) {
  const article = el('div', 'reading');
  article.setAttribute('role', 'article');
  const comments = el('section', 'pins');
  const count = el('h3');
  const hint = el('p', 'muted', 'Select a line in the document to leave a comment.');
  const thread = el('div');
  comments.append(count, hint, thread);
  rail.append(comments);
  main.append(article);
  const lines = review.source.split('\n');
  const rows = [];
  let active;
  function highlight(n) {
    active?.classList.remove('rv-selected');
    active = rows[n - 1];
    active.classList.add('rv-selected');
  }
  function refreshPins() {
    count.textContent = 'Comments (' + review.comments.length + ')';
    hint.hidden = review.comments.length > 0 || !editing;
    const marked = new Set(review.comments.map((c) => c.line));
    rows.forEach((row, i) => row.classList.toggle('rv-marked', marked.has(i + 1)));
  }
  function addCard(comment) {
    const card = el('div', 'card');
    const bar = el('div', 'row');
    const n = comment.line;
    const jump = button(
      'Line ' + n,
      () => {
        highlight(n);
        active.scrollIntoView({ block: 'center' });
      },
      'jump',
    );
    bar.append(jump);
    card.append(bar);
    thread.append(card);
    if (!editing) {
      card.append(el('p', 'copy', comment.text));
      return;
    }
    const box = field(comment.text, 'Comment on line ' + n, 'Leave feedback…', 3000, (value) => {
      comment.text = value;
      changed();
    });
    box.rows = 3;
    box.onfocus = () => highlight(n);
    const remove = button(
      'Remove',
      () => {
        review.comments.splice(review.comments.indexOf(comment), 1);
        card.remove();
        active?.classList.remove('rv-selected');
        refreshPins();
        changed();
      },
      'remove',
    );
    bar.append(remove);
    card.append(box);
    return box;
  }
  function pin(n) {
    if (review.comments.length >= 150) return toast('A document can have up to 150 comments.');
    const comment = { id: crypto.randomUUID(), line: n, text: '' };
    review.comments.push(comment);
    const box = addCard(comment);
    refreshPins();
    box.focus({ preventScroll: true });
    box.scrollIntoView({ block: 'nearest' });
  }
  const md = /\.(md|markdown|mdx)$/i.test(review.path);
  let fence = false;
  const fragment = document.createDocumentFragment();
  for (const [i, line] of lines.entries()) {
    const n = i + 1;
    const row = el('div', 'line');
    const number = editing ? button(String(n), () => pin(n), 'num') : el('span', 'num', n);
    number.title = editing ? 'Add comment on line ' + n : 'Line ' + n;
    if (editing) number.setAttribute('aria-label', number.title);
    let label = line;
    // Preserve line numbers and literal untrusted content, including raw HTML.
    if (md && /^\s*(?:\x60{3}|~~~)/.test(line)) {
      fence = !fence;
      row.classList.add('rv-fence');
    } else if (!md || fence) {
      row.classList.add('rv-code');
    } else if (/^#{1,6}\s/.test(line)) {
      row.classList.add(line.startsWith('# ') ? 'rv-heading' : 'rv-subheading');
      label = line.replace(/^#{1,6}\s+/, '');
    } else if (/^>\s/.test(line)) {
      row.classList.add('rv-quote');
      label = line.slice(2);
    } else {
      label = line.replace(/^(\s*)[-*]\s+/, '$1•  ');
    }
    const content = el('span', 'line-text', label || '\u00a0');
    if (editing)
      content.onclick = () => {
        if (window.getSelection()?.isCollapsed) pin(n);
      };
    row.append(number, content);
    fragment.append(row);
    rows.push(row);
  }
  article.append(fragment);
  review.comments.forEach(addCard);
  refreshPins();
}

function drawSketch(main, review, editing, changed, toast) {
  const area = el('div', 'drawing');
  const tools = el('div', 'tools');
  const drawing = el('canvas', 'canvas');
  drawing.width = 1920;
  drawing.height = 1200;
  drawing.setAttribute('aria-label', 'Sketch canvas');
  const context = drawing.getContext('2d');
  context.scale(2, 2);
  context.lineCap = context.lineJoin = 'round';
  context.lineWidth = 3.5;
  const colors = { Charcoal: '#22352e', Green: '#22664b', Blue: '#3968c2', Coral: '#c35339' };
  let color = colors.Charcoal;
  const strokes = review.strokes;
  const removed = [];
  let pointer;
  let pointCount = strokes.reduce((n, s) => n + s.points.length, 0);
  const undo = button('↶ Undo', () => {
    const stroke = strokes.pop();
    removed.push(stroke);
    pointCount -= stroke.points.length;
    redraw();
    changed();
  });
  const redo = button('↷ Redo', () => {
    const stroke = removed.pop();
    strokes.push(stroke);
    pointCount += stroke.points.length;
    redraw();
    changed();
  });
  function segment(stroke, i) {
    const [x, y] = stroke.points[i];
    context.beginPath();
    if (i === 0) {
      context.fillStyle = stroke.color;
      context.arc(x, y, 1.75, 0, 2 * Math.PI);
      context.fill();
    } else {
      context.strokeStyle = stroke.color;
      context.moveTo(...stroke.points[i - 1]);
      context.lineTo(x, y);
      context.stroke();
    }
  }
  function controls() {
    undo.disabled = pointer != null || !strokes.length;
    redo.disabled = pointer != null || !removed.length;
  }
  function redraw() {
    context.clearRect(0, 0, 960, 600);
    for (const s of strokes) s.points.forEach((_, i) => segment(s, i));
    controls();
  }
  redraw();
  if (editing) {
    for (const [name, value] of Object.entries(colors)) {
      const swatch = button(
        '',
        () => {
          color = value;
          for (const node of tools.querySelectorAll('.rv-swatch'))
            node.setAttribute('aria-pressed', String(node === swatch));
        },
        'swatch',
      );
      swatch.setAttribute('aria-pressed', String(color === value));
      swatch.setAttribute('aria-label', name + ' pen');
      swatch.style.backgroundColor = value;
      tools.append(swatch);
    }
    tools.append(el('span', 'grow'), undo, redo);
    drawing.classList.add('rv-editable');
    function append(e) {
      if (e.pointerId !== pointer || pointCount >= 25000) return;
      const rect = drawing.getBoundingClientRect();
      const p = [
        Math.round((960 * (e.clientX - rect.left)) / rect.width),
        Math.round((600 * (e.clientY - rect.top)) / rect.height),
      ];
      if (p[0] < 0 || p[0] > 960 || p[1] < 0 || p[1] > 600) return;
      const stroke = strokes.at(-1);
      const prev = stroke.points.at(-1);
      if (prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) < 2) return;
      stroke.points.push(p);
      segment(stroke, stroke.points.length - 1);
      pointCount++;
      if (pointCount === 25000) toast('Sketch full. Undo a stroke or start a new sketch.');
    }
    drawing.onpointerdown = (e) => {
      if (pointer != null || e.button !== 0) return;
      if (strokes.length >= 500 || pointCount >= 25000)
        return toast('Sketch full. Undo a stroke or start a new sketch.');
      pointer = e.pointerId;
      drawing.setPointerCapture(pointer);
      removed.length = 0;
      strokes.push({ color, points: [] });
      append(e);
      controls();
    };
    drawing.onpointermove = append;
    drawing.onlostpointercapture = (e) => {
      if (pointer !== e.pointerId) return;
      pointer = undefined;
      if (!strokes.at(-1).points.length) strokes.pop();
      controls();
      changed();
    };
  }
  tools.append(
    button('Save PNG', () => {
      const copy = drawing.cloneNode();
      const ctx = copy.getContext('2d');
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, copy.width, copy.height);
      ctx.drawImage(drawing, 0, 0);
      copy.toBlob((blob) => {
        const link = el('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'sketch.png';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      });
    }),
  );
  area.append(tools, drawing);
  main.append(area);
}

export function renderReview(root, initial, ctx) {
  const review = structuredClone(initial);
  const editing = review.status === 'draft';
  const layout = el('div', 'layout');
  const header = el('div', 'head');
  const main = el('div', 'main');
  const rail = el('div', 'rail');
  rail.setAttribute('role', 'complementary');
  const body = el('div', 'body');
  const status = el('span', 'state', editing ? 'Draft' : review.status === 'ready' ? 'Ready' : 'Pasted');
  status.setAttribute('role', 'status');
  const error = el('div', 'error');
  error.setAttribute('role', 'alert');
  const title = el('strong', 'title', review.title);
  title.title = review.path || review.title;

  let timer;
  let chain = Promise.resolve();
  let version = 0;
  let saved = 0;
  let closing = false;
  function warn(event) {
    if (version === saved || !layout.isConnected) return;
    event.preventDefault();
    event.returnValue = true;
  }
  function changed() {
    window.addEventListener('beforeunload', warn);
    version++;
    status.textContent = 'Editing';
    clearTimeout(timer);
    timer = setTimeout(() => submit('review.save'), 650);
  }

  // Serialize in-flight writes so the second edit uses the first response's revision.
  function submit(action, leave = false) {
    if (closing) return;
    const redraw = action !== 'review.save';
    const currentVersion = version;
    clearTimeout(timer);
    const payload = { id: review.id };
    if (editing) {
      payload.notes = review.notes;
      if (review.type === 'review')
        payload.comments = structuredClone(review.comments.filter((c) => c.text.trim()));
      if (review.type === 'sketch') payload.strokes = structuredClone(review.strokes);
    }
    if (leave || redraw) closing = layout.inert = true;
    chain = chain
      .then(async () => {
        error.textContent = '';
        if (!leave || saved !== currentVersion) {
          status.textContent = action === 'review.send' ? 'Checking agent…' : 'Saving…';
          const next = await ctx.act(action, { ...payload, revision: review.revision });
          const item = next.reviews.find((r) => r.id === review.id);
          review.revision = item.revision;
          saved = currentVersion;
          if (saved === version) window.removeEventListener('beforeunload', warn);
          status.textContent = version === saved ? 'Saved' : 'Editing';
        }
        if (!layout.isConnected) return;
        if (leave) ctx.back();
        else if (redraw) {
          if (action === 'review.send') ctx.toast('Draft pasted. Review it in Rex and press Return.');
          ctx.refresh();
        }
      })
      .catch((err) => {
        if (!layout.isConnected) {
          window.removeEventListener('beforeunload', warn);
          ctx.toast('Review could not be saved. ' + err.message);
          return;
        }
        error.textContent = err.message;
        status.textContent = editing ? 'Draft' : 'Ready';
        closing = layout.inert = false;
      });
    return chain;
  }

  const back = button('← Back', () => (editing ? submit('review.save', true) : ctx.back()), 'back');
  header.append(back, title, el('span', 'grow'), status);
  if (editing) {
    layout.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        submit('review.save');
      }
    });
    header.append(
      button('Save draft', () => submit('review.save')),
      button('Done', () => submit('review.finish'), 'primary'),
    );
  } else if (review.status === 'ready') {
    header.append(button('Edit', () => submit('review.reopen')));
  }
  if (review.type === 'review') drawDocument(main, rail, review, editing, changed, ctx.toast);
  if (review.type === 'sketch') drawSketch(main, review, editing, changed, ctx.toast);
  const notes = field(
    review.notes,
    review.type === 'ask' ? 'Answer' : 'Notes',
    review.type === 'ask' ? 'Type your answer…' : 'Add context or next steps…',
    16000,
    (value) => {
      review.notes = value;
      changed();
    },
  );
  notes.rows = 6;
  if (review.type === 'ask') {
    const prompt = el('div', 'prompt');
    prompt.append(el('span', 'label', 'Question'), el('h2', 'copy', review.question));
    if (editing) prompt.append(notes);
    else prompt.append(el('span', 'label', 'Answer'), el('p', 'copy', review.notes));
    main.append(prompt);
  } else if (editing) {
    rail.append(el('h3', '', 'Notes'), notes);
  }
  if (editing) {
    rail.append(el('p', 'muted', 'Done prepares a draft. You can check it before sharing.'));
  } else {
    const feedback = field(review.feedback, 'Feedback', '', 1000000, () => {});
    feedback.rows = 10;
    feedback.readOnly = true;
    const copy = button('Copy feedback', async () => {
      try {
        await navigator.clipboard.writeText(review.feedback);
        ctx.toast('Feedback copied.');
      } catch {
        feedback.focus();
        feedback.select();
        ctx.toast('Press ⌘C or Ctrl+C to copy the selected feedback.');
      }
    });
    rail.append(el('h3', '', 'Feedback'), feedback, copy);
    if (review.status === 'ready' && review.agentId) {
      const target = [review.recipient?.tool, review.recipient?.blockId].filter(Boolean).join(' · ');
      const tooLong = new TextEncoder().encode(review.feedback).length > 64000;
      if (tooLong)
        rail.append(el('p', 'muted', 'This draft exceeds the Rex paste limit. Copy feedback above.'));
      else
        rail.append(
          el(
            'p',
            'muted',
            'Paste into ' +
              (target || 'the original agent') +
              '. Rex receives one line with ↵ at line breaks. Check the draft there and press Return.',
          ),
          button('Paste draft', () => submit('review.send'), 'primary'),
        );
    }
    if (review.status === 'pasted')
      rail.append(el('p', 'muted', 'Review the draft in Rex and press Return.'));
  }
  body.append(main, rail);
  layout.append(header, error, body);
  root.classList.add('review-page');
  root.replaceChildren(layout);
}
