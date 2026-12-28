// How one day's eating changes the next.
const C=require('../core/carry.js'),A=require('assert'),d=(ago,kcal,whole=true)=>({k:'x'+ago,ago,kcal,goal:2800,whole}),k=(...p)=>C.carryOver(p,2800).kcal;
A.equal(k(d(1,3000)),0,'inside the range');A.equal(k(d(1,4000)),-230,'beyond the range, over four days');A.equal(k(d(4,4000)),-230);A.equal(k(d(5,4000)),0);A.equal(k(d(1,9000)),-280,'capped');
A.equal(k(d(1,1800)),180);A.equal(k(d(1,900,false)),0,'a half-logged day is not a small day');A.equal(k(d(1,4000),d(2,1600)),0,'they cancel');A.equal(k(d(1,0)),0);
A.equal(C.carryOver([{...d(1,2500),goal:1500}],1500).kcal,0,'never cuts an already low goal');
A.deepEqual(C.shiftGoals({energy_kcal:2800,protein_g:150,carbs_g:330,fat_g:85},-230),{energy_kcal:2570,protein_g:150,carbs_g:290,fat_g:77});
// sticking to the lowered goal is not itself counted as a small day
A.equal(k(d(1,2570),d(2,4000)),-230);
console.log('carry ok');
