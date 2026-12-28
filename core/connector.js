'use strict';
/* The contract between Forkcast and whatever it runs on. A platform provides an object called `Native` with every
   method below. To support a new platform, write these and load the shared files. Nothing in core/ or ui/ should change.

   The platform calls back into the app with:
     onApi(id, status, body)   an answer to Native.api. If status is 0, body is 'nokey', 'offline', 'timeout' or a message
     onQueue()                 something was captured, collect it with takeQueue
     onTab(name)               the person switched to diary, feed, stats or goals
     onBack()                  back was pressed. Returns true if a sheet was closed (sheetOpen() says if one is)
     onResumeApp()             the app came back to the front
     onDictate(text)           dictated words, when a screen asked for them
     onImport(text)            contents of a file picked after restore()
     onHealth(status, json)    after healthAsk (json null) or healthRead (json with workouts, weights, fat, height, or error)
     onStored(name, json)      optional: another window of the same app saved something
   It also serves photo/ID and thumb/ID as JPEGs, and shows its own capture screen. */
const CONNECTOR = {
  // method: number of arguments
  read: 1,        // (name) -> saved JSON text or null
  write: 2,       // (name, json) -> true if saved
  list: 0,        // -> JSON array of saved names
  hasKey: 0,      // -> is an API key saved? The key itself is never handed to the app
  setKey: 1,      // (key) -> true if saved encrypted. '' removes it
  api: 2,         // (id, {headers, body} as JSON): adds the key, swaps {type:'photo', id} for image data, sends only to Anthropic
  takeQueue: 0,   // -> JSON array of captures {photos, note, ask, at}, removing them
  hasPhoto: 1, deletePhoto: 1,
  tab: 0, go: 1,  // current tab, and switch tab
  ask: 0,         // open the capture screen in "What should I eat?" mode
  dictate: 0,     // listen, then call onDictate
  export: 2,      // (filename, json): let the person save a file
  restore: 0,     // let the person pick a file, then call onImport
  health: 0,      // -> 'none' if the platform has no health data, 'ask' if not allowed yet, 'on'
  healthAsk: 0, healthRead: 1,  // ask for access, and read the last N days. Both answer through onHealth
  country: 0,     // -> two-letter country code or ''
  crash: 0,       // -> last crash text or null
};
const missingFromConnector = n => Object.keys(CONNECTOR).filter(k => typeof n[k] !== 'function');
if (typeof module !== 'undefined') module.exports = {CONNECTOR, missingFromConnector};
else if (missingFromConnector(Native).length) throw new Error(`Connector is missing: ${missingFromConnector(Native).join(', ')}`);
