'use strict';
/* The web connector: camera screen, storage, key, API calls and navigation for the browser.
   See core/connector.js for the contract. */
const $ = id => document.getElementById(id);
const crashed = e => { try { localStorage.setItem('servings.crash', String((e && (e.stack || e.message)) || e).slice(0, 4000)); } catch (x) { /* storage blocked */ } };
addEventListener('error', e => crashed(e.error || e.message));
addEventListener('unhandledrejection', e => crashed(e.reason));
function toast(s) { $('toast').textContent = s; $('toast').classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => $('toast').classList.remove('on'), 3500); }

/* ---------- storage ---------- */
const dbReady = new Promise((ok, no) => {
  const r = indexedDB.open('servings', 1);
  r.onupgradeneeded = () => ['data', 'photos', 'vault'].forEach(s => r.result.createObjectStore(s));
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function tx(store, mode, fn) {
  const t = (await dbReady).transaction(store, mode), req = fn(t.objectStore(store));
  return new Promise((ok, no) => { t.oncomplete = () => ok(req && req.result); t.onerror = t.onabort = () => no(t.error || new Error('Storage failed')); });
}
const mem = {}, have = new Set();   // app.js reads synchronously, so days are held here and written through
let hasKey = false, booted = false, tab = 'camera';
const peers = 'BroadcastChannel' in window ? new BroadcastChannel('servings') : null;
if (peers) peers.onmessage = e => {  // the same diary open in another tab changed something
  const {name, json} = e.data;
  mem[name] = json;
  if (booted) onStored(name, json);
};

/* ---------- API key: AES-GCM with a key the browser won't let any script read out ---------- */
async function secret() {
  let k = await tx('vault', 'readonly', s => s.get('aes'));
  if (!k) { k = await crypto.subtle.generateKey({name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']); await tx('vault', 'readwrite', s => s.put(k, 'aes')); }
  return k;
}
let keySaved = Promise.resolve();
async function storeKey(k) {
  if (!k) return tx('vault', 'readwrite', s => s.delete('key'));
  const iv = crypto.getRandomValues(new Uint8Array(12)), data = await crypto.subtle.encrypt({name: 'AES-GCM', iv}, await secret(), new TextEncoder().encode(k));
  return tx('vault', 'readwrite', s => s.put({iv, data}, 'key'));
}
async function apiKey() {
  await keySaved;
  const v = await tx('vault', 'readonly', s => s.get('key'));
  return v ? new TextDecoder().decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv: v.iv}, await secret(), v.data)) : null;
}

/* ---------- Claude ---------- */
const base64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
async function callApi(id, json) {
  let status = 0, out;
  try {
    const key = await apiKey();
    if (!key) throw new Error('nokey');
    const {headers, body} = JSON.parse(json);
    for (const m of body.messages) if (Array.isArray(m.content)) for (let i = 0; i < m.content.length; i++) {
      if (m.content[i].type !== 'photo') continue;
      const blob = await tx('photos', 'readonly', s => s.get(m.content[i].id));
      if (!blob) throw new Error('A photo for this entry is missing');
      m.content[i] = {type: 'image', source: {type: 'base64', media_type: 'image/jpeg', data: await base64(blob)}};
    }
    const r = await fetch('https://api.anthropic.com/v1/messages', {method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout ? AbortSignal.timeout(240000) : undefined,
      headers: {...headers, 'x-api-key': key, 'anthropic-dangerous-direct-browser-access': 'true'}});
    out = await r.text();
    status = r.status;
  } catch (e) {
    status = 0;
    out = e.name === 'TimeoutError' ? 'timeout' : e instanceof TypeError ? (navigator.onLine ? "Couldn't reach Anthropic" : 'offline') : e.message;
  }
  onApi(id, status, out);
}

/* ---------- photos ---------- */
const canvasBlob = c => new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('No picture'))), 'image/jpeg', 0.88));
/** Shrinks to 2048 px, stores it, and shows it in the strip. Redrawing also drops location data. */
async function addPhoto(src, w, h) {
  const k = Math.min(1, 2048 / Math.max(w, h)), c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  const blob = await canvasBlob(c), id = crypto.randomUUID();
  await tx('photos', 'readwrite', s => s.put(blob, id));
  have.add(id);
  draft.photos.push(id);
  const b = document.createElement('button'), img = new Image();
  img.src = URL.createObjectURL(blob); img.alt = '';
  b.setAttribute('aria-label', `Remove photo ${draft.photos.length}`);
  b.append(img);
  b.onclick = () => { draft.photos.splice(draft.photos.indexOf(id), 1); URL.revokeObjectURL(img.src); b.remove(); Native.deletePhoto(id); refresh(); };
  $('thumbs').append(b);
  refresh();
  $('thumbs').scrollLeft = 1e6;
}
async function busy(fn) { draft.saving++; refresh(); try { await fn(); } catch (e) { toast(e && e.name === 'QuotaExceededError' ? 'This browser is out of storage' : "Couldn't save that photo"); } draft.saving--; refresh(); }

