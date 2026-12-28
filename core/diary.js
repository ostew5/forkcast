'use strict';
/* The app's memory and jobs: saved days, settings, reading meals, ideas. Same on every platform.
   No screens in here. Platform work goes through `Native` (see connector.js), and the screens listen through `redraw` and `showPlan`. */

/* ---------- storage: one JSON file per day, plus settings ---------- */
const DEFAULTS = {goals: {}, start: '07:00', end: '21:00', kj: false, search: true, model: MODELS[0].id, creatine: 5, avoid: '', weight: true, aim: 'gain', goalSince: ''};
const readJson = (n, d) => { try { return JSON.parse(Native.read(n)) || d; } catch (e) { return d; } };
let settings = {...DEFAULTS, ...readJson('settings', {})};
const pad = n => String(n).padStart(2, '0');
const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const keyDate = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const shift = (k, n) => { const d = keyDate(k); d.setDate(d.getDate() + n); return dayKey(d); };
const today = () => dayKey(new Date());
const cache = {};
const loadDay = k => cache[k] || (cache[k] = readJson(k, {date: k, meals: []}));
const isDay = k => /^\d{4}-\d\d-\d\d$/.test(k);
const allDays = () => JSON.parse(Native.list()).filter(isDay).sort();
/** Photos with the meal shot first. Entries from version 1 have no cover, so they use their first photo. */
const shots = m => { const c = m.photos.includes(m.cover) ? m.cover : m.photos[0]; return m.photos.length ? [c, ...m.photos.filter(p => p !== c)] : []; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

let redraw = () => {}, showPlan = () => {};
const saveSettings = p => { settings = {...settings, ...p}; Native.write('settings', JSON.stringify(settings)); redraw(); };
function editDay(k, fn) {
  const day = loadDay(k);
  fn(day);
  day.meals.sort((a, b) => a.time.localeCompare(b.time));
  day.totals = {...dayTotals(day), creatine_g: creatineOf(day)};
  Native.write(k, JSON.stringify(day, null, 1));
  redraw();
}
const editMeal = (k, id, fn) => editDay(k, d => { const m = d.meals.find(m => m.id === id); if (m) fn(m, d); });

/* ---------- talking to Claude through the native side ---------- */
const waiting = {}, running = new Set();
window.onApi = (id, status, body) => { const w = waiting[id]; delete waiting[id]; if (w) w({status, body}); };
const send = body => new Promise(ok => { const id = uid(); waiting[id] = ok; Native.api(id, JSON.stringify(body)); });
/** Another window of the same app saved something. */
window.onStored = (name, json) => {
  if (name === 'settings') settings = {...DEFAULTS, ...JSON.parse(json)};
  else if (name === 'weight') weight = JSON.parse(json);
  else if (name === 'workouts') training = JSON.parse(json);
  else if (name === 'profile') profile = JSON.parse(json);
  else if (isDay(name)) delete cache[name];
  redraw();
};

/** A re-check keeps an earlier answer about oil, unless this time Claude has counted the fat itself. */
function keepFat(before, r) {
  const old = (before.items || []).find(i => i.hidden_fat);
  return !r.could_hide_fat ? {fat: ''} : old ? {items: [...r.items, old], fat: before.fat} : {fat: before.fat || ''};
}
const asksFat = m => !!(m.could_hide_fat && !m.fat && m.status === 'done');
const answerFat = (k, id, f) => editMeal(k, id, m => { m.fat = f.id; if (f.g) m.items.push(fatItem(f)); });

async function work(k, id, model) {
  const meal = loadDay(k).meals.find(m => m.id === id);
  if (!meal || running.has(id)) return;
  running.add(id);
  editMeal(k, id, m => { m.status = 'working'; m.error = ''; });
  try {
    const r = await analyse(meal, {model: model || settings.model, search: settings.search, country: Native.country(),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone}, send);
    running.delete(id);
    editMeal(k, id, m => Object.assign(m, r, {status: 'done', model: model || settings.model, cover: m.coverPicked ? m.cover : r.cover, name: m.named ? m.name : r.name}, keepFat(m, r)));
  } catch (e) {
    running.delete(id);
    // A failed re-check keeps the numbers that were already there.
    editMeal(k, id, m => { m.status = m.items ? 'done' : 'failed'; m.error = e.message; });
  }
}

window.onQueue = () => {
  for (const q of JSON.parse(Native.takeQueue())) {
    if (q.ask) { startPlan(q); continue; }
    const at = new Date(q.at), k = dayKey(at), id = uid();
    editDay(k, d => d.meals.push({id, time: `${pad(at.getHours())}:${pad(at.getMinutes())}`, note: q.note, photos: q.photos, status: 'working'}));
    work(k, id);
  }
  redraw();
};

/* ---------- what should I eat? Only the latest answer is kept. ---------- */
let plan = readJson('plan', null);
const savePlan = p => { plan = p; Native.write('plan', JSON.stringify(p)); redraw(); };
function startPlan(q) {
  if (plan) plan.photos.forEach(p => q.photos.includes(p) || Native.deletePhoto(p));
  savePlan({id: uid(), at: q.at, photos: q.photos, note: q.note, status: 'working', eaten: []});
  showPlan();
  runPlan();
}
function todayStatus() {
  const now = new Date(), day = loadDay(dayKey(now)), frac = dayFraction(now, settings.start, settings.end);
  return {time_now: `${pad(now.getHours())}:${pad(now.getMinutes())}`, usually_stops_eating: settings.end, nutrients: paceStatus(dayTotals(day), settings.goals, frac),
    eaten_today: day.meals.filter(m => m.items).map(m => `${m.time} ${m.name}`), avoid: settings.avoid || 'nothing listed', workouts_today: workoutsOn(today()), country: Native.country()};
}
async function runPlan(model) {
  const id = plan.id;
  savePlan({...plan, status: 'working', error: ''});
  let done;
  try { done = {status: 'done', result: await suggest(plan, todayStatus(), model || settings.model, send)}; }
  catch (e) { done = {status: 'failed', error: e.message}; }
  if (plan && plan.id === id) savePlan({...plan, ...done});
}


/** Sets today's creatine to the full dose, or clears it, including any that came from a logged entry. */
function toggleCreatine() {
  editDay(today(), d => {
    const had = creatineOf(d) > 0;
    if (had) d.meals.forEach(m => { delete m.creatine_g; });
    d.creatine = had ? 0 : settings.creatine;
  });
}

/* ---------- log it again ---------- */
/** Meals worth offering again: eaten often, recently, or around this time of day. */
function repeats(now = new Date()) {
  const mins = now.getHours() * 60 + now.getMinutes(), by = {};
  for (const k of allDays().slice(-45)) for (const m of loadDay(k).meals) {
    if (m.status !== 'done' || !m.items || !m.items.length) continue;
    const id = m.name.trim().toLowerCase(), e = by[id] || (by[id] = {n: 0, near: 0});
    e.n++; e.near = Math.max(e.near, 1 - Math.min(180, Math.abs(minutes(m.time) - mins)) / 180); e.day = k; e.meal = m;
  }
  const t = dayNo(today());
  return Object.values(by).map(e => ({...e, rank: Math.min(e.n, 6) + e.near * 3 - (t - dayNo(e.day)) / 10})).sort((a, b) => b.rank - a.rank).slice(0, 8);
}
/** Copies a meal to now. No photo to take and no request to Claude. Returns the new id. */
function logAgain(m) {
  const now = new Date(), id = uid();
  editDay(today(), d => d.meals.push({id, time: `${pad(now.getHours())}:${pad(now.getMinutes())}`, note: '', photos: m.photos.length ? [shots(m)[0]] : [], status: 'done', name: m.name, named: true,
    description: m.description || '', items: JSON.parse(JSON.stringify(m.items)), again: true}));
  return id;
}
/** Removes an entry, and its photos unless a copy of the meal still uses them. */
function removeMeal(k, id) {
  const m = loadDay(k).meals.find(x => x.id === id);
  if (!m) return;
  editDay(k, d => { d.meals = d.meals.filter(x => x.id !== id); });
  const used = new Set(allDays().flatMap(d => loadDay(d).meals.flatMap(x => x.photos)));
  m.photos.forEach(p => used.has(p) || Native.deletePhoto(p));
}

/* ---------- reviewing a whole day ---------- */
const daySign = d => JSON.stringify(d.meals.map(m => [m.id, (m.items || []).map(i => [i.quantity, i.per_basis.energy_kcal, i.per_basis.protein_g])]));
async function review(k, model) {
  if (running.has('review' + k)) return;
  running.add('review' + k);
  const day = loadDay(k), sign = daySign(day), t = dayTotals(day), over = k !== today(), now = new Date();
  editDay(k, d => { d.review = {...(d.review || {}), status: 'working', error: ''}; });
  const status = {date: k, day_is_over: over, ...(over ? {} : {time_now: `${pad(now.getHours())}:${pad(now.getMinutes())}`}), aim: settings.aim === 'gain' ? 'gain muscle slowly' : 'stay the same weight',
    totals: Object.fromEntries(NUTRIENTS.map(n => [n.k, {eaten: Math.round(t[n.k]), ...(settings.goals[n.k] ? {goal: Math.round(settings.goals[n.k]), type: {target: 'aim for', flex: 'flexible guide', reach: 'at least', limit: 'no more than'}[n.kind]} : {})}])),
    creatine_g: creatineOf(day), workouts: workoutsOn(k)};
  try {
    const r = await reviewDay(day, status, model || settings.model, send);
    editDay(k, d => { d.review = {...r, status: 'done', at: Date.now(), sign, model: model || settings.model}; });
  } catch (e) { editDay(k, d => { d.review = {...(d.review || {}), status: d.review && d.review.verdict ? 'done' : 'failed', error: e.message}; }); }
  running.delete('review' + k);
}
const reviewStale = d => !!(d.review && d.review.sign && d.review.sign !== daySign(d));
function applyFix(k, n) {
  editDay(k, d => {
    const f = d.review.fixes[n], m = d.meals.find(x => x.id === f.meal), i = m && m.items[f.food];
    if (i && i.name === f.name) { i.quantity = f.quantity; Object.assign(i.per_basis, f.to); i.source_detail = 'Corrected in a day review'; }
    f.done = true;
    d.review.sign = daySign(d);
  });
}

/* ---------- workouts ---------- */
let training = readJson('workouts', {list: []}), healthNote = '';
const saveTraining = list => { training = {...training, list}; Native.write('workouts', JSON.stringify(training)); redraw(); };
const workoutsOn = k => training.list.filter(w => dayKey(new Date(w.start)) === k).map(w => { const d = new Date(w.start); return {name: w.title || w.type.replace(/_/g, ' '), started: `${pad(d.getHours())}:${pad(d.getMinutes())}`, minutes: Math.round((w.end - w.start) / 60000)}; });
const syncHealth = () => { if (Native.health() === 'on') Native.healthRead(30); };
let found = {}; // body numbers the phone knows, offered during setup
window.onHealth = (status, json) => {
  if (!json) { if (status === 'on') syncHealth(); return redraw(); }
  const h = JSON.parse(json);
  if (h.error) { healthNote = `Couldn't read Health Connect. ${h.error}`; return redraw(); }
  healthNote = h.allowed ? '' : 'Health Connect is on, but Forkcast can\'t see workouts. Allow Exercise there.';
  const since = Date.now() - 30 * 86400000, ids = new Set(h.workouts.map(w => w.id));
  // Drop phone workouts that were deleted at the source, then add what's new.
  const keep = training.list.filter(w => w.from !== 'phone' || w.start < since || ids.has(w.id));
  const list = mergeWorkouts(keep, h.workouts.map(w => ({id: w.id, start: w.start, end: w.end, title: w.title, type: w.type, from: 'phone'})));
  if (JSON.stringify(list) !== JSON.stringify(training.list)) saveTraining(list);
  const entries = {...weight.entries}, skip = weight.skip || {};
  let added = 0;
  for (const w of h.weights) { const k = dayKey(new Date(w.t)); if (!(k in entries) && !skip[k] && okWeight(w.kg)) { entries[k] = Math.round(w.kg * 10) / 10; added++; } }
  if (added && settings.weight) { weight = {...weight, entries}; Native.write('weight', JSON.stringify(weight)); }
  const last = a => a.reduce((m, x) => (!m || x.t > m.t ? x : m), null), w = last(h.weights), f = last(h.fat);
  found = {...(w ? {weight: Math.round(w.kg * 10) / 10} : {}), ...(h.height ? {height: Math.round(h.height)} : {}), ...(f ? {fat: Math.round(f.pct * 10) / 10} : {})};
  redraw();
};
/** Every workout with what was eaten before it and how it went. Newest first. */
function trainingLog() {
  const perf = performance(training.list), cacheMeals = {};
  const mealsOn = k => cacheMeals[k] || (cacheMeals[k] = loadDay(k).meals.filter(m => m.items && m.items.length).map(m => { const d = keyDate(k), [h, mi] = m.time.split(':').map(Number); d.setHours(h, mi); return {t: d.getTime(), ...totals(m.items)}; }));
  return training.list.map(w => { const k = dayKey(new Date(w.start)); return {w, perf: w.id in perf ? perf[w.id] : null, fuel: fuel(w, [...mealsOn(shift(k, -1)), ...mealsOn(k)])}; }).reverse();
}

/* ---------- about you ---------- */
let profile = readJson('profile', null);
function saveProfile(p) {
  profile = p;
  Native.write('profile', JSON.stringify(p));
  // An exact weight is a weigh-in. An approximate one would spoil the trend.
  if (!p.approx && settings.weight && okWeight(p.weight) && !(today() in weight.entries)) setWeight(today(), p.weight);
  redraw();
}

/* ---------- weight: one file, one reading a day ---------- */
let weight = readJson('weight', {entries: {}});
function setWeight(k, kg) {
  const entries = {...weight.entries};
  const skip = {...(weight.skip || {})}; // so a deleted weigh-in isn't brought back by the phone
  if (kg === null) { delete entries[k]; skip[k] = 1; } else entries[k] = Math.round(kg * 10) / 10;
  weight = {...weight, entries, skip};
  Native.write('weight', JSON.stringify(weight));
  redraw();
}
const okWeight = v => typeof v === 'number' && v >= 30 && v <= 300;
function weightStatus() {
  const t = today(), since = settings.goalSince, trend = weightTrend(weight.entries, t, since), logged = [...Array(14)].map((_, i) => loadDay(shift(t, -1 - i))).filter(d => isLogged(d) && (!since || d.date >= since));
  const eaten = logged.length ? logged.reduce((s, d) => s + dayTotals(d).energy_kcal, 0) / logged.length : 0;
  // Creatine holds water in muscle, so the first month of taking it can look like fast gain.
  const doses = allDays().filter(k => creatineOf(loadDay(k)) > 0), creatineNew = doses.length > 0 && dayNo(t) - dayNo(doses[0]) < 28;
  return {trend, eaten, advice: weightAdvice({trend, aim: settings.aim, goal: settings.goals.energy_kcal, eaten, days: logged.length, creatineNew})};
}
/** Changing the goal restarts the trend, so the next suggestion judges the new goal only. */
const setCalories = kcal => saveSettings({goals: {...settings.goals, energy_kcal: kcal}, goalSince: today()});

/* ---------- backup ---------- */
const exportAll = () => Native.export(`forkcast-${today()}.json`, JSON.stringify({app: 'forkcast', goals: settings.goals, weight: weight.entries, workouts: training.list, profile, days: allDays().map(loadDay)}, null, 2));
const validItem = i => i && typeof i.quantity === 'number' && i.per_basis && typeof i.per_basis === 'object';
/** Adds entries that aren't here yet. Never overwrites or removes anything. */
function restore(text) {
  const hevy = /^\s*[{[]/.test(text) ? null : parseHevy(text);
  if (hevy) {
    if (!hevy.list.length) return hevy.unread ? "Couldn't read the dates in that file. Set Hevy to English and export again." : 'There are no workouts in that file.';
    const before = training.list.length;
    saveTraining(mergeWorkouts(training.list, hevy.list));
    return `Read ${hevy.list.length} ${hevy.list.length === 1 ? 'workout' : 'workouts'} from Hevy${training.list.length > before ? `, ${training.list.length - before} new` : ''}.${hevy.unread ? ` Skipped ${hevy.unread} rows with dates it couldn't read.` : ''}`;
  }
  let data;
  try { data = JSON.parse(text); } catch (e) { return "That file isn't a Forkcast or Hevy workout export."; }
  if (!data || !Array.isArray(data.days)) return "That file isn't a Forkcast export.";
  let added = 0;
  for (const d of data.days) {
    if (!d || !isDay(d.date) || !Array.isArray(d.meals)) continue;
    const have = new Set(loadDay(d.date).meals.map(m => m.id));
    const fresh = d.meals.filter(m => m && m.id && !have.has(m.id) && /^\d\d:\d\d$/.test(m.time) && (!m.items || (Array.isArray(m.items) && m.items.every(validItem))))
      .map(m => ({...m, note: m.note || '', photos: (m.photos || []).filter(p => Native.hasPhoto(p)), status: m.items ? 'done' : 'failed'}));
    if (d.creatine > 0 && !creatineOf(loadDay(d.date))) editDay(d.date, x => { x.creatine = d.creatine; });
    if (fresh.length) { editDay(d.date, x => x.meals.push(...fresh)); added += fresh.length; }
  }
  let kilos = 0;
  for (const [k, v] of Object.entries(data.weight || {})) if (isDay(k) && okWeight(v) && !(k in weight.entries)) { setWeight(k, v); kilos++; }
  const okWorkout = w => w && w.id && isFinite(w.start) && isFinite(w.end);
  if (Array.isArray(data.workouts) && data.workouts.some(okWorkout)) saveTraining(mergeWorkouts(training.list, data.workouts.filter(okWorkout)));
  if (data.profile && !profile) saveProfile({...data.profile, approx: true});
  if (data.goals && !Object.values(settings.goals).some(Boolean)) saveSettings({goals: data.goals});
  return added || kilos ? `Restored ${[added && `${added} ${added === 1 ? 'entry' : 'entries'}`, kilos && `${kilos} ${kilos === 1 ? 'weigh-in' : 'weigh-ins'}`].filter(Boolean).join(' and ')}.` : 'Everything in that file is already here.';
}

/* ---------- starting up ---------- */
if (plan && plan.status === 'working') savePlan({...plan, status: 'failed', error: 'Interrupted before it finished.'});
// Anything left half-done by the app being closed becomes retryable, never silently re-billed.
for (const k of allDays().slice(-3)) {
  if (loadDay(k).meals.some(m => m.status === 'working')) editDay(k, d => d.meals.forEach(m => { if (m.status === 'working') { m.status = m.items ? 'done' : 'failed'; m.error = 'Interrupted before it finished.'; } }));
}
for (const k of allDays().slice(-3)) if ((loadDay(k).review || {}).status === 'working') editDay(k, d => { d.review.status = d.review.verdict ? 'done' : 'failed'; d.review.error = 'Interrupted before it finished.'; });
syncHealth();
