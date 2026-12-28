'use strict';
/* The screens, shared by every platform. Logic lives in core/. */
const {html, render, useState, useEffect} = htmPreact;
const WEB = !!Native.web;

/* ---------- formatting ---------- */
const energy = kcal => Math.round(settings.kj ? kcal * 4.184 : kcal).toLocaleString();
const energyUnit = () => (settings.kj ? 'kJ' : 'kcal');
const grams = v => (v >= 10 || v === 0 ? Math.round(v).toLocaleString() : String(Math.round(v * 10) / 10));
const amount = (n, v) => (n.k === 'energy_kcal' ? `${energy(v)} ${energyUnit()}` : `${grams(v)} ${n.unit}`);
const clock = t => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'am' : 'pm'}`; };
const dayName = k => {
  const t = dayKey(new Date());
  return k === t ? 'Today' : k === shift(t, -1) ? 'Yesterday' : keyDate(k).toLocaleDateString(undefined, {weekday: 'short', day: 'numeric', month: 'short'});
};
const WORDS = {hit: () => 'Goal hit', on: () => 'On pace', over: b => `${b} over`, under: b => `${b} left`,
  togo: b => `${b} to go`, behind: b => `${b} behind pace`, ahead: b => `${b} ahead of pace`, short: b => `${b} short`};
const say = (n, p) => WORDS[p.state](amount(n, p.by));

const PATHS = {back: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', close: 'M6 6l12 12M18 6L6 18',
  fork: 'M7 3v7M4 3v4a3 3 0 006 0V3M7 10v11M17 21v-7M17 14c-2 0-3-2-3-5s1-6 3-6z', check: 'M5 12.5l4.5 4.5L19 7.5', mic: 'M12 3a3 3 0 013 3v5a3 3 0 01-6 0V6a3 3 0 013-3zM5.5 11a6.5 6.5 0 0013 0M12 17.5V21', grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', list: 'M4 4h16v11H4zM4 19h16',
  camera: 'M3 8h4l2-3h6l2 3h4v12H3zM12 10.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7'};
const Icon = ({n, s = 24}) => html`<svg width=${s} height=${s} viewBox="0 0 24 24" aria-hidden="true"><path d=${PATHS[n]}/></svg>`;

/* ---------- diary ---------- */
const ui = {tab: Native.tab(), meal: null, plan: false, range: 'today', pick: null, mealDay: null, review: null, setup: false, undo: null, grid: false, metric: 'energy_kcal'};
const go = p => { Object.assign(ui, p); redraw(); if (window.onNav) onNav(); if (p.meal || p.tab || p.plan || p.review || p.setup) requestAnimationFrame(() => (document.querySelector('.sheet') || window).scrollTo(0, 0)); };
const CLOSED = {meal: null, plan: false, review: null, setup: false};
const sheetOpen = () => !!(ui.meal || ui.plan || ui.review || ui.setup);
const openMeal = (day, id) => go({mealDay: day, meal: id});

function Lead({t, frac}) {
  const g = settings.goals, bits = [];
  if (!g.energy_kcal && !g.protein_g) return html`<p class="lead"><button class="blue" onClick=${() => Native.go('goals')}>Set a calorie or protein goal</button> to see if you're on pace.</p>`;
  const line = (k, label) => {
    if (!g[k]) return;
    const n = NUTRIENTS.find(n => n.k === k), p = pace(n.kind, t[k], g[k], frac), by = amount(n, p.by);
    if (p.state === 'behind' && p.tone === 'grey') return bits.push(k === 'protein_g' ? `${label}: ${amount(n, t[k])} so far, ${amount(n, g[k] - t[k])} to go.` : `${label}: ${amount(n, g[k] - t[k])} to go.`);
    bits.push({hit: `${label} goal hit.`, on: `${label} on pace.`, behind: `${label} is ${by} behind pace.`, ahead: `${label} is ${by} ahead of pace.`,
      over: `${label} is ${by} over.`, short: `${label} finished ${by} short.`}[p.state]);
    if (frac !== null && k === 'protein_g' && t[k] < g[k]) bits.push(`${amount(n, g[k] - t[k])} to go.`);
  };
  line('protein_g', 'Protein');
  line('energy_kcal', bits.length ? (settings.kj ? 'Energy' : 'Calories') : 'Calories');
  if (frac === 0) bits.unshift(`Pace starts counting at ${clock(settings.start)}.`);
  return html`<p class="lead">${bits.join(' ').replace(/Calories is/g, 'Calories are')}</p>`;
}

function Bar({have, goal, frac, p}) {
  return html`<div class="bar"><i class=${p.state === 'over' ? 'over' : p.state === 'hit' ? 'done' : ''} style=${`width:${Math.min(100, have / goal * 100)}%`}/>
    ${frac > 0 && frac < 1 && html`<u style=${`left:${frac * 100}%`}/>`}</div>`;
}

