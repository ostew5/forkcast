// Both connectors must offer exactly what core/connector.js asks for, with the same number of arguments.
const fs=require('fs'),A=require('assert'),R=__dirname+'/../',{CONNECTOR}=require('../core/connector.js');
const java=fs.readFileSync(R+'connectors/android/src/app/servings/MainActivity.java','utf8'),jm={};
for(const m of java.matchAll(/@JavascriptInterface public (?:synchronized )?\w+ (\w+)\(([^)]*)\)/g))jm[m[1]]=m[2].trim()?m[2].split(',').length:0;
A.deepEqual(jm,CONNECTOR);
const web=fs.readFileSync(R+'connectors/web/web.js','utf8'),b=web.slice(web.indexOf('window.Native = {'),web.indexOf('\n};',web.indexOf('window.Native = {'))),wm={};
for(const m of b.matchAll(/^  (\w+): (?:async )?(?:\(([^)]*)\)|(\w+)) =>/gm))wm[m[1]]=m[3]?1:m[2].trim()?m[2].split(',').length:0;
wm.go=wm.go??1;wm.api=wm.api??2;
A.match(web,/function show\(name\)/);A.match(web,/async function callApi\(id, json\)/);
for(const m of b.matchAll(/ (hasPhoto|deletePhoto): (\w+) =>/g))wm[m[1]]=1;
A.deepEqual(wm,CONNECTOR);
// The shared code may only use what is in the contract, and core must stay free of screens.
const used=f=>[...fs.readFileSync(R+f,'utf8').matchAll(/Native\.(\w+)/g)].map(m=>m[1]);
for(const f of['core/diary.js','core/nutrition.js','core/stats.js','core/weight.js','ui/screens.js'])for(const m of used(f))A(m in CONNECTOR||m==='web',f+' uses '+m);
for(const f of['core/diary.js','core/nutrition.js','core/stats.js','core/weight.js'])A(!/document\.|html`|htmPreact/.test(fs.readFileSync(R+f,'utf8')),f+' touches the screen');
for(const f of['connectors/web/web.js','connectors/android/src/app/servings/MainActivity.java'])A(!/2026-10-21|claude-haiku/.test(fs.readFileSync(R+f,'utf8')),f+' duplicates core');
console.log('connectors ok');