/* ---------- capture screen ---------- */
const draft = {photos: [], saving: 0, ask: false};
let stream = null, starting = false;
function refresh() {
  const ok = !draft.saving && (draft.ask || draft.photos.length || $('cnote').value.trim());
  $('clog').disabled = !ok;
  $('shutter').disabled = !!draft.saving || !stream;
  $('thumbs').hidden = !draft.photos.length;
}
function setMode(ask) {
  draft.ask = ask;
  $('mfood').classList.toggle('on', !ask); $('mask').classList.toggle('on', ask);
  $('mfood').setAttribute('aria-pressed', !ask); $('mask').setAttribute('aria-pressed', ask);
  $('cnote').placeholder = ask ? 'Snap your fridge. Feel like anything?' : 'How much? e.g. I ate 3 servings';
  $('clog').textContent = ask ? 'Ask' : 'Log it';
  refresh();
}
function camMessage(s) { $('cammsg').hidden = !s; $('cammsg').textContent = s || ''; }
async function startCamera() {
  if (stream || starting || tab !== 'camera' || document.hidden) return;
  if (!navigator.mediaDevices) return camMessage("This browser can't open the camera here.\n\nUse the photo button or type what you ate.");
  starting = true;
  try {
    const s = await navigator.mediaDevices.getUserMedia({audio: false, video: {facingMode: {ideal: 'environment'}, width: {ideal: 2560}, height: {ideal: 1920}}});
    if (tab !== 'camera' || document.hidden) s.getTracks().forEach(t => t.stop());
    else {
      stream = s;
      $('video').srcObject = s;
      camMessage(null);
      const t = s.getVideoTracks()[0], caps = t.getCapabilities ? t.getCapabilities() : {};
      $('torch').hidden = !caps.torch;
      $('torch').setAttribute('aria-pressed', false);
      t.onended = () => { stopCamera(); startCamera(); };
    }
  } catch (e) {
    camMessage(e.name === 'NotAllowedError' ? "Camera access is off. Allow it for this site in your browser, then tap here.\n\nYou can also use the photo button or type what you ate."
      : "The camera is unavailable. Tap to try again.\n\nYou can also use the photo button or type what you ate.");
  }
  starting = false;
  refresh();
}
function stopCamera() { if (stream) stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); stream = null; $('video').srcObject = null; refresh(); }
$('cammsg').onclick = startCamera;
$('mfood').onclick = () => setMode(false);
$('mask').onclick = () => setMode(true);
$('cnote').oninput = refresh;
$('torch').onclick = async () => {
  const on = $('torch').getAttribute('aria-pressed') !== 'true';
  try { await stream.getVideoTracks()[0].applyConstraints({advanced: [{torch: on}]}); $('torch').setAttribute('aria-pressed', on); } catch (e) { toast("Couldn't switch the torch"); }
};
$('shutter').onclick = () => {
  const v = $('video');
  if (!v.videoWidth) return toast("The camera isn't ready yet");
  $('blink').classList.remove('go'); void $('blink').offsetWidth; $('blink').classList.add('go');
  busy(() => addPhoto(v, v.videoWidth, v.videoHeight));
};
$('cgal').onclick = () => $('fphotos').click();
$('fphotos').onchange = async e => {
  const files = [...e.target.files];
  e.target.value = '';
  for (const f of files) await busy(async () => {
    const url = URL.createObjectURL(f), img = new Image();
    try { img.src = url; await img.decode(); await addPhoto(img, img.naturalWidth, img.naturalHeight); } finally { URL.revokeObjectURL(url); }
  });
};
$('clog').onclick = () => {
  const q = readQueue();
  q.push({photos: draft.photos, note: $('cnote').value.trim(), ask: draft.ask, at: Date.now()});
  try { localStorage.setItem('servings.queue', JSON.stringify(q)); } catch (e) { return toast("Couldn't save that entry"); }
  draft.photos = [];
  $('thumbs').textContent = '';
  $('cnote').value = '';
  setMode(false);
  show('diary');
  if (booted) onQueue();
  // Ask the browser not to clear the diary when space runs low. It decides, usually yes once installed.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
};
const readQueue = () => { try { return JSON.parse(localStorage.getItem('servings.queue')) || []; } catch (e) { return []; } };