function Summary({t, frac}) {
  const g = settings.goals, [cal, ...rest] = NUTRIENTS;
  const main = rest.filter((n, i) => i < 3 || g[n.k]), minor = rest.filter((n, i) => i >= 3 && !g[n.k]);
  const pc = g.energy_kcal && pace(cal.kind, t.energy_kcal, g.energy_kcal, frac);
  return html`<section class="card" aria-label="Nutrition for the day">
    <div class="big"><b>${energy(t.energy_kcal)}</b><span class="grey">${g.energy_kcal ? `/ ${energy(g.energy_kcal)} ` : ''}${energyUnit()}</span>
      ${pc && html`<span class=${'st ' + pc.tone}>${say(cal, pc)}</span>`}</div>
    ${pc && html`<${Bar} have=${t.energy_kcal} goal=${g.energy_kcal} frac=${frac} p=${pc}/>`}
    ${main.map(n => {
      const goal = g[n.k], p = goal && pace(n.kind, t[n.k], goal, frac);
      return html`<div class="row"><p><span>${n.name}</span><span class=${p ? p.tone : ''}>${p ? say(n, p) : amount(n, t[n.k])}</span></p>
        ${p && html`<p class="grey" style="font-size:14px">${grams(t[n.k])} / ${grams(goal)} ${n.unit}</p><${Bar} have=${t[n.k]} goal=${goal} frac=${n.kind === 'flex' ? null : frac} p=${p}/>`}</div>`;
    })}
    ${frac > 0 && frac < 1 && Object.values(g).some(Boolean) && html`<p class="key grey">Where you'd be by now if you ate evenly from ${clock(settings.start)} to ${clock(settings.end)}</p>`}
    ${minor.length > 0 && html`<div class="minor">${minor.map(n => html`<div class="stat"><small>${n.name}</small>${amount(n, t[n.k])}</div>`)}</div>`}
  </section>`;
}

const MealStats = ({m}) => { const t = totals(m.items); return html`<div class="stats">
  <div class="stat"><small>${settings.kj ? 'Energy' : 'Calories'}</small>${energy(t.energy_kcal)}${settings.kj ? ' kJ' : ''}</div>
  ${NUTRIENTS.slice(1, 4).map(n => html`<div class="stat"><small>${n.name}</small>${amount(n, t[n.k])}</div>`)}</div>`; };

const title = m => m.name || (m.photos.length ? 'New meal' : m.note || 'New meal');
const summaryOf = m => m.description || (m.items || []).map(i => i.name).join(', ');
const MealRow = ({m}) => html`<button class="meal" onClick=${() => openMeal(today(), m.id)}>
  <div class="mealtop">${m.photos[0] && html`<img class="thumb" src=${`thumb/${shots(m)[0]}`} alt=""/>`}
    <div><strong>${title(m)}</strong><small>${clock(m.time)}${m.status === 'working' ? ', working it out' : ''}</small></div>
    ${m.status === 'working' && html`<span class="spin" role="status" aria-label="Working it out"/>`}</div>
  ${m.items && m.items.length > 0 && html`<${MealStats} m=${m}/>`}
  ${(m.items || []).some(i => faults(i).length) && html`<p class="hint warn">A number here looks misread. Tap to check it.</p>`}
  ${m.error && html`<p class="fail">${m.error.replace(/[.]$/, '')}.${m.items ? '' : ' Tap to retry.'}</p>`}</button>${asksFat(m) && html`<${FatAsk} k=${today()} m=${m}/>`}`;
/** Photos can't show cooking fat, and it is the main thing they miss. */
const FatAsk = ({k, m}) => html`<div class="fatask"><p>Any oil, butter or sauce?</p><div class="pills">${FATS.map(f => html`<button class="pill" onClick=${() => answerFat(k, m.id, f)}>${f.label}</button>`)}</div></div>`;

function Creatine({day}) {
  const g = creatineOf(day), run = streak(today(), k => shift(k, -1), k => creatineOf(loadDay(k)) > 0);
  return html`<button class="card creatine" aria-pressed=${g > 0} onClick=${toggleCreatine}><span class=${'tick ' + (g > 0 ? 'on' : '')}>${g > 0 && html`<${Icon} n="check" s=${20}/>`}</span>
    <span class="l">Creatine<small>${g > 0 ? `${grams(g)} g taken` : `${grams(settings.creatine)} g, tap when you've had it`}</small></span>${run > 1 && html`<span class="grey">${run} days in a row</span>`}</button>`;
}

/* ---------- weight ---------- */
const kilos = v => `${v.toFixed(1)} kg`;
function WeightEntry({k}) {
  const had = weight.entries[k], [v, setV] = useState(''), [bad, setBad] = useState(false);
  const save = () => { const x = parseFloat(v.replace(',', '.')); if (!okWeight(x)) return setBad(true); setWeight(k, x); setV(''); setBad(false); };
  return html`<form class="card weigh" onSubmit=${e => { e.preventDefault(); save(); }}><label class="l" for="kg">Weight<small class=${bad ? 'warn' : ''}>${bad ? 'Enter a weight in kg' : had ? `${kilos(had)} today` : 'Optional, before breakfast is best'}</small></label>
    <input id="kg" inputmode="decimal" autocomplete="off" placeholder="kg" value=${v} onInput=${e => setV(e.target.value)}/><button class="pill" style="background:var(--raise)" disabled=${!v.trim()}>${had ? 'Change' : 'Save'}</button></form>`;
}
const signed = v => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)} kg`;
function adviceText({trend, eaten, advice}) {
  const [lo, hi] = weightTarget(settings.aim, trend.ready ? trend.avg : 0), aim = settings.aim === 'gain' ? `${lo.toFixed(1)} to ${hi.toFixed(1)} kg a week` : 'staying about the same', kc = v => `${energy(v)} ${energyUnit()}`;
  return {
    wait: `Weigh in a few times a week. The trend needs ${[trend.needCount && `${trend.needCount} more ${trend.needCount === 1 ? 'weigh-in' : 'weigh-ins'}`, trend.needDays && `${trend.needDays} more ${trend.needDays === 1 ? 'day' : 'days'}`].filter(Boolean).join(' over ')}.`,
    good: `Right on track. You're aiming for ${aim}, so keep your calories where they are.`,
    slow: `Below your aim of ${aim}. Set a calorie goal and it can suggest a change.`, fast: `Faster than your aim of ${aim}.`,
    log: `Outside your aim of ${aim}, but only ${advice.days} of the last 14 days are logged. Log a few more before changing anything.`,
    eat: `Below your aim of ${aim}, but you're averaging ${kc(eaten)}, under your ${kc(settings.goals.energy_kcal || 0)} goal. Try reaching that first.`,
    over: `Faster than your aim of ${aim}. You're averaging ${kc(eaten)}, over your goal, so try sticking closer to it first.`,
    raise: `Below your aim of ${aim}, even though you're reaching your calories. A small increase should help.`,
    lower: `Faster than your aim of ${aim}. The extra is more likely to be fat than muscle, so a small cut makes sense.`,
    water: `Faster than your aim of ${aim}, but creatine can add water weight in the first month. Give it time before changing anything.`,
  }[advice.kind];
}
function WeightCard() {
  const list = weighIns(weight.entries), T = dayNo(today()), [all, setAll] = useState(false);
  if (!list.length) return html`<h2>Weight</h2><${WeightEntry} k=${today()}/><p class="hint">Weigh in a few times a week and this will show your trend.</p>`;
  const w = list.filter(x => x.d > T - 56), st = weightStatus(), avg = weekAverage(list, T), {trend, advice} = st;
  const from = Math.min(T - 13, ...w.map(x => x.d)), W = 340, H = 150, L = 34, X = d => L + (d - from) / (T - from) * (W - L - 8);
  const line = w.map(x => ({d: x.d, kg: weekAverage(list, x.d)})), ks = w.map(x => x.kg), lo = Math.floor(Math.min(...ks, avg || Infinity) - 0.5), hi = Math.ceil(Math.max(...ks, avg || 0) + 0.5), Y = v => 10 + (hi - v) / (hi - lo) * (H - 20);
  return html`<h2>Weight</h2><section class="card"><p class="read"><b>${avg ? kilos(avg) : kilos(list[list.length - 1].kg)}</b> <span class="grey">${avg ? '7-day average' : `last weigh-in, ${dayName(list[list.length - 1].k)}`}</span></p>
      ${w.length > 1 && html`<svg class="plot" viewBox=${`0 0 ${W} ${H}`} role="img" aria-label=${`Weight over the last ${T - from + 1} days, from ${kilos(w[0].kg)} to ${kilos(w[w.length - 1].kg)}`}>
        ${[lo, (lo + hi) / 2, hi].map(v => html`<line x1=${L} x2=${W - 8} y1=${Y(v)} y2=${Y(v)} style="stroke:#3a3a3c;stroke-width:1"/><text class="v" x=${L - 6} y=${Y(v) + 4} text-anchor="end">${+v.toFixed(1)}</text>`)}
        ${w.map(x => html`<circle cx=${X(x.d)} cy=${Y(x.kg)} r="3" style="fill:#7c7c82;stroke:none"/>`)}
        <polyline points=${line.map(x => `${X(x.d).toFixed(1)},${Y(x.kg).toFixed(1)}`).join(' ')} style="stroke:#0a8cff;stroke-width:2"/></svg>
        <div class="legend"><span><i style="background:#0a8cff"/>7-day average</span><span><i style="width:7px;height:7px;border-radius:50%;background:#7c7c82"/>Weigh-ins</span></div>`}
      ${trend.ready && html`<p style="margin-top:12px"><b style="font-weight:600">${signed(trend.perWeek)} a week</b> <span class="grey">over ${trend.span + 1} days</span></p>`}
      <p class=${trend.ready ? '' : 'grey'} style="margin-top:8px">${adviceText(st)}</p>
      ${advice.to && html`<button class="btn" style="background:var(--raise);margin-top:12px" onClick=${() => setCalories(advice.to)}>Change goal to ${energy(advice.to)} ${energyUnit()}</button>`}
      <button class="more blue" aria-expanded=${all} onClick=${() => setAll(!all)}>${all ? 'Hide weigh-ins' : 'See all weigh-ins'}</button>
      ${all && [...list].reverse().map(x => html`<div class="f" key=${x.k}><span class="l">${kilos(x.kg)}<small>${dayName(x.k)}</small></span><button class="round" style="background:none" aria-label=${`Delete ${dayName(x.k)}`} onClick=${() => setWeight(x.k, null)}><${Icon} n="close" s=${20}/></button></div>`)}</section>`;
}

/** One tap to repeat a meal: no photo, no request, no cost. */
function Again() {
  const list = repeats(), u = ui.undo, had = u && loadDay(today()).meals.some(m => m.id === u.id);
  if (!list.length) return null;
  return html`<h2>Log it again</h2>${had && html`<div class="card undo" role="status"><span>Logged ${u.name}</span><button class="blue" onClick=${() => { removeMeal(today(), u.id); go({undo: null}); }}>Undo</button></div>`}
    <div class="again">${list.map(({meal: m}) => html`<button key=${m.name} onClick=${() => go({undo: {id: logAgain(m), name: m.name}})}>${m.photos[0] && html`<img src=${`thumb/${shots(m)[0]}`} alt=""/>`}<span><b>${m.name}</b><small>${energy(totals(m.items).energy_kcal)} ${energyUnit()}, ${grams(totals(m.items).protein_g)} g protein</small></span></button>`)}</div>`;
}

/* ---------- day review ---------- */
function ReviewButton({k, day}) {
  const v = day.review, busy = v && v.status === 'working';
  return html`<button class="btn" disabled=${busy} onClick=${() => { if (!v || v.status === 'failed') review(k); go({review: k}); }}>${busy ? 'Reviewing the day' : v && v.status === 'done' ? 'See the day review' : k === today() ? 'Review my day so far' : 'Review this day'}</button>`;
}
function Review({k}) {
  const day = loadDay(k), v = day.review || {status: 'working'}, busy = v.status === 'working', left = (v.fixes || []).filter(f => !f.done).length;
  const next = MODELS[MODELS.findIndex(x => x.id === (v.model || settings.model)) + 1], n = i => NUTRIENTS[i];
  const change = f => { const m = day.meals.find(x => x.id === f.meal), i = m && m.items[f.food]; if (!i) return null; const was = totals([i]), now = totals([{per_basis: {...i.per_basis, ...f.to}, quantity: f.quantity}]);
    return [0, 1, 2, 3].filter(j => Math.abs(now[n(j).k] - was[n(j).k]) >= (j ? 0.5 : 5)).map(j => html`<p><span>${n(j).name}</span><span>${amount(n(j), was[n(j).k])} → <b>${amount(n(j), now[n(j).k])}</b></span></p>`); };
  return html`<div class="sheet"><main><div class="top"><button class="round" aria-label="Back" onClick=${() => go({review: null})}><${Icon} n="back"/></button><h1 style="font-size:22px">${dayName(k)}, reviewed</h1>${busy && html`<span class="spin"/>`}</div>
    ${busy && !v.verdict && html`<div class="card empty" style="margin-top:14px"><p class="grey" role="status">Checking every meal and the day as a whole. This can take a minute.</p></div>`}
    ${v.error && html`<p class="fail">${v.error}</p>`}
    ${v.status === 'failed' && html`<button class="btn main" style="margin-top:14px" onClick=${() => review(k)}>Try again</button>`}
    ${v.verdict && html`<p class="lead">${v.verdict}</p>
      ${reviewStale(day) && html`<p class="hint warn" style="margin-bottom:12px">You've changed this day since the review.</p>`}
      ${v.fixes.length > 0 && html`<h2>${left ? `${left} ${left === 1 ? 'food' : 'foods'} worth checking` : 'Corrections'}</h2>${v.fixes.map((f, i) => html`<div class="card item"><strong>${f.name}</strong><p class="why">${f.reason}</p>
        ${f.done ? html`<p class="hint good">Corrected</p>` : html`<div class="after">${change(f)}</div><button class="btn" style="background:var(--raise);margin-top:12px" onClick=${() => applyFix(k, i)}>Use the new numbers</button>`}</div>`)}`}
      ${!v.fixes.length && html`<p class="hint">Every entry's numbers looked reasonable.</p>`}
      <h2>Macros</h2><div class="card">${v.macros.map((m, i) => html`<div style=${i ? 'margin-top:14px' : ''}><b style="font-weight:600">${m.name}</b><p class="grey">${m.comment}</p></div>`)}</div>
      ${v.went_well.length > 0 && html`<h2>What went well</h2><ul>${v.went_well.map(x => html`<li>${x}</li>`)}</ul>`}
      ${v.could_change.length > 0 && html`<h2>For next time</h2><ul>${v.could_change.map(x => html`<li>${x}</li>`)}</ul>`}
      <button class="btn main" style="margin-top:20px" disabled=${busy} onClick=${() => review(k, v.model)}>${busy ? 'Reviewing' : 'Review again'}</button>
      ${next && html`<button class="btn" disabled=${busy} onClick=${() => review(k, next.id)}>Review with ${next.name}, a stronger model</button>`}`}</main></div>`;
}

function Diary() {
  const now = new Date(), day = loadDay(today()), t = dayTotals(day), frac = dayFraction(now, settings.start, settings.end);
  const fresh = plan && dayKey(new Date(plan.at)) === today();
  return html`<main><div class="top"><h1>Today</h1><span class="grey">${now.toLocaleDateString(undefined, {weekday: 'long', day: 'numeric', month: 'short'})}</span></div>
    <${Lead} t=${t} frac=${frac}/>
    <button class="btn main ask" onClick=${() => Native.ask()}><${Icon} n="fork" s=${22}/>What should I eat?</button>
    ${fresh && html`<button class="btn ask" onClick=${() => go({plan: true})}>${plan.status === 'working' ? html`<span class="spin"/>Finding ideas` : plan.status === 'failed' ? 'Ideas didn\'t load. Open to retry' : `See your last ${plan.result.ideas.length} ideas`}</button>`}
    <div style="height:14px"/><${Summary} t=${t} frac=${frac}/>
    ${settings.creatine > 0 && html`<${Creatine} day=${day}/>`}
    ${settings.weight && html`<${WeightEntry} k=${today()}/>`}
    <${Again}/>
    <h2>Food</h2>
    ${day.meals.length ? [...day.meals].reverse().map(m => html`<${MealRow} key=${m.id} m=${m}/>`)
      : html`<div class="card empty"><${Icon} n="camera" s=${40}/><p class="grey">Nothing logged yet</p>
        <button class="btn main" style="margin-top:16px" onClick=${() => Native.go('camera')}>Add food</button></div>`}
    ${day.meals.some(m => m.items && m.items.length) && html`<div style="margin-top:16px"><${ReviewButton} k=${today()} day=${day}/></div>`}</main>`;
}

/* ---------- ideas ---------- */
function Idea({i, n}) {
  const had = plan.eaten.includes(n), t = dayTotals(loadDay(today())), g = settings.goals, frac = dayFraction(new Date(), settings.start, settings.end);
  // Compared with where they should be right now, not with the whole day.
  const after = k => {
    const x = NUTRIENTS.find(x => x.k === k);
    if (!g[k] || had) return null;
    const p = pace(x.kind, t[k] + i[k], g[k], frac), by = amount(x, p.by);
    return {name: x.name, tone: p.tone, text: {hit: 'daily goal hit', on: 'on pace', behind: `${by} behind pace`, ahead: `${by} ahead of pace`, togo: `${by} to go`, over: `${by} over for the day`}[p.state]};
  };
  const eat = () => {
    const now = new Date();
    editDay(today(), d => d.meals.push({id: uid(), time: `${pad(now.getHours())}:${pad(now.getMinutes())}`, note: '', photos: [], status: 'done', name: i.title, description: i.portions.join(', '), items: [ideaItem(i)]}));
    savePlan({...plan, eaten: [...plan.eaten, n]});
  };
  const lifts = [after('protein_g'), after('energy_kcal')].filter(Boolean);
  return html`<div class="card item"><strong style="font-size:18px">${i.title}</strong><p style="margin-top:4px">${i.why}</p>
    <div class="stats"><div class="stat"><small>${settings.kj ? 'Energy' : 'Calories'}</small>${energy(i.energy_kcal)}${settings.kj ? ' kJ' : ''}</div>
      ${NUTRIENTS.slice(1, 4).map(x => html`<div class="stat"><small>${x.name}</small>${amount(x, i[x.k])}</div>`)}</div>
    <ul>${i.portions.map(p => html`<li>${p}</li>`)}</ul><p class="grey">${i.how}</p>
    ${i.to_buy.length > 0 && html`<p class="hint warn">Not seen in your photos: ${i.to_buy.join(', ')}</p>`}
    ${lifts.length > 0 && html`<div class="after"><small class="grey">After eating this</small>${lifts.map(l => html`<p><span>${l.name}</span><span class=${l.tone}>${l.text}</span></p>`)}</div>`}
    <button class="btn" style="background:var(--raise);margin-top:14px" disabled=${had} onClick=${eat}>${had ? 'Logged' : 'I ate this'}</button></div>`;
}

function Plan() {
  const r = plan.result, busy = plan.status === 'working';
  return html`<div class="sheet"><main><div class="top"><button class="round" aria-label="Back" onClick=${() => go({plan: false})}><${Icon} n="back"/></button><h1 style="font-size:22px">What to eat</h1></div>
    ${plan.photos.length > 0 && html`<div class="photos small">${plan.photos.map((p, i) => html`<div key=${p}><img src=${`thumb/${p}`} alt=${`Photo ${i + 1}`}/></div>`)}</div>`}
    ${plan.note && html`<p class="note">${plan.note}</p>`}
    ${busy ? html`<div class="card empty" style="margin-top:14px"><span class="spin" style="display:block;margin:0 auto 12px"/><p class="grey" role="status">Matching ${plan.photos.length ? 'what you have' : 'some ideas'} to where you should be by now</p></div>`
      : plan.status === 'failed' ? html`<p class="fail">${plan.error}</p><button class="btn main" style="margin-top:14px" onClick=${() => runPlan()}>Try again</button>`
      : html`<p class="lead" style="margin-bottom:6px">${r.summary}</p><p class="grey" style="margin-bottom:14px">Pick one. They are sized for right now, not the whole day.</p>${r.problem && html`<p class="hint warn">${r.problem}</p>`}
        ${r.ideas.map((i, n) => html`<${Idea} key=${n} i=${i} n=${n}/>`)}
        ${r.foods_seen.length > 0 && html`<h2>Spotted in your photos</h2><p class="grey">${r.foods_seen.join(', ')}</p>`}
        <p class="hint">Numbers are estimates. ${settings.avoid ? `Avoiding: ${settings.avoid}. Still check packets yourself.` : 'Add allergies or foods you avoid under Goals.'}</p>
        <button class="btn" style="margin-top:14px" onClick=${() => Native.ask()}>Ask again with new photos</button>`}</main></div>`;
}

/* ---------- stats ---------- */
const RANGES = [['today', 'Today', 1], ['7', '7 days', 7], ['30', '30 days', 30]];
const SHORT = {energy_kcal: 'Calories', saturated_fat_g: 'Sat fat'};
const span = (from, n) => [...Array(n)].map((_, i) => shift(from, i - n + 1));
const goalText = (n, v) => amount(n, v);

/** Percent of each goal. The solid ring is the whole day's goal, the dashed ring is where an even day would be by now. Outside the ring is over. */
function Radar({rows, prev, names, frac}) {
  const N = rows.length, W = 340, H = 310, cx = W / 2, cy = H / 2, R = 100, live = frac !== null, cap = 2;
  const max = Math.max(1.25, ...rows.map(r => Math.min(cap, r.pct)), ...prev.map(r => Math.min(cap, r.pct))), len = v => Math.min(cap, v) / max * R;
  const at = (i, d) => { const a = -Math.PI / 2 + i * 2 * Math.PI / N; return [cx + Math.cos(a) * d, cy + Math.sin(a) * d]; };
  const poly = f => rows.map((r, i) => at(i, f(r, i)).map(v => v.toFixed(1)).join(',')).join(' ');
  const was = prev.length === N, over = r => r.pct > 1.05 && r.n.kind !== 'reach', pc = v => `${Math.round(v * 100)}%`;
  return html`<svg class="plot" viewBox=${`0 0 ${W} ${H}`} role="img" aria-label=${`Percent of each goal. ${rows.map(r => `${r.n.name} ${pc(r.pct)}`).join(', ')}${live ? `. An even day would be at ${pc(frac)} by now` : ''}`}>
      <polygon points=${poly(() => len(0.5))} style="stroke:#333336;stroke-width:1"/><polygon points=${poly(() => R)} style="stroke:#333336;stroke-width:1"/>
      ${rows.map((r, i) => { const [x, y] = at(i, R); return html`<line x1=${cx} y1=${cy} x2=${x} y2=${y} style="stroke:#333336;stroke-width:1"/>`; })}
      ${was && html`<polygon points=${poly((r, i) => len(prev[i].pct))} style="stroke:#98989f;stroke-width:1.5"/>`}
      <polygon points=${poly(r => len(r.pct))} style="fill:#0a8cff;fill-opacity:.22;stroke:#0a8cff;stroke-width:2"/>
      <polygon points=${poly(() => len(1))} style="stroke:#fff;stroke-width:2"/>
      ${live && frac > 0 && frac < 1 && html`<polygon points=${poly(() => len(frac))} style="stroke:#fff;stroke-width:2;stroke-dasharray:3 5"/>`}
      ${rows.map((r, i) => { const [x, y] = at(i, len(r.pct)); return html`<circle cx=${x} cy=${y} r="4.5" style=${`fill:${over(r) ? '#ff9f0a' : '#0a8cff'};stroke:#1c1c1e;stroke-width:2`}/>`; })}
      ${rows.map((r, i) => { const [x, y] = at(i, R * 1.14), c = (x - cx) / R, anchor = c > 0.25 ? 'start' : c < -0.25 ? 'end' : 'middle', dy = y < cy - 60 ? -10 : y > cy + 60 ? 8 : 0;
        return html`<text x=${x} y=${y + dy} text-anchor=${anchor}>${SHORT[r.n.k] || r.n.name}<tspan x=${x} dy="16" class=${over(r) ? 'o' : 'v'}>${pc(r.pct)}</tspan></text>`; })}
    </svg><div class="legend"><span><i style="background:#0a8cff"/>${names[0]}</span><span><i style="background:#fff"/>${live ? '100% for the day' : '100% of goal'}</span>
      ${live && frac > 0 && frac < 1 && html`<span><i class="dash w"/>100% by now (${pc(frac)})</span>`}${was && html`<span><i style="background:#98989f"/>${names[1]}</span>`}</div>`;
}

function Trend({keys, n, goal}) {
  const data = keys.map(k => { const d = loadDay(k); return {k, on: isLogged(d), v: dayTotals(d)[n.k]}; });
  const full = data.filter(d => d.on && d.k !== today()), avg = full.length ? full.reduce((s, d) => s + d.v, 0) / full.length : null;
  const max = Math.max(goal ? goal * 1.15 : 0, ...data.map(d => d.v), 1), sel = data.find(d => d.k === ui.pick);
  const label = d => `${dayName(d.k)}${d.k === today() ? ' so far' : ''}`;
  return html`<p class="read">${sel ? html`<b>${sel.on ? amount(n, sel.v) : 'Not logged'}</b> <span class="grey">${label(sel)}</span>` : avg === null ? html`<span class="grey">No full days logged yet</span>` : html`<b>${amount(n, avg)}</b> <span class="grey">average on ${full.length} logged ${full.length === 1 ? 'day' : 'days'}</span>`}</p>
    <div class="trend" style=${`gap:${keys.length > 7 ? 2 : 8}px`}>${goal > 0 && html`<div class="goal" style=${`bottom:${goal / max * 100}%`}/>`}
      ${data.map(d => html`<button key=${d.k} aria-label=${`${label(d)}, ${d.on ? amount(n, d.v) : 'not logged'}`} aria-pressed=${d.k === ui.pick} onClick=${() => go({pick: ui.pick === d.k ? null : d.k})}>
        <i class=${(d.k === ui.pick ? 'pickd ' : '') + (d.on ? d.k === today() ? 'part' : '' : 'none')} style=${`height:${d.on ? Math.max(1.5, d.v / max * 100) : 1.5}%`}/></button>`)}</div>
    <div class="xs">${keys.length > 7 ? html`<span>${dayName(keys[0])}</span><span>${dayName(keys[keys.length - 1])}</span>` : keys.map(k => html`<span>${keyDate(k).toLocaleDateString(undefined, {weekday: 'short'})}</span>`)}</div>
    ${goal > 0 && html`<p class="hint">Dashed line: ${goalText(n, goal)} goal. Tap a bar for that day.</p>`}`;
}

const HBars = ({rows}) => { const max = Math.max(...rows.map(r => r.v), 1); return html`<div class="hb">${rows.map(r => html`<div><p><span>${r.name}</span><span class="grey">${r.text}</span></p><i style=${`width:${r.v / max * 100}%`}/></div>`)}</div>`; };
const MACRO = {Protein: '#3987e5', Carbs: '#d95926', Fat: '#199e70'};

function Stats() {
  const [id, name, len] = RANGES.find(r => r[0] === ui.range), now = new Date(), T = today(), y = shift(T, -1);
  const get = ks => ks.map(loadDay).filter(isLogged), live = id === 'today';
  const days = live ? [loadDay(T)] : get(span(y, len)), before = live ? get(span(y, 7)) : get(span(shift(y, -len), len));
  const frac = live ? dayFraction(now, settings.start, settings.end) : null;
  const rows = track(days, settings, frac), prev = track(before, settings), n = NUTRIENTS.find(x => x.k === ui.metric);
  const has = days.some(isLogged), split = macroSplit(days), top = sources(days, n.k), times = byTime(days), tsum = times.reduce((s, t) => s + t.v, 0);
  const say = findings(days, rows, amount, k => [0, 6].includes(keyDate(k).getDay()));
  const ks = span(T, live ? 7 : len), took = ks.map(k => creatineOf(loadDay(k)) > 0), run = streak(T, k => shift(k, -1), k => creatineOf(loadDay(k)) > 0);
  return html`<main><div class="top"><h1>Stats</h1></div>
    <div class="pills" style="margin:8px 0 16px">${RANGES.map(r => html`<button class=${'pill ' + (r[0] === id ? 'on' : '')} aria-pressed=${r[0] === id} onClick=${() => go({range: r[0], pick: null})}>${r[1]}</button>`)}</div>
    ${!live && html`<p class="grey" style="margin-bottom:14px">${days.length} of the last ${len} full days logged. Today isn't counted until it's over.</p>`}
    ${!live && !has ? html`<div class="card empty"><p class="grey">Nothing logged in the last ${len} full days. Check back after your first full day.</p></div>` : html`
    <section class="card"><h3>Percent of your goals</h3>
      ${rows.length >= 3 ? html`<${Radar} rows=${rows} prev=${live ? [] : prev} frac=${frac} names=${[live ? 'Eaten so far' : `Last ${len} days`, `The ${len} days before`]}/>
          <p class="hint">Outside the solid ring is over the goal. Orange marks where that matters, so extra protein, fibre and creatine stay blue.${live ? ' Creatine is once a day, so ignore the dashed ring for it.' : ''}</p>`
        : html`<p class="grey" style="margin:8px 0">The radar needs at least three goals. You have ${rows.length}.</p><button class="btn" style="background:var(--raise)" onClick=${() => Native.go('goals')}>Add goals</button>`}</section>
    ${say.length > 0 && html`<h2>What stands out</h2><div class="card">${say.map((x, i) => html`<p style=${i ? 'margin-top:10px' : ''}>${x}</p>`)}</div>`}
    ${rows.length > 0 && html`<h2>Every goal</h2><div class="card tight">${rows.map(r => html`<div class="f"><span class="l">${r.n.name}<small>${goalText(r.n, r.avg)} ${live ? 'so far' : 'a day'}, ${{target: 'aim for', flex: 'around', reach: 'at least', limit: 'max'}[r.n.kind]} ${goalText(r.n, r.goal)}</small></span>
      <span style="text-align:right">${Math.round(r.pct * 100)}%${!live && html`<small>on track ${r.hits} of ${r.days} days</small>`}</span></div>`)}</div>`}`}
    <${Training}/>
    ${settings.weight && html`<${WeightCard}/>`}
    <h2>Trend</h2><div class="pills" style="margin-bottom:12px">${NUTRIENTS.slice(0, 5).map(x => html`<button class=${'pill ' + (n.k === x.k ? 'on' : '')} aria-pressed=${n.k === x.k} onClick=${() => go({metric: x.k})}>${x.name}</button>`)}</div>
    <div class="card"><${Trend} keys=${ks} n=${n} goal=${settings.goals[n.k] || 0}/></div>
    ${has && html`${top.length > 0 && html`<h2>Where your ${n.name.toLowerCase()} ${n.name === 'Calories' || n.name === 'Carbs' ? 'come' : 'comes'} from</h2><div class="card"><${HBars} rows=${top.map(x => ({name: x.name, v: x.v, text: `${Math.round(x.share * 100)}%`}))}/></div>`}
      ${split.length > 0 && html`<h2>Macro split</h2><div class="card"><div class="split" role="img" aria-label=${split.map(p => `${p.name} ${Math.round(p.share * 100)}%`).join(', ')}>${split.map(p => html`<i style=${`flex:${p.share} 0 0;background:${MACRO[p.name]}`}/>`)}</div>
        <div class="stats">${split.map(p => html`<div class="stat"><small><i class="sw" style=${`background:${MACRO[p.name]}`}/>${p.name}</small>${Math.round(p.share * 100)}% <span class="grey">${grams(p.g)} g</span></div>`)}</div><p class="hint">Share of your energy${live ? '' : ', with average grams a day'}</p></div>`}
      ${tsum > 0 && html`<h2>When you eat</h2><div class="card"><${HBars} rows=${times.map(t => ({name: t.name, v: t.v, text: `${energy(t.v)} ${energyUnit()}`}))}/>${!live && html`<p class="hint">Average for a logged day</p>`}</div>`}`}
    ${settings.creatine > 0 && html`<h2>Creatine</h2><div class="card"><p class="read"><b>${took.filter(Boolean).length} of ${ks.length} days</b> <span class="grey">${run > 1 ? `${run} in a row` : ''}</span></p>
      <div class="cal">${ks.map((k, i) => html`<span class=${took[i] ? 'on' : ''} role="img" aria-label=${`${dayName(k)}, ${took[i] ? 'taken' : 'not taken'}`}>${keyDate(k).getDate()}</span>`)}</div></div>`}</main>`;
}

/* ---------- training ---------- */
const mins = h => (h < 1 ? `${Math.round(h * 60)} min` : `${h.toFixed(h < 10 ? 1 : 0).replace('.0', '')} h`);
const perfText = v => (Math.abs(v) < 0.005 ? 'same as usual' : `${Math.round(Math.abs(v) * 1000) / 10}% ${v > 0 ? 'stronger' : 'weaker'}`);
function Training() {
  const st = Native.health(), log = trainingLog(), pairs = log.filter(x => x.perf !== null && x.fuel), links = foodLinks(pairs), [msg, setMsg] = useState(''), [n, setN] = useState(5);
  useEffect(() => { window.onImport = t => setMsg(restore(t)); return () => { window.onImport = null; }; }, []);
  const lifts = training.list.some(w => w.sets), value = (f, v) => (f.k === 'carbs4' ? `${grams(v)} g` : f.k === 'kcal24' ? `${energy(v)} ${energyUnit()}` : mins(v));
  const found = links.filter(f => f.level === 'clear' || f.level === 'hint').sort((a, b) => a.chance - b.chance);
  return html`<h2>Food and training</h2><section class="card">
    ${!training.list.length ? html`<p>See how what you eat lines up with how you train.</p>` : !lifts ? html`<p>${training.list.length} ${training.list.length === 1 ? 'workout' : 'workouts'} found. Your phone only shares when you trained, not the weights. Import your Hevy export to see how each session went.</p>`
      : pairs.length < NEED ? html`<p>${pairs.length} of ${NEED} workouts needed to compare. Each one needs food logged in the day before it, and exercises you've done before.</p>`
      : found.length ? found.map(f => html`<p style="margin-bottom:12px"><b style="font-weight:600">${f.name}</b><br/>${f.level === 'clear' ? 'Clear pattern' : 'Possible pattern'}: around ${value(f, f.high.at)} you were ${perfText(f.high.perf)}, around ${value(f, f.low.at)} you were ${perfText(f.low.perf)}.</p>`)
      : html`<p>No pattern yet across ${pairs.length} workouts. Your food before training doesn't seem to change how it goes.</p>`}
    ${pairs.length >= NEED && html`<p class="hint">Each session is compared with your last three goes at the same exercises. A pattern isn't proof: sleep, stress and getting stronger all play a part.</p>`}
    ${healthNote && html`<p class="hint warn">${healthNote}</p>`}${msg && html`<p class="hint" role="status">${msg}</p>`}
    ${st === 'ask' && html`<button class="btn main" style="margin-top:14px" onClick=${() => Native.healthAsk()}>Connect Health Connect</button>`}
    <button class="btn" style="background:var(--raise);margin-top:10px" onClick=${() => Native.restore()}>${lifts ? 'Import a newer Hevy export' : 'Import from Hevy'}</button>
    <p class="hint">In Hevy: Profile, Settings, Export & Import Data, Export Data, Export Workouts. Then pick that file here.</p></section>
    ${log.length > 0 && html`<div class="card tight" style="margin-top:12px">${log.slice(0, n).map(({w, perf, fuel: f}) => { const d = new Date(w.start), v = volume(w); return html`<div class="f work" key=${w.id}><span class="l">${w.title || w.type.replace(/_/g, ' ')}<small>${dayName(dayKey(d))}, ${clock(`${pad(d.getHours())}:${pad(d.getMinutes())}`)}, ${Math.round((w.end - w.start) / 60000)} min${v ? `, ${Math.round(v).toLocaleString()} kg` : ''}</small>
      <small>${f ? `Before: ${grams(f.carbs4)} g carbs in 4 h${f.since !== null ? `, last meal ${mins(f.since)} earlier` : ''}` : 'Not enough food logged before it'}</small></span>${perf !== null && html`<span class=${perf > 0.005 ? 'good' : 'grey'}>${perf >= 0 ? '+' : '−'}${Math.abs(perf * 100).toFixed(1)}%</span>`}</div>`; })}
      ${log.length > n && html`<button class="more blue" onClick=${() => setN(n + 20)}>Show more</button>`}</div>`}`;
}

/* ---------- setup: goals from your body, day and training ---------- */
const Choice = ({on, name, about, pick}) => html`<button class=${'choice ' + (on ? 'on' : '')} aria-pressed=${on} onClick=${pick}><b>${name}</b>${about && html`<small>${about}</small>`}</button>`;
function Num({id, name, unit, v, set, approx, step, start, lo, hi}) {
  const bad = v !== '' && !(v >= lo && v <= hi);
  return html`<div class="f"><label for=${id}>${name}${bad ? html`<small class="warn">Between ${lo} and ${hi}</small>` : approx && html`<small>About</small>`}</label>
    ${approx ? html`<span class="near"><button aria-label=${`Lower ${name}`} onClick=${() => set(Math.max(lo, (v === '' ? start : Math.round(v / step) * step) - step))}>−</button><b id=${id}>${v === '' ? `${start}` : Math.round(v / step) * step} ${unit}</b><button aria-label=${`Higher ${name}`} onClick=${() => set(Math.min(hi, (v === '' ? start : Math.round(v / step) * step) + step))}>+</button></span>`
      : html`<input id=${id} inputmode="decimal" value=${v} onInput=${e => { const x = parseFloat(e.target.value.replace(',', '.')); if (/[.,]$/.test(e.target.value)) return; set(isFinite(x) ? x : ''); }}/><em>${unit}</em>`}</div>`;
}
function Setup() {
  const old = profile || {}, [step, setStep] = useState(0);
  const [p, setP] = useState({sex: '', age: '', height: '', weight: '', day: 'mix', sessions: 3, approx: true, aim: settings.aim, ...old, fat: null, method: old.fat ? old.fat.method : '', pct: old.fat ? old.fat.pct : '', neck: '', waist: '', hip: '', ...(old.tape || {}), look: null});
  const set = o => setP({...p, ...o});
  // Approximate mode shows a starting value before it is touched, so use what is on screen.
  const near = {age: [p.age, 25, 5], height: [p.height, 175, 5], weight: [p.weight, 75, 5]}, val = k => { const [v, start, by] = near[k]; return p.approx ? (v === '' ? start : Math.round(v / by) * by) : v; };
  const body = {sex: p.sex, age: val('age'), height: val('height'), weight: val('weight'), day: p.day, sessions: p.sessions, aim: p.aim, approx: p.approx};
  const tape = p.method === 'tape' ? tapeFat({sex: p.sex, height: body.height, neck: p.neck, waist: p.waist, hip: p.hip}) : null, m = FAT_METHODS.find(x => x.id === p.method);
  const pct = !m ? null : p.method === 'tape' ? tape : p.method === 'look' ? (p.look === null ? null : lookFat(p.look, p.sex)) : p.pct >= 3 && p.pct <= 60 ? p.pct : null;
  const full = {...body, fat: pct ? {pct, method: p.method} : null}, plan = startingGoals(full), minor = body.age !== '' && body.age < 18;
  const steps = ['Your aim', 'About you', 'Your week', 'Body fat', 'Your goals'], ready = step !== 1 || profileOk(body);
  const finish = use => {
    const log = {...(old.fatLog || {})};
    if (pct) log[today()] = {pct, method: p.method};
    saveProfile({...full, fatLog: log, ...(p.method === 'tape' && tape ? {tape: {neck: p.neck, waist: p.waist, hip: p.hip}} : {})});
    if (use) { const {energy_kcal, ...rest} = plan.goals; saveSettings({aim: p.aim, goals: {...settings.goals, ...rest}}); setCalories(energy_kcal); } else saveSettings({aim: p.aim});
    go({setup: false});
    if (Native.hasKey()) Native.go('diary');
  };
  const cm = {unit: 'cm', approx: false};
  return html`<div class="sheet"><main><div class="top"><button class="round" aria-label="Back" onClick=${() => (step ? setStep(step - 1) : go({setup: false}))}><${Icon} n="back"/></button><h1 style="font-size:22px">${steps[step]}</h1><button class="grey" style="min-height:44px;padding:0 4px" onClick=${() => go({setup: false})}>Skip</button></div>
    <div class="prog" aria-label=${`Step ${step + 1} of 5`}>${steps.map((x, i) => html`<i class=${i <= step ? 'on' : ''}/>`)}</div>
    ${step === 0 && html`<${Choice} on=${p.aim === 'gain'} name="Gain muscle" about="A small calorie surplus, enough to grow without much extra fat" pick=${() => set({aim: 'gain'})}/><${Choice} on=${p.aim === 'same'} name="Stay the same weight" about="Eat about what you burn" pick=${() => set({aim: 'same'})}/>`}
    ${step === 1 && html`<div class="seg" role="group" aria-label="How exact"><button aria-pressed=${p.approx} class=${p.approx ? 'on' : ''} onClick=${() => set({approx: true})}>Approximate</button><button aria-pressed=${!p.approx} class=${p.approx ? '' : 'on'} onClick=${() => set({approx: false, ...(p.approx ? {age: body.age, height: body.height, weight: body.weight} : {})})}>Exact</button></div>
      <p class="hint" style="margin:0 0 14px">${p.approx ? 'Rough numbers are fine to start. Your weight trend corrects them later.' : 'Your weight is also saved as today\'s weigh-in.'}</p>
      ${(found.weight || found.height) && html`<button class="btn" style="margin-bottom:14px" onClick=${() => set({approx: false, age: body.age, height: found.height || body.height, weight: found.weight || body.weight})}>Use ${[found.height && `${found.height} cm`, found.weight && `${found.weight} kg`].filter(Boolean).join(' and ')} from Health Connect</button>`}
      <div class="card tight"><${Num} id="page" name="Age" unit="" v=${p.age} set=${age => set({age})} approx=${p.approx} step=${5} start=${25} lo=${13} hi=${100}/>
        <${Num} id="pht" name="Height" unit="cm" v=${p.height} set=${height => set({height})} approx=${p.approx} step=${5} start=${175} lo=${120} hi=${230}/>
        <${Num} id="pwt" name="Weight" unit="kg" v=${p.weight} set=${weight => set({weight})} approx=${p.approx} step=${5} start=${75} lo=${35} hi=${300}/></div>
      <h2>Sex</h2><p class="hint" style="margin:-6px 0 12px">The formulas differ. Leave it out and it uses the middle.</p><div class="pills">${[['m', 'Male'], ['f', 'Female'], ['', 'Rather not say']].map(([id, t]) => html`<button class=${'pill ' + (p.sex === id ? 'on' : '')} aria-pressed=${p.sex === id} onClick=${() => set({sex: id})}>${t}</button>`)}</div>
      ${minor && html`<p class="hint warn">These formulas are for adults. If you're under 18, set goals with a doctor or dietitian instead.</p>`}`}
    ${step === 2 && html`<p class="grey" style="margin-bottom:12px">Outside the gym, most days are</p>${DAYS.map(d => html`<${Choice} on=${p.day === d.id} name=${d.name} about=${d.about} pick=${() => set({day: d.id})}/>`)}
      <h2>Gym sessions a week</h2><div class="pills">${[0, 1, 2, 3, 4, 5, 6, 7].map(x => html`<button class=${'pill num ' + (p.sessions === x ? 'on' : '')} aria-pressed=${p.sessions === x} onClick=${() => set({sessions: x})}>${x}</button>`)}</div>`}
    ${step === 3 && html`<p class="grey" style="margin-bottom:12px">Optional. A measured number sharpens your calorie estimate a little.</p>
      ${found.fat && html`<button class="btn" style="margin-bottom:12px" onClick=${() => set({method: 'scale', pct: found.fat})}>Use ${found.fat}% from Health Connect</button>`}
      <${Choice} on=${!p.method} name="Skip this" pick=${() => set({method: ''})}/>
      ${FAT_METHODS.filter(x => x.id !== 'tape' || p.sex).map(x => html`<${Choice} on=${p.method === x.id} name=${x.name} about=${`${x.about} Usually within ${x.give} points.`} pick=${() => set({method: x.id})}/>
        ${p.method === x.id && html`<div class="inset">${x.input ? html`<div class="card tight"><${Num} id="pfat" name="Body fat" unit="%" v=${p.pct} set=${v => set({pct: v})} lo=${3} hi=${60}/></div>`
          : x.id === 'tape' ? html`<p class="hint" style="margin:0 0 10px">Relaxed, tape snug but not tight. Neck: just below the Adam's apple. Waist: ${p.sex === 'f' ? 'the narrowest point. Hips: the widest point.' : 'level with your belly button.'}</p><div class="card tight"><${Num} id="pn" name="Neck" ...${cm} v=${p.neck} set=${neck => set({neck})} lo=${20} hi=${70}/><${Num} id="pw" name="Waist" ...${cm} v=${p.waist} set=${waist => set({waist})} lo=${40} hi=${200}/>${p.sex === 'f' && html`<${Num} id="ph" name="Hips" ...${cm} v=${p.hip} set=${hip => set({hip})} lo=${50} hi=${220}/>`}</div>
            ${tape ? html`<p style="margin-top:12px"><b style="font-weight:600">About ${tape}%</b> <span class="grey">Measure the same way each time to see change.</span></p>` : p.neck && p.waist && (p.sex !== 'f' || p.hip) ? html`<p class="hint warn">Those numbers don't add up. Check them and try again.</p>` : ''}`
          : html`${FAT_LOOKS.map(([t], i) => html`<${Choice} on=${p.look === i} name=${t} pick=${() => set({look: i})}/>`)}<p class="hint">A guess is only kept as a note. It isn't accurate enough to change your goals.</p>`}</div>`}`)}`}
    ${step === 4 && (plan ? html`<div class="card"><p class="grey">Daily calories</p><p class="read" style="margin:4px 0"><b style="font-size:34px">${energy(plan.goals.energy_kcal)}</b> <span class="grey">${energyUnit()}</span></p><p class="grey">Likely between ${energy(plan.low)} and ${energy(plan.high)}. Staying the same weight should take about ${energy(plan.maintain)}.</p></div>
        <div class="card tight" style="margin-top:12px">${NUTRIENTS.slice(1).filter(x => plan.goals[x.k]).map(x => html`<div class="f"><span class="l">${x.name}<small>${{protein_g: `Anywhere from ${plan.protein[0]} to ${plan.protein[1]} g works`, carbs_g: 'Flexible, fills the rest', fat_g: 'About 28% of calories', fibre_g: 'Australian target. Build up gradually', saturated_fat_g: 'Under 10% of calories', sodium_mg: 'Australian target'}[x.k]}</small></span>${settings.goals[x.k] && Math.round(settings.goals[x.k]) !== plan.goals[x.k] ? html`<span class="grey">${amount(x, settings.goals[x.k])} →</span>` : ''}<b style="font-weight:600">${amount(x, plan.goals[x.k])}</b></div>`)}</div>
        <p class="hint">${plan.usesLean ? 'Based on your lean mass (Cunningham formula), your day and your training.' : 'Based on your size and age (Mifflin-St Jeor formula), your day and your training.'} It's a starting point. After two weeks of weigh-ins, your own trend is better than any formula.</p>
        <p class="hint">If you're pregnant, have a kidney condition or diabetes, or have had an eating disorder, talk to your doctor or a dietitian before using these.</p>
        <button class="btn main" style="margin-top:16px" onClick=${() => finish(true)}>Use these goals</button><button class="btn" onClick=${() => finish(false)}>${Object.values(settings.goals).some(Boolean) ? 'Keep my current goals' : 'I\'ll set my own'}</button>`
      : html`<p class="lead">There isn't enough here to work out goals.</p><button class="btn" onClick=${() => setStep(1)}>Go back</button>`)}
    ${step < 4 && html`<button class="btn main" style="margin-top:24px" disabled=${!ready} onClick=${() => { setStep(step + 1); document.querySelector('.sheet').scrollTo(0, 0); }}>Next</button>`}</main></div>`;
}

/* ---------- feed ---------- */
function Post({k, m}) {
  const [at, setAt] = useState(0), ps = shots(m);
  return html`<article class="post"><button class="posthead" onClick=${() => openMeal(k, m.id)}><strong>${title(m)}</strong>
      <small>${dayName(k)}, ${clock(m.time)}</small>${m.items ? m.items.length > 0 && html`<${MealStats} m=${m}/>` : html`<p class=${m.status === 'working' ? 'grey' : 'fail'}>${m.status === 'working' ? 'Working it out' : 'Not read yet. Tap to retry.'}</p>`}</button>
    ${ps.length > 0 && html`<div class="swipe" onScroll=${e => setAt(Math.round(e.target.scrollLeft / e.target.clientWidth))}>
      ${ps.map((p, i) => html`<img key=${p} loading="lazy" src=${`photo/${p}`} alt=${i ? `Photo ${i + 1}` : title(m)} onClick=${() => openMeal(k, m.id)}/>`)}</div>`}
    ${ps.length > 1 && html`<div class="dots" aria-hidden="true">${ps.map((p, i) => html`<i class=${i === at ? 'on' : ''}/>`)}</div>`}
    ${m.items && summaryOf(m) && html`<p class="cap">${summaryOf(m)}</p>`}</article>`;
}

function Feed() {
  const [n, setN] = useState(12);
  const posts = [];
  let more = false;
  for (const k of allDays().reverse()) {
    if (posts.length >= n) { more = true; break; }
    for (const m of [...loadDay(k).meals].reverse()) if (!ui.grid || m.photos.length) posts.push({k, m});
  }
  useEffect(() => {
    const el = document.getElementById('more');
    if (!el) return;
    const o = new IntersectionObserver(e => { if (e.some(x => x.isIntersecting)) setN(n + 12); }, {rootMargin: '800px'});
    o.observe(el);
    return () => o.disconnect();
  }, [n, more, ui.grid]);
  return html`<main><div class="top"><h1>Feed</h1><button class="round" aria-label=${ui.grid ? 'Show as posts' : 'Show as a photo grid'} onClick=${() => go({grid: !ui.grid})}><${Icon} n=${ui.grid ? 'list' : 'grid'}/></button></div>
    ${!posts.length ? html`<div class="card empty" style="margin-top:12px"><${Icon} n="camera" s=${40}/><p class="grey">${ui.grid ? 'No meal photos yet' : 'Your meals will show up here'}</p><button class="btn main" style="margin-top:16px" onClick=${() => Native.go('camera')}>Add food</button></div>`
      : ui.grid ? html`<div class="grid">${posts.map(({k, m}) => html`<button key=${m.id} aria-label=${`${title(m)}, ${dayName(k)}`} onClick=${() => openMeal(k, m.id)}><img loading="lazy" src=${`thumb/${shots(m)[0]}`} alt=""/></button>`)}</div>`
      : posts.map((p, i) => { const first = !i || posts[i - 1].k !== p.k, d = first && loadDay(p.k), t = d && dayTotals(d);
        return html`${first && html`<div class="dayhead" key=${p.k}><div><b>${dayName(p.k)}</b><small>${energy(t.energy_kcal)} ${energyUnit()}, ${grams(t.protein_g)} g protein</small></div>${isLogged(d) && html`<button class="pill" onClick=${() => { if (!d.review || d.review.status === 'failed') review(p.k); go({review: p.k}); }}>${d.review && d.review.verdict ? 'See review' : 'Review day'}</button>`}</div>`}<${Post} key=${p.m.id} ...${p}/>`; })}
    ${more && html`<div id="more" style="height:1px"/>`}</main>`;
}

/* ---------- one entry ---------- */
const SOURCE = {label: 'From the label', web: 'From a web search', estimate: 'Estimate'};
function Item({m, i, idx}) {
  const [open, setOpen] = useState(false), wrong = faults(i);
  const fix = (n, v) => {
    let x = parseFloat(v.replace(',', '.'));
    x = isFinite(x) && x >= 0 ? x : null;
    if (x !== null && n.k === 'energy_kcal' && settings.kj) x /= 4.184;
    if (x === null && NUTRIENTS.indexOf(n) < 4) return redraw();
    editMeal(ui.mealDay, m.id, d => { d.items[idx].per_basis[n.k] = x; d.items[idx].edited = true; });
  };
  const [q, setQ] = useState(String(+i.quantity.toFixed(2)));
  useEffect(() => setQ(String(+i.quantity.toFixed(2))), [i.quantity]);
  const set = v => { if (isFinite(v) && v >= 0) editMeal(ui.mealDay, m.id, x => { x.items[idx].quantity = Math.round(v * 100) / 100; }); };
  const t = totals([i]);
  return html`<div class="card item"><header><div><strong>${i.name}</strong><p class="why">${i.how_worked_out}</p></div>
      ${m.items.length > 1 && html`<button class="round" style="background:none;margin:-10px -10px 0 0" aria-label=${`Remove ${i.name}`} onClick=${() => editMeal(ui.mealDay, m.id, x => { x.items.splice(idx, 1); })}><${Icon} n="close" s=${20}/></button>`}</header>
    <div class="step"><button aria-label="Less" onClick=${() => set(Math.max(0, i.quantity - 0.5))}>−</button>
      <input inputmode="decimal" aria-label="How many" value=${q} onInput=${e => setQ(e.target.value)} onBlur=${() => { const v = parseFloat(q.replace(',', '.')); isFinite(v) && v >= 0 ? set(v) : setQ(String(i.quantity)); }}/>
      <button aria-label="More" onClick=${() => set(i.quantity + 0.5)}>+</button><span>× ${i.basis}</span></div>
    <div class="stats"><div class="stat"><small>${settings.kj ? 'Energy' : 'Calories'}</small>${energy(t.energy_kcal)}${settings.kj ? ' kJ' : ''}</div>
      ${NUTRIENTS.slice(1, 4).map(n => html`<div class="stat"><small>${n.name}</small>${amount(n, t[n.k])}</div>`)}</div>
    <span class=${'tag ' + (i.confidence === 'low' ? 'warn' : '')}>${SOURCE[i.source]}${i.confidence === 'low' ? ', worth checking' : ''}</span>
    <p class="why">${i.edited ? 'Numbers changed by you' : i.source_detail}</p>
    ${wrong.map(f => html`<p class="hint warn">Looks misread: ${f}.</p>`)}
    <button class="more blue" aria-expanded=${open} onClick=${() => setOpen(!open)}>${open ? 'Hide numbers' : 'See and fix all numbers'}</button>
    ${open && html`<p class="hint" style="margin-top:0">For ${i.basis}</p>${NUTRIENTS.map(n => { const v = i.per_basis[n.k], id = `${m.id}-${idx}-${n.k}`; return html`<div class="f" key=${n.k}><label for=${id}>${n.name}${n.k === 'sugar_g' ? html`<small>Part of carbs</small>` : n.k === 'saturated_fat_g' ? html`<small>Part of fat</small>` : ''}</label>
      <input id=${id} key=${String(v)} inputmode="decimal" placeholder="Unknown" defaultValue=${v === null || v === undefined ? '' : String(+(n.k === 'energy_kcal' && settings.kj ? v * 4.184 : v).toFixed(1))} onChange=${e => fix(n, e.target.value)}/><em>${n.k === 'energy_kcal' ? energyUnit() : n.unit}</em></div>`; })}`}</div>`;
}

function Meal({m}) {
  const [note, setNote] = useState(m.note), [sure, setSure] = useState(false);
  const busy = m.status === 'working', up = MODELS[MODELS.findIndex(x => x.id === (m.model || settings.model)) + 1];
  useEffect(() => { window.onDictate = t => setNote(n => (n.trim() ? `${n.trim()} ${t}` : t)); return () => { window.onDictate = null; }; }, []);
  const cover = shots(m)[0];
  const again = model => { editMeal(ui.mealDay, m.id, x => { x.note = note.trim(); }); work(ui.mealDay, m.id, model); };
  return html`<div class="sheet"><main><div class="top"><button class="round" aria-label="Back" onClick=${() => go({meal: null})}><${Icon} n="back"/></button><h1 style="font-size:22px">${title(m)}</h1>${busy && html`<span class="spin"/>`}</div>
    ${m.photos.length > 0 && html`<div class="photos">${shots(m).map((p, i) => html`<div key=${p}><img src=${`photo/${p}`} alt=${`Photo ${i + 1}`}/>${m.photos.length > 1 && (p === cover ? html`<span class="pick">Meal photo</span>`
      : html`<button class="pick" onClick=${() => editMeal(ui.mealDay, m.id, x => { x.cover = p; x.coverPicked = true; })}>Use as meal photo</button>`)}</div>`)}</div>`}
    ${m.error && html`<p class="fail">${m.error}</p>`}
    ${m.problem && html`<p class="hint warn">${m.problem}</p>`}
    ${asksFat(m) && html`<${FatAsk} k=${ui.mealDay} m=${m}/>`}
    ${(m.items || []).map((i, idx) => html`<${Item} key=${i.name + idx} m=${m} i=${i} idx=${idx}/>`)}
    <div class="card tight item"><div class="f"><label for="nm">Title</label><input id="nm" class="wide" value=${m.name || ''} placeholder="Named for you" onChange=${e => { const v = e.target.value.trim(); if (v) editMeal(ui.mealDay, m.id, x => { x.name = v; x.named = true; }); }}/></div><div class="f"><label for="tm">Eaten at</label><input id="tm" type="time" value=${m.time} onChange=${e => e.target.value && editMeal(ui.mealDay, m.id, x => { x.time = e.target.value; })}/></div></div>
    <h2>${m.items ? 'Not right?' : 'Try again'}</h2>
    <div class="dictate"><textarea class="text" aria-label="Note" placeholder="Tell it what to fix, e.g. it was 3 servings" value=${note} onInput=${e => setNote(e.target.value)}/><button class="round" aria-label="Dictate a note" onClick=${() => Native.dictate()}><${Icon} n="mic"/></button></div>
    <div style="margin-top:10px"><button class="btn main" disabled=${busy} onClick=${() => again(m.model)}>${busy ? 'Working it out' : 'Work it out again'}</button>
      ${up && html`<button class="btn" disabled=${busy} onClick=${() => again(up.id)}>Try with ${up.name}, a stronger model</button>`}
      ${m.items && m.items.length > 0 && html`<button class="btn" onClick=${() => { const id = logAgain(m); go({...CLOSED, undo: {id, name: m.name}}); Native.go('diary'); }}>Log it again now</button>`}
      <button class="btn bad" onClick=${() => {
        if (!sure) return setSure(true);
        removeMeal(ui.mealDay, m.id);
        go({meal: null});
      }}>${sure ? 'Tap again to delete' : 'Delete entry'}</button></div></main></div>`;
}

/* ---------- goals and settings ---------- */
function Goals() {
  const [key, setKey] = useState(''), [has, setHas] = useState(Native.hasKey()), [bad, setBad] = useState('');
  const crash = Native.crash(), [msg, setMsg] = useState('');
  useEffect(() => { window.onImport = t => setMsg(restore(t)); return () => { window.onImport = null; }; }, []);
  const setGoal = (n, v) => {
    let x = parseFloat(v.replace(',', '.'));
    x = isFinite(x) && x > 0 ? x : 0;
    if (n.k === 'energy_kcal' && settings.kj) x /= 4.184;
    if (n.k === 'energy_kcal') setCalories(x); else saveSettings({goals: {...settings.goals, [n.k]: x}});
  };
  const shown = n => { const v = settings.goals[n.k]; return v ? String(Math.round(n.k === 'energy_kcal' && settings.kj ? v * 4.184 : v)) : ''; };
  const save = () => {
    if (!/^sk-ant-/.test(key.trim())) return setBad('Anthropic keys start with sk-ant-');
    if (!Native.setKey(key)) return setBad("Couldn't save the key on this device");
    setKey(''); setBad(''); setHas(true);
  };
  return html`<main><div class="top"><h1>${has ? 'Goals' : 'Set up'}</h1></div>
    ${!has && html`<p class="lead">Add your Anthropic API key and a goal or two, then start taking photos.</p>`}
    <h2>Anthropic API key</h2>
    ${has ? html`<div class="card tight"><div class="f"><span class="l">Key saved<small>${WEB ? 'Encrypted in this browser' : 'Encrypted on this phone'}</small></span><button class="bad" style="min-height:44px" onClick=${() => { Native.setKey(''); setHas(false); }}>Remove</button></div></div>`
      : html`<input class="text" type="password" autocomplete="off" aria-label="Anthropic API key" placeholder="sk-ant-..." value=${key} onInput=${e => setKey(e.target.value)}/>
        ${bad && html`<p class="fail">${bad}</p>`}<button class="btn main" style="margin-top:10px" disabled=${!key.trim()} onClick=${save}>Save key</button>
        <p class="hint">Make one at <a href="https://platform.claude.com/settings/keys">platform.claude.com</a>. Requests need credits on your account. Set a spend limit there too.</p>`}
    <h2>About you</h2>
    <div class="card">${profile ? html`<p>${[`${profile.approx ? 'About ' : ''}${profile.weight} kg`, `${profile.height} cm`, profile.fat && `${profile.fat.method === 'look' ? 'roughly ' : ''}${profile.fat.pct}% body fat`].filter(Boolean).join(', ')}</p>${Object.keys(profile.fatLog || {}).length > 1 ? html`<p class="hint">Body fat: ${Object.entries(profile.fatLog).sort().slice(-4).map(([k, f]) => `${dayName(k)} ${f.pct}% (${FAT_METHODS.find(x => x.id === f.method).name.toLowerCase()})`).join(', ')}. Only compare the same method.</p>` : ''}` : html`<p>Work out goals from your size, day and training.</p>`}
      <button class="btn" style="background:var(--raise);margin-top:12px" onClick=${() => go({setup: true})}>${profile ? 'Update and redo my goals' : 'Work out my goals'}</button></div>
    <h2>Daily goals</h2>
    <div class="card tight">${NUTRIENTS.map(n => html`<div class="f"><label for=${n.k}>${n.name}<small>${{target: 'Aim for', flex: 'Around, flexible', reach: 'At least', limit: 'No more than'}[n.kind]}</small></label>
      <input id=${n.k} key=${n.k + settings.kj} inputmode="decimal" placeholder="None" defaultValue=${shown(n)} onChange=${e => setGoal(n, e.target.value)}/><em>${n.k === 'energy_kcal' ? energyUnit() : n.unit}</em></div>`)}</div>
    <h2>Weight</h2>
    <div class="card tight"><div class="f"><label for="wt">Track weight</label><input id="wt" type="checkbox" checked=${settings.weight} onChange=${e => saveSettings({weight: e.target.checked})}/></div></div>
    ${settings.weight && html`<div class="pills" style="margin-top:12px">${[['gain', 'Gain muscle'], ['same', 'Stay the same']].map(([id, name]) => html`<button class=${'pill ' + (settings.aim === id ? 'on' : '')} aria-pressed=${settings.aim === id} onClick=${() => saveSettings({aim: id})}>${name}</button>`)}</div>
      <p class="hint">${settings.aim === 'gain' ? 'Aims for 0.25 to 0.5% of your weight a week. Faster than that tends to add fat, not extra muscle.' : 'Aims to keep your weekly average steady.'}</p>`}
    <h2>Creatine</h2>
    <div class="card tight"><div class="f"><label for="cr">Track creatine</label><input id="cr" type="checkbox" checked=${settings.creatine > 0} onChange=${e => saveSettings({creatine: e.target.checked ? 5 : 0})}/></div>
      ${settings.creatine > 0 && html`<div class="f"><label for="cd">Daily dose</label><input id="cd" inputmode="decimal" defaultValue=${String(settings.creatine)} onChange=${e => { const v = parseFloat(e.target.value.replace(',', '.')); if (v > 0) saveSettings({creatine: v}); else e.target.value = settings.creatine; }}/><em>g</em></div>`}</div>
    <h2>Foods you avoid</h2>
    <input class="text" aria-label="Foods you avoid" placeholder="Allergies, dislikes, diet" defaultValue=${settings.avoid} onChange=${e => saveSettings({avoid: e.target.value.trim()})}/>
    <p class="hint">Used when it suggests what to eat.</p>
    <h2>Eating day</h2>
    <div class="card tight"><div class="f"><label for="st">First food</label><input id="st" type="time" value=${settings.start} onChange=${e => e.target.value && saveSettings({start: e.target.value})}/></div>
      <div class="f"><label for="en">Last food</label><input id="en" type="time" value=${settings.end} onChange=${e => e.target.value && saveSettings({end: e.target.value})}/></div></div>
    <p class="hint">${minutes(settings.end) <= minutes(settings.start) ? 'Last food needs to be later than first food.' : 'Pace is a rough guide from an even spread across these hours. What counts is the day\'s total, so it only flags a gap late in the day.'}</p>
    <h2>Reading photos</h2>
    <div class="pills">${MODELS.map(x => html`<button class=${'pill ' + (settings.model === x.id ? 'on' : '')} aria-pressed=${settings.model === x.id} onClick=${() => saveSettings({model: x.id})}>${x.name}</button>`)}</div>
    <p class="hint">Haiku is the cheapest. You can re-check any entry with a stronger one.</p>
    <div class="card tight" style="margin-top:14px"><div class="f"><label for="ws">Search the web when there's no label<small>Costs about 1 US cent a search</small></label><input id="ws" type="checkbox" checked=${settings.search} onChange=${e => saveSettings({search: e.target.checked})}/></div>
      <div class="f"><label for="kj">Show kilojoules</label><input id="kj" type="checkbox" checked=${settings.kj} onChange=${e => saveSettings({kj: e.target.checked})}/></div></div>
    ${has && html`<h2>Your data</h2><button class="btn" onClick=${exportAll}>Export everything as JSON</button><button class="btn" onClick=${() => Native.restore()}>Restore from an export</button>${msg && html`<p class="hint" role="status">${msg}</p>`}<p class="hint">${WEB ? "Your diary lives in this browser only. Clearing this site's data deletes it, so export now and then." : 'App updates keep your diary. Uninstalling deletes it, so export first.'} Exports don't include photos.</p><p class="hint">Meals and photos stay on this device. Each entry's photos and note go to Anthropic to be read.</p>`}
    ${crash && html`<h2>Last crash</h2><pre class="card">${crash}</pre>`}
    <p class="hint" style="margin-top:28px">Forkcast ${window.APP_VERSION || ''}</p></main>`;
}

function App() {
  const [, tick] = useState(0);
  redraw = () => tick(n => n + 1);
  useEffect(() => { const t = setInterval(redraw, 60000); return () => clearInterval(t); }, []);
  const meal = ui.meal && loadDay(ui.mealDay).meals.find(m => m.id === ui.meal);
  return html`${ui.tab === 'goals' ? html`<${Goals}/>` : ui.tab === 'feed' ? html`<${Feed}/>` : ui.tab === 'stats' ? html`<${Stats}/>` : html`<${Diary}/>`}${meal && ui.tab !== 'goals' && html`<${Meal} key=${meal.id} m=${meal}/>`}${ui.plan && plan && html`<${Plan}/>`}${ui.review && html`<${Review} k=${ui.review}/>`}${ui.setup && html`<${Setup}/>`}`;
}

window.onTab = tab => { if (tab !== ui.tab || sheetOpen()) go({tab, ...CLOSED}); };
window.onBack = () => { if (!sheetOpen()) return false; go({...CLOSED}); return true; };
window.onResumeApp = () => { syncHealth(); redraw(); };


showPlan = () => go({...CLOSED, plan: true});
if (!Native.hasKey() && !profile && !Object.values(settings.goals).some(Boolean)) ui.setup = true;
render(html`<${App}/>`, document.getElementById('app'));
onQueue();
