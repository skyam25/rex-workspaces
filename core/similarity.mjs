// Compare one workspace at a time. Metadata can rule out a pair, never raise its score.
const ignored = new Set(
  ('a an the and or of for in on to at by as with from into is are be been being was were ' +
    'can could would should shall must will may might do does did has have had it its their our ' +
    'we they you your us this these that those which who what when how why all any only each ' +
    'also if then so than more about there here new need needs want using use used make ' +
    'after before within during since last past through per out open get gets receive send ' +
    'requires require required let enable exclusively alone number program successful ' +
    'project product requirements document prd spec draft version plan proposal team meeting notes ' +
    'overview summary background goals goal next steps action items owner status date updated ' +
    'review decisions deck slides presentation tbd todo https http www com').split(' '),
);

// Narrow, inspectable vocabulary for product work. Keep the original words for phrase matches.
const aliases = new Map();
for (const group of [
  'eligibility eligible qualify qualifies qualified qualifying allowed permitted restricted limited',
  'pilot pilots beta trial trials experiment experiments',
  'customer customers user users client clients member members shopper shoppers buyer buyers',
  'subscription subscriptions subscriber subscribers',
  'merchant merchants seller sellers vendor vendors',
  'purchase purchases purchased purchasing buy buys buying bought order orders ordered',
  'payment payments',
  'paid paying',
  'registration register registering registered signup signups',
  'join joins participate participation enroll enrol enrollment',
  'account accounts',
  'business businesses company companies',
  'returning repeat',
  'retention retain retaining',
  'refund refunds reimbursement reimbursements',
  'cancellation cancel cancellations cancelling canceling',
  'notification notifications alert alerts notify notifying notified',
  'save saved saving bookmark bookmarked watchlist',
  'item items products',
  'deal deals offer offers',
  'price prices pricing',
  'discount discounts rebate rebates',
  'reduce reduces reduction reductions decrease decreases lower cut drop drops fall falls',
  'increase increases raise improve improves boost grow growth',
  'launch rollout release',
  'metric metrics kpi kpis',
  'measure measuring track tracking monitor',
  'limit limits cap capped maximum',
  'existing current',
  'first initial',
  'complete completed completing finish finished',
  'day days',
  'week weeks',
  'month months',
]) {
  const words = group.split(' ');
  for (const word of words) aliases.set(word, words[0]);
}

function tokens(text) {
  return text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function conceptsOf(body) {
  const normalized = body
    .replace(/\b(quarterly business review|follow up|table of contents)\b/g, '')
    .replace(/\bmobile (app|application)\b/g, 'mobile')
    .replace(/\breduce friction\b/g, 'simplify')
    .replace(/\b(sign(?:ing)? up|account creation)\b/g, 'registration')
    .replace(/\b(seven|7) days?\b/g, 'week')
    .replace(/\bcheaper\b/g, 'price reduce')
    .replace(/\bunited states\b/g, 'usa')
    .replace(/\bcanadian\b/g, 'canada');
  const concepts = new Set();
  for (const word of normalized.split(' ')) {
    if (word.length < 2 || word.length > 40 || ignored.has(word) || /^\d+$/.test(word)) continue;
    concepts.add(aliases.get(word) ?? word);
  }
  return concepts;
}

function unit(vector) {
  if (!Array.isArray(vector) || vector.length < 2 || vector.length > 4096) return null;
  let squared = 0;
  for (const value of vector) {
    if (!Number.isFinite(value)) return null;
    squared += value * value;
  }
  if (!squared || !Number.isFinite(squared)) return null;
  const norm = Math.sqrt(squared);
  return vector.map((v) => v / norm);
}

function profile(doc) {
  if (!doc?.id || typeof doc.text !== 'string') return null;
  const words = tokens(doc.text.slice(0, 32768)).slice(0, 4096);
  const label = tokens([doc.kind, doc.title].join(' ')).join(' ');
  const metadata = new Set(tokens([label, doc.scope].join(' ')));
  const concepts = conceptsOf(words.join(' '));
  if (concepts.size < 3 || words.every((w) => metadata.has(w) || ignored.has(w))) return null;

  const phrases = new Set();
  for (let i = 2; i < words.length; i++) {
    phrases.add(words[i - 2] + ' ' + words[i - 1] + ' ' + words[i]);
  }
  const deck = /\b(decks?|slides?|presentations?|keynote|pptx?)\b/.test(label);
  return {
    id: doc.id,
    from: doc.from,
    deck,
    prd: !deck && /\b(prds?|product requirements?|specifications?|spec)\b/.test(label),
    concepts,
    phrases,
    vector: unit(doc.vector),
  };
}

function linked(doc, id) {
  return Array.isArray(doc.from) ? doc.from.includes(id) : doc.from === id;
}

function shared(a, b) {
  if (a.size > b.size) return shared(b, a);
  let count = 0;
  const examples = [];
  for (const term of a) {
    if (!b.has(term)) continue;
    count++;
    if (examples.length < 4) examples.push(term);
  }
  // Sørensen–Dice measures how much of both sets is shared, independent of repetition.
  return { count, examples, dice: (2 * count) / (a.size + b.size) };
}

function compare(a, b) {
  if (linked(a, b.id) || linked(b, a.id) || (a.deck && b.prd) || (b.deck && a.prd))
    return null;

  const terms = shared(a.concepts, b.concepts);
  const evidence = terms.count ? 'Shared concepts include ' + terms.examples.join(', ') + '.' : '';
  let score = 0;
  let reason;
  if (terms.count >= 3) {
    const phrases = shared(a.phrases, b.phrases);
    if (phrases.dice >= 0.55 && (phrases.count >= 3 || phrases.dice === 1)) {
      score = 0.8 + 0.2 * phrases.dice;
      reason = 'Similar wording (' + Math.round(phrases.dice * 100) + '% phrase overlap). ' + evidence;
    } else if (terms.dice >= (terms.count >= 4 ? 0.48 : 0.65)) {
      score = 0.5 + 0.35 * terms.dice;
      reason = evidence;
    }
  }

  if (a.vector && b.vector && a.vector.length === b.vector.length) {
    const cosine = Math.min(1, a.vector.reduce((sum, v, i) => sum + v * b.vector[i], 0));
    const supported = terms.count >= 2 && terms.dice >= 0.25;
    if (cosine >= (supported ? 0.8 : 0.9)) {
      score = Math.max(score, cosine);
      reason = [reason || evidence, 'Local text embedding cosine ' + cosine.toFixed(2) + '.']
        .filter(Boolean).join(' ');
    }
  }
  if (!score) return null;
  return { left: a.id, right: b.id, reason, score: Number(score.toFixed(3)) };
}

export function findOverlaps(docs, limit = 10) {
  const unique = new Map();
  for (const doc of docs.slice(0, 60)) {
    const source = profile(doc);
    if (source && !unique.has(source.id)) unique.set(source.id, source);
  }
  const sources = [...unique.values()];
  const matches = [];
  for (let i = 0; i < sources.length; i++) {
    for (let j = i + 1; j < sources.length; j++) {
      const match = compare(sources[i], sources[j]);
      if (match) matches.push(match);
    }
  }
  return matches.sort((a, b) => b.score - a.score).slice(0, limit);
}
