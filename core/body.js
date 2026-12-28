'use strict';
/* Pure body maths: body fat, energy needs and starting goals. Formulas are for adults.
   profile = {sex: 'm'|'f'|'', age, height (cm), weight (kg), approx, day, sessions, aim, fat: {pct, method}} */
const log10 = Math.log10;

/** US Navy tape method (Hodgdon and Beckett 1984). All in cm. Null if the numbers can't be a real person. */
function tapeFat({sex, height, neck, waist, hip}) {
  const i = v => v / 2.54, girth = sex === 'f' ? waist + hip - neck : waist - neck;
  if (!(height > 0 && neck > 0 && waist > 0 && girth > 0) || (sex === 'f' && !(hip > 0)) || !sex) return null;
  const pct = sex === 'f' ? 163.205 * log10(i(girth)) - 97.684 * log10(i(height)) - 78.387 : 86.010 * log10(i(girth)) - 70.041 * log10(i(height)) + 36.76;
  return pct >= 3 && pct <= 60 ? Math.round(pct * 10) / 10 : null;
}

/** Ways to get a body fat figure, best first. give: roughly how far out it can be, in points. */
const FAT_METHODS = [
  {id: 'dexa', name: 'DEXA scan', about: 'The most accurate. Costs money at a clinic.', give: 2, input: true},
  {id: 'tape', name: 'Tape measure', about: 'Neck and waist. Free, takes a minute.', give: 4},
  {id: 'calipers', name: 'Skinfold calipers', about: 'Good if someone trained does it.', give: 4, input: true},
  {id: 'scale', name: 'Smart scale or gym machine', about: 'Easy, but swings with how hydrated you are.', give: 5, input: true},
  {id: 'look', name: 'Rough guess', about: 'Pick the closest description.', give: 6},
];
const FAT_LOOKS = [['Very lean, clear muscle lines', 12], ['Lean, some muscle lines', 17], ['Average, few muscle lines', 22], ['Softer, no muscle lines', 28], ['Larger build', 35]];
const lookFat = (n, sex) => FAT_LOOKS[n][1] + (sex === 'f' ? 8 : sex === 'm' ? 0 : 4);

const DAYS = [{id: 'sit', name: 'Mostly sitting', about: 'Desk, study, driving', x: 1.35}, {id: 'mix', name: 'Some walking', about: 'On and off your feet', x: 1.5},
  {id: 'feet', name: 'On my feet', about: 'Retail, hospitality, nursing', x: 1.65}, {id: 'hard', name: 'Physical work', about: 'Trades, labouring', x: 1.85}];

const to = (v, step) => Math.round(v / step) * step;
const profileOk = p => !!p && p.age >= 18 && p.age <= 100 && p.height >= 120 && p.height <= 230 && p.weight >= 35 && p.weight <= 300;

/** Starting goals, or null if there isn't enough to go on. */
function startingGoals(p) {
  if (!profileOk(p)) return null;
  // A measured body fat gives lean mass, which predicts resting energy better. A guess by eye would add error instead.
  const lean = p.fat && p.fat.pct && p.fat.method !== 'look' ? p.weight * (1 - p.fat.pct / 100) : null;
  const rest = lean ? 370 + 21.6 * lean : 10 * p.weight + 6.25 * p.height - 5 * p.age + ({m: 5, f: -161}[p.sex] ?? -78);
  const day = DAYS.find(d => d.id === p.day) || DAYS[1];
  const maintain = rest * day.x + p.sessions * p.weight * 0.45; // about an hour of lifting each
  const extra = p.aim === 'gain' ? Math.min(350, Math.max(150, maintain * 0.09)) : 0, kcal = to(maintain + extra, 50);
  // Above a BMI of 27 protein is set from a reference weight, because fat mass doesn't raise the need for it.
  const base = Math.min(p.weight, 27 * (p.height / 100) ** 2), protein = to(base * 1.8, 5), fat = to(kcal * 0.28 / 9, 5);
  const give = p.approx ? 0.15 : 0.1;
  return {maintain: to(maintain, 50), low: to(kcal * (1 - give), 50), high: to(kcal * (1 + give), 50), usesLean: !!lean,
    protein: [to(base * 1.6, 5), to(base * 2.2, 5)],
    goals: {energy_kcal: kcal, protein_g: protein, carbs_g: to((kcal - protein * 4 - fat * 9) / 4, 5), fat_g: fat, fibre_g: {m: 38, f: 28}[p.sex] || 30, saturated_fat_g: Math.floor(kcal * 0.1 / 9), sodium_mg: 2000}};
}

if (typeof module !== 'undefined') module.exports = {tapeFat, FAT_METHODS, lookFat, DAYS, startingGoals, profileOk};
