import asyncio,json,re
exec(open(__file__.rsplit('/',1)[0]+'/helpers.py').read())
import random; random.seed(4)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(); E=[]
    async def page(files,tab,w=384,key='true'):
      c=await b.new_context(viewport=dict(width=w,height=760),device_scale_factor=2,timezone_id='Australia/Brisbane',locale='en-AU'); g=await c.new_page()
      g.on('pageerror',lambda e:E.append(str(e))); g.on('console',lambda m:E.append(m.text) if m.type=='error' else None)
      async def h(r):
        u=r.request.url.split('servings.invalid/')[1]
        if u[:6] in('photo/','thumb/'): return await r.fulfill(path=f"{R}/test/{u[6:]}.jpg")
        await r.fulfill(path=f'{R}/dist/android/assets/{u}')
      await g.route('https://servings.invalid/**',h); await g.clock.install(time='2026-12-28T15:30:00+10:00')
      await g.add_init_script(MOCK%(json.dumps(files),key,tab)); await g.goto('https://servings.invalid/index.html'); await g.wait_for_timeout(200); return g
    F={'settings':json.dumps(dict(goals=dict(energy_kcal=2800,protein_g=150,carbs_g=330,fat_g=85,fibre_g=30,sodium_mg=2300),start='07:00',end='21:00',kj=False,search=True,model='claude-haiku-5-5'))}
    import datetime
    foods=[('Weet-Bix with milk','08:00',420,18,60,9,7),('Chicken wrap','12:30',610,42,58,20,5),('Protein shake','16:00',240,32,14,5,1),('Beef stir fry with rice','19:00',820,48,95,24,6)]
    for i in range(1,45):
      if i in(6,17,18): continue
      d=(datetime.date(2026,12,28)-datetime.timedelta(i)); k=d.isoformat(); ms=[]
      for n,t,*v in foods:
        s=random.uniform(.7,1.25)*(1.25 if d.weekday()>4 else 1)
        ms.append(dict(id=f'{i}{n}',time=t,note='I ate this',photos=['a'],status='done',name=n,items=[dict(name=n,basis='1 serve',quantity=round(s,2),how_worked_out='',source='label',source_detail='',confidence='high',per_basis=dict(energy_kcal=v[0],protein_g=v[1],carbs_g=v[2],fat_g=v[3],fibre_g=v[4],sugar_g=8,saturated_fat_g=3,sodium_mg=520))]))
      F[k]=json.dumps(dict(date=k,meals=ms,**({'creatine':5} if i not in(4,11) else {})))
    F['weight']=json.dumps(dict(entries={(datetime.date(2026,12,28)-datetime.timedelta(i)).isoformat():round(81.4-i*.3/7+random.uniform(-.4,.4),1) for i in range(1,40,2)}))
    g=await page(F,'diary')
    await g.evaluate("queue=[{photos:['b','a'],note:'three servings and my creatine',at:Date.now()-6*36e5}];onQueue()")
    c=await g.evaluate('calls'); rep=json.loads(reply([it('Weet-Bix',3,'1 serving (30 g)',107,3.7,20,.4),it('Full cream milk',1,'250 ml',160,8.3,12,8.8)],'Weet-Bix with Cold Milk',2)); o=json.loads(rep['content'][0]['text']); o.update(description='Three serves of Weet-Bix with a cup of full cream milk',creatine_g=5,could_hide_fat=True); rep['content'][0]['text']=json.dumps(o)
    await g.evaluate('([i,r])=>onApi(i,200,r)',[c[0][0],json.dumps(rep)]); await g.wait_for_timeout(100)
    assert await g.is_visible('text=5 g taken'); assert await g.is_visible('text=4 days in a row')
    await g.click('.creatine'); await g.wait_for_timeout(50); assert not await g.is_visible('text=5 g taken'); await g.click('.creatine'); await g.wait_for_timeout(50)
    d=json.loads(await g.evaluate("F['2026-12-28']")); assert d['creatine']==5 and d['totals']['creatine_g']==5 and 'creatine_g' not in d['meals'][0]
    assert await g.is_visible('text=Any oil, butter or sauce?'); await g.screenshot(path='test/a1.png',full_page=True)
    await g.click('.fatask >> text=1 teaspoon'); await g.wait_for_timeout(50); assert not await g.is_visible('text=Any oil'); assert len(json.loads(await g.evaluate("F['2026-12-28']"))['meals'][0]['items'])==3
    await g.fill('#kg','abc'); await g.click('.weigh button'); assert await g.is_visible('text=Enter a weight in kg'); await g.fill('#kg','81,6'); await g.press('#kg','Enter'); await g.wait_for_timeout(50); assert await g.is_visible('text=81.6 kg today')
    await g.click('text=What should I eat?'); assert (await g.evaluate('calls.at(-1)'))==['ask']
    await g.evaluate("queue=[{photos:['a','b'],note:'something quick',ask:true,at:Date.now()}];onQueue()"); await g.wait_for_timeout(50)
    q=await g.evaluate('calls.at(-1)'); print(q[1]['body']['messages'][0]['content'][-1]['text'][:420])
    idea=lambda t,k,pr,buy:dict(title=t,portions=['200 g Greek yoghurt','1 banana','30 g peanut butter'],how='Slice the banana over the yoghurt and spoon the peanut butter on top.',why='Closes most of your protein gap without cooking.',to_buy=buy,energy_kcal=k,protein_g=pr,carbs_g=45,fat_g=18,fibre_g=5)
    await g.evaluate('([i,r])=>onApi(i,200,r)',[q[0],json.dumps(dict(stop_reason='end_turn',content=[dict(type='text',text=json.dumps(dict(summary='You mostly need protein. Two solid meals would get you there.',foods_seen=['Greek yoghurt','eggs','leftover chicken'],ideas=[idea('Banana Peanut Yoghurt Bowl',480,30,[]),idea('Chicken and Egg Fried Rice',760,55,['frozen peas'])],problem='')))]))]); await g.wait_for_timeout(100)
    await g.set_viewport_size(dict(width=384,height=1500)); await g.screenshot(path='test/a2.png')
    await g.click('text=I ate this >> nth=0'); await g.wait_for_timeout(50); assert await g.is_visible('text=Logged'); assert len(json.loads(await g.evaluate("F['2026-12-28']"))['meals'])==2
    assert await g.evaluate('onBack()'); assert not await g.evaluate('onBack()')
    await g.set_viewport_size(dict(width=384,height=760)); await g.evaluate("onTab('feed')"); await g.wait_for_timeout(200); assert not await g.is_visible('text=three servings and my creatine'); assert await g.is_visible('text=Three serves of Weet-Bix')
    await g.evaluate("onTab('stats')"); await g.wait_for_timeout(50); await g.screenshot(path='test/a3.png',full_page=True)
    await g.click('text=30 days'); await g.wait_for_timeout(50); await g.click('.trend button >> nth=20'); await g.wait_for_timeout(50); await g.screenshot(path='test/a4.png',full_page=True)
    await g.click('text=7 days'); 
    for t in('diary','feed','stats','goals'):
      for w in(320,384):
        await g.set_viewport_size(dict(width=w,height=700)); await g.evaluate(f"onTab('{t}')"); await g.wait_for_timeout(50); sw=await g.evaluate('document.documentElement.scrollWidth'); assert sw==w,(t,w,sw)
    bad=json.loads(F['2026-12-27']); bad['date']='2026-12-28'; bad['meals']=bad['meals'][:1]; bad['meals'][0]['items'][0]['per_basis']['sugar_g']=95
    x=await page({'settings':F['settings'],'2026-12-28':json.dumps(bad)},'diary'); await x.click('text=looks misread'); assert await x.is_visible('text=sugar is higher than carbs'); await x.click('text=See and fix all numbers'); await x.set_viewport_size(dict(width=384,height=1300)); await x.wait_for_timeout(50); await x.screenshot(path='test/a6.png')
    await x.fill('[id$=sugar_g]','6'); await x.press('[id$=sugar_g]','Enter'); await x.click('.sheet h1'); await x.wait_for_timeout(50); d=json.loads(await x.evaluate("F['2026-12-28']")); assert d['meals'][0]['items'][0]['per_basis']['sugar_g']==6; assert not await x.is_visible('text=sugar is higher')
    s=await page({**F,'settings':json.dumps({**json.loads(F['settings']),'goals':{**json.loads(F['settings'])['goals'],'energy_kcal':2100}}),'weight':json.dumps(dict(entries={(datetime.date(2026,12,28)-datetime.timedelta(i)).isoformat():81 for i in range(0,28,2)}))},'stats'); await s.click('text=/Change goal to/'); await s.wait_for_timeout(50); assert json.loads(await s.evaluate('F.settings'))['goals']['energy_kcal']==2250; assert await s.is_visible('text=The trend needs')
    await s.click('text=See all weigh-ins'); await s.click('[aria-label^="Delete Today"]'); await s.wait_for_timeout(50); assert '2026-12-28' not in json.loads(await s.evaluate('F.weight'))['entries']
    await s.evaluate("onTab('goals')"); await s.wait_for_timeout(50); assert await s.is_visible('text=Forkcast 1.4.0'); await s.screenshot(path='test/a7.png',full_page=True)
    # log it again, undo, day review and fixes
    v=await page(F,'diary'); await v.click('.again button >> nth=0'); await v.wait_for_timeout(50); assert await v.is_visible('.undo'); assert len(json.loads(await v.evaluate("F['2026-12-28']"))['meals'])==1; assert await v.evaluate('calls.filter(c=>c[1]&&c[1].body).length')==0
    await v.click('.undo button'); await v.wait_for_timeout(50); assert len(json.loads(await v.evaluate("F['2026-12-28']"))['meals'])==0
    await v.evaluate("onTab('feed')"); await v.click('text=Review day >> nth=0'); await v.wait_for_timeout(50); c=await v.evaluate('calls.at(-1)'); assert len([x for x in c[1]['body']['messages'][0]['content'] if x['type']=='photo'])==4
    m0=json.loads(F['2026-12-27'])['meals']; big=[x['name'] for x in m0]
    await v.evaluate('([i,r])=>onApi(i,200,r)',[c[0],json.dumps(dict(content=[dict(type='text',text=json.dumps(dict(verdict='A solid day. Protein was close and calories a little under.',went_well=['Protein at every meal'],could_change=['Add a carb-heavy snack in the afternoon'],macros=[dict(name=n,comment='Close to your goal, mostly from the stir fry.') for n in('Calories','Protein','Carbs','Fat','Fibre')],fixes=[dict(meal=1,food=1,reason='The bowl in the photo looks closer to two serves of cereal.',quantity=2,energy_kcal=210,protein_g=9,carbs_g=35,fat_g=5)])))]))]); await v.wait_for_timeout(80)
    await v.set_viewport_size(dict(width=384,height=1500)); await v.screenshot(path='test/b1.png'); await v.click('text=Use the new numbers'); await v.wait_for_timeout(50); assert await v.is_visible('text=Corrected'); assert json.loads(await v.evaluate("F['2026-12-27']"))['meals'][0]['items'][0]['quantity']==2; assert await v.evaluate('onBack()')
    # over goal on the radar, workouts from phone and from Hevy
    G=json.loads(F['settings'])['goals']; hot=json.loads(F['2026-12-27']); hot['date']='2026-12-28'; hot['meals'][3]['time']='13:00'; hot['meals'][3]['items'][0]['per_basis'].update(fat_g=95,sodium_mg=2600)
    z=await page({**F,'2026-12-28':json.dumps(hot)},'stats'); await z.set_viewport_size(dict(width=384,height=760)); assert await z.locator('.plot .o').count()>=1; assert await z.is_visible('text=/100% by now/'); await z.screenshot(path='test/b2.png',full_page=True)
    rows=['title,start_time,end_time,exercise_title,set_type,weight_kg,reps']
    for i in range(1,30,2):
      d=datetime.date(2026,12,28)-datetime.timedelta(i); s=d.strftime('%d %b %Y'); rows.append(f'"Push","{s}, 17:30","{s}, 18:25",Bench Press,normal,{80-i*.4+random.uniform(-3,3):.1f},8')
    await z.evaluate('t=>onImport(t)',chr(10).join(rows)); await z.wait_for_timeout(80); assert await z.is_visible('text=Read 15 workouts from Hevy, 15 new'); await z.evaluate("[...document.querySelectorAll('h2')].find(h=>h.textContent=='Food and training').scrollIntoView()"); await z.screenshot(path='test/b3.png')
    # setup: approximate, exact, tape, results applied
    o=await page({},'goals',key='false'); assert await o.is_visible('text=Your aim'); await o.click('text=Next'); await o.click('text=Male >> nth=0'); await o.click('[aria-label="Higher Weight"]'); await o.screenshot(path='test/b4.png'); await o.click('.seg >> text=Exact'); await o.wait_for_timeout(50)
    await o.fill('#pwt','81.5'); await o.fill('#pht','178'); await o.fill('#page','24'); await o.click('text=Next'); await o.click('text=On my feet'); await o.click('.num >> text=4'); await o.click('text=Next'); await o.click('text=Tape measure'); await o.fill('#pn','38'); await o.fill('#pw','86'); await o.wait_for_timeout(50); await o.set_viewport_size(dict(width=384,height=1200)); await o.screenshot(path='test/b5.png'); assert await o.is_visible('text=/About 1\\d/')
    await o.click('text=Next'); await o.screenshot(path='test/b6.png'); await o.click('text=Use these goals'); await o.wait_for_timeout(50); st2=json.loads(await o.evaluate('F.settings')); assert st2['goals']['fibre_g']==38 and st2['goals']['energy_kcal']>2900; assert json.loads(await o.evaluate('F.weight'))['entries']['2026-12-28']==81.5; assert not await o.locator('.sheet').count()
    y=await page({},'goals',key='false'); await y.click('text=Next'); await y.click('.seg >> text=Exact'); await y.fill('#page','15'); await y.wait_for_timeout(50); assert await y.is_visible('text=These formulas are for adults'); assert await y.is_disabled('text=Next')
    for w in(320,): 
      for pg in(z,v,o): await pg.set_viewport_size(dict(width=w,height=700)); await pg.wait_for_timeout(50); sw=await pg.evaluate('document.documentElement.scrollWidth'); assert sw==w,sw
    # brand new user, and interrupted plan
    n=await page({'plan':json.dumps(dict(id='x',at=1798000000000,photos=[],note='',status='working',eaten=[]))},'stats'); await n.screenshot(path='test/a5.png'); await n.click('text=7 days'); assert await n.is_visible('text=Nothing logged in the last 7'); assert json.loads(await n.evaluate("F.plan"))['status']=='failed'
    print('errors',E)
asyncio.run(main())
