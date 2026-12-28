const N=require('../core/nutrition.js'),A=require('assert');
const item={name:'Weet-Bix',count_seen:5,how_worked_out:'5 biscuits, label serving is 2',basis:'1 serving (30 g)',quantity:2.5,energy:447,energy_unit:'kJ',protein_g:3.7,carbs_g:20.1,fat_g:.4,saturated_fat_g:.1,sugar_g:1,fibre_g:3.3,sodium_mg:null,source:'label',source_detail:'Photo 2',confidence:'high'};
const ok=(items,extra={})=>({status:200,body:JSON.stringify({stop_reason:'end_turn',content:[{type:'text',text:JSON.stringify({meal_name:'x',items,problem:''})}],usage:{},...extra})});
const opts={model:'claude-haiku-5-5',search:true,country:'AU',timezone:'Australia/Brisbane'},meal={photos:['a','b'],note:'I ate 3'};
(async()=>{
 let r=await N.analyse(meal,opts,async()=>ok([item])); let t=N.totals(r.items);
 A(Math.abs(t.energy_kcal-447/4.184*2.5)<1e-9); A.equal(t.protein_g,9.25); A.equal(t.sodium_mg,0); A.equal(r.items[0].per_basis.sodium_mg,null);
 // pause_turn continues with the assistant content, search count is kept
 let n=0;r=await N.analyse(meal,opts,async ({body:q})=>{n++;if(n===1)return{status:200,body:JSON.stringify({stop_reason:'pause_turn',content:[{type:'server_tool_use'}],usage:{server_tool_use:{web_search_requests:1}}})};A.equal(q.messages.length,2);return ok([{...item,source:'web'}])});
 A.equal(r.items[0].source,'web');
 r=await N.analyse(meal,opts,async()=>ok([{...item,source:'web'}])); A.equal(r.items[0].source,'estimate');
 for(const [s,b,re] of [[401,'{"error":{"message":"x"}}',/API key/],[0,'No internet connection',/No internet/],[400,'{"error":{"message":"credit balance too low"}}',/credit/],[529,'<html>',/busy/]]) await A.rejects(N.analyse(meal,opts,async()=>({status:s,body:b})),re);
 await A.rejects(N.analyse(meal,opts,async()=>ok([])),/No food/);
 const q=N.buildRequest(meal,opts); A.equal(q.messages[0].content.filter(c=>c.type==='photo').length,2);
 const s=JSON.stringify(q.output_config); A(!/minimum|oneOf|nullable/.test(s));
 const at=h=>N.dayFraction(new Date(2026,11,28,h),'07:00','21:00'); A.equal(at(14),.5);A.equal(at(5),0);A.equal(at(23),1);
 const P=(...a)=>N.pace(...a).state;
 A.equal(P('reach',40,150,.5),'behind');A.equal(P('reach',75,150,.5),'on');A.equal(P('reach',150,150,.5),'hit');A.equal(P('reach',100,150,null),'short');
 A.equal(P('target',2300,2000,.5),'over');A.equal(P('target',1500,2000,.5),'ahead');A.equal(P('target',1950,2000,null),'hit');A.equal(P('limit',500,2000,.5),'under');A.equal(P('limit',2001,2000,1),'over');
 const m3={photos:['a','b','c'],note:''},rq=c=>N.analyse(m3,opts,async()=>({status:200,body:JSON.stringify({stop_reason:'end_turn',usage:{},content:[{type:'text',text:JSON.stringify({meal_name:'x',items:[item],meal_photo:c,problem:''})}]})}));
 A.equal((await rq(2)).cover,'b');A.equal((await rq(9)).cover,'a');A.equal((await rq(null)).cover,'a');A.equal((await N.analyse({photos:[],note:'x'},opts,async()=>ok([item]))).cover,null);
 console.log('logic ok');
})().catch(e=>{console.error(e);process.exit(1)});