/* ---------- dictation, where the browser has it ---------- */
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
function dictate(done, button) {
  if (rec) return rec.stop();
  rec = new Speech();
  rec.lang = navigator.language;
  if (button) button.classList.add('listening');
  toast('Listening');
  rec.onresult = e => done(e.results[0][0].transcript);
  rec.onerror = e => { if (e.error !== 'aborted') toast(e.error === 'not-allowed' ? 'Microphone access is off for this site' : "Didn't catch that"); };
  rec.onend = () => { rec = null; if (button) button.classList.remove('listening'); };
  rec.start();
}
$('cmic').hidden = !Speech;
$('cmic').onclick = () => dictate(t => { const o = $('cnote').value.trim(); $('cnote').value = o ? `${o} ${t}` : t; refresh(); }, $('cmic'));

/* ---------- tabs and the back button ---------- */
function show(name) {
  tab = name;
  const cam = name === 'camera';
  document.querySelectorAll('#nav button').forEach(b => (b.dataset.tab === name ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  $('capture').hidden = !cam;
  $('app').hidden = cam;
  if (cam) startCamera(); else { stopCamera(); if (booted) onTab(name); }
}
$('nav').onclick = e => { const b = e.target.closest('button'); if (b) show(b.dataset.tab); };
// Opening a meal or ideas adds one history step, so the phone's back button closes it instead of leaving.
window.onNav = () => {
  const open = sheetOpen(), marked = !!(history.state && history.state.sheet);
  if (open && !marked) history.pushState({sheet: true}, '');
  else if (!open && marked) history.back();
};
addEventListener('popstate', () => { if (booted && !(history.state && history.state.sheet)) onBack(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) stopCamera(); else { startCamera(); if (booted) onResumeApp(); } });

window.Native = {
  web: true,
  read: n => (n in mem ? mem[n] : null),
  write: (n, json) => {
    mem[n] = json;
    tx('data', 'readwrite', s => s.put(json, n)).catch(() => toast("Couldn't save. This browser may be out of storage."));
    if (peers) peers.postMessage({name: n, json});
    return true;
  },
  list: () => JSON.stringify(Object.keys(mem).sort()),
  hasKey: () => hasKey,
  setKey: k => { hasKey = !!k; keySaved = storeKey(k.trim()).catch(() => { hasKey = false; toast("Couldn't save the key"); redraw(); }); return true; },
  country: () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone.startsWith('Australia/') ? 'AU' : new Intl.Locale(navigator.language).region || ''; } catch (e) { return ''; } },
  takeQueue: () => { const q = JSON.stringify(readQueue()); localStorage.removeItem('servings.queue'); return q; },
  tab: () => (tab === 'camera' ? 'diary' : tab),
  go: show,
  ask: () => { setMode(true); show('camera'); },
  api: callApi,
  dictate: () => (Speech ? dictate(t => window.onDictate && onDictate(t)) : toast("This browser can't take dictation. Use the mic on your keyboard.")),
  hasPhoto: id => have.has(id),
  deletePhoto: id => { have.delete(id); tx('photos', 'readwrite', s => s.delete(id)).catch(() => {}); },
  health: () => 'none',   // browsers can't reach Health Connect
  healthAsk: () => {},
  healthRead: days => {},
  crash: () => localStorage.getItem('servings.crash'),
  export: (name, json) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([json], {type: 'application/json'})); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); },
  restore: () => $('fjson').click(),
};
$('fjson').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f && window.onImport) onImport(await f.text()); };

/* ---------- start: camera first, diary behind it ---------- */
setMode(false);
const load = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error(`Couldn't load ${src}`)); document.body.append(s); });
/** Photos are served from storage by the service worker, so it has to be in charge before any are shown. */
async function worker() {
  if (!('serviceWorker' in navigator)) return;
  await navigator.serviceWorker.register('sw.js');
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) await Promise.race([new Promise(ok => navigator.serviceWorker.addEventListener('controllerchange', ok, {once: true})), new Promise(ok => setTimeout(ok, 2000))]);
}
(async () => {
  try {
    hasKey = !!(await tx('vault', 'readonly', s => s.getKey('key')));
    show(hasKey ? (new URLSearchParams(location.search).get('open') || 'camera') : 'goals');
    const [names, values, ids] = await Promise.all([tx('data', 'readonly', s => s.getAllKeys()), tx('data', 'readonly', s => s.getAll()), tx('photos', 'readonly', s => s.getAllKeys())]);
    names.forEach((n, i) => { mem[n] = values[i]; });
    ids.forEach(i => have.add(i));
    await worker().catch(crashed);
    for (const s of __SCRIPTS__) await load(s);
    booted = true;
    if (tab !== 'camera' && tab !== ui.tab) onTab(tab); // calling it for the same tab would close the first-run setup
  } catch (e) {
    crashed(e);
    $('app').hidden = false;
    $('app').innerHTML = '<main><h1>Forkcast can\'t start</h1><p class="lead">This browser is blocking storage. Turn off private browsing, or allow site data, then reload.</p></main>';
  }
})();
