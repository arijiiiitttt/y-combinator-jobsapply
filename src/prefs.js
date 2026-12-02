export const DEFAULT_PREFS = {
  categories: ['engineering'],
  remote: 'only', // only | any | hybrid-ok
  locations: [],  // extra accepted places when remote isn't "only"
  roles: [],      // keywords in the title you want, e.g. backend, founding, ml
  avoid: [],      // keywords to reject, e.g. intern, manager
  minYears: 0,    // your experience range
  maxYears: null,
  yearsExperience: null,
  keywords: [],   // bonus keywords (stack, domains)
};

export const CATEGORIES = ['engineering', 'design', 'product', 'sales', 'marketing', 'operations', 'science', 'other'];

export const getPrefs = (data) => ({ ...DEFAULT_PREFS, ...(data.prefs || {}) });

const has = (text, kw) => text.toLowerCase().includes(kw.toLowerCase());

// Returns { ok, score (0-100), reasons[] }. `ok` false = violates a hard preference.
export function fit(job, p) {
  const reasons = [];
  let ok = true;
  let score = 50;
  const title = job.title || '';
  const text = `${title} ${job.description || ''} ${(job.tags || []).join(' ')}`;

  if (p.categories.length && !p.categories.includes(job.category)) {
    ok = false; reasons.push(`category ${job.category}`);
  } else score += 10;

  const loc = job.location || '';
  const isRemote = job.remote ?? /remote/i.test(loc);
  if (p.remote === 'only' && !isRemote) { ok = false; reasons.push('not remote'); }
  else if (p.remote !== 'only' && !isRemote && p.locations.length && !p.locations.some((l) => has(loc, l))) {
    ok = false; reasons.push(`location ${loc}`);
  } else score += 10;

  if (p.roles.length) {
    if (p.roles.some((r) => has(title, r))) score += 15;
    else { score -= 10; reasons.push('title not in your roles'); }
  }
  const bad = p.avoid.find((a) => has(text, a));
  if (bad) { ok = false; reasons.push(`avoid "${bad}"`); }

  const need = job.minExp;
  if (need != null) {
    const mine = p.yearsExperience;
    if (mine != null && need > mine + 1) { ok = false; reasons.push(`needs ${need}y`); }
    if (p.maxYears != null && need > p.maxYears) { ok = false; reasons.push(`needs ${need}y`); }
    if (need < p.minYears) { score -= 10; reasons.push(`junior for you (${need}y)`); }
  }
  const kw = p.keywords.filter((k) => has(text, k));
  score += Math.min(15, kw.length * 5);

  return { ok, score: Math.max(0, Math.min(100, score)), reasons };
}
