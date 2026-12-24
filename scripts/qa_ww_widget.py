from playwright.sync_api import sync_playwright
import argparse,json
parser=argparse.ArgumentParser(description='WW widget scores, smoke and repeating animation regression')
parser.add_argument('--url',default='http://127.0.0.1:3000')
parser.add_argument('--chromium',default='/usr/bin/chromium')
args=parser.parse_args()
base=args.url.rstrip('/')
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=args.chromium,args=['--no-sandbox'])
 page=b.new_page(viewport={'width':406,'height':56},ignore_https_errors=True)
 errors=[]
 page.on('pageerror',lambda e: errors.append(str(e)))
 page.route('**/gviz/**', lambda route:route.abort())
 page.goto(base+'/ww#render')
 page.evaluate('window.ready')
 page.evaluate("""()=>{
 window.texts=[];const original=label;label=(...args)=>{texts.push(String(args[0]));return original(...args)}
 window.renderAt=t=>{texts=[];draw(t);return texts}
 }""")
 maps=[{'name':'Mirage','pick':0,'score':[13,9]},{'name':'Dust2','pick':1,'score':[8,13]},{'name':'Ancient','pick':None,'score':[16,14]}]
 def put(ms,opponent='LUNTIKI'):
  page.evaluate('(m)=>setMatch(m)',{'teams':['WW',opponent],'maps':ms})
 for count in range(4):
  ms=[{k:v for k,v in m.items() if k!='score' or i<count} for i,m in enumerate(maps)]
  put(ms)
  labels=page.evaluate('renderAt(3)')
  assert labels[:6]==['MIRAGE','ПИК WW','DUST II','ПИК LUNTIKI','ANCIENT','DECIDER'],labels
  if count:
   for i in range(count):
    t=12+i*12
    labels=page.evaluate('renderAt',t)
    assert labels[1:]==[['13','9'],['13','8'],['16','14']][i],labels
    assert labels[0]==['MIRAGE','DUST II','ANCIENT'][i],labels
    assert not any('ПИК' in text or 'DECIDER' in text for text in labels),labels
    assert 'ПИК WW' in page.evaluate('renderAt',18+i*12)
   labels=page.evaluate('renderAt(50)')
   assert labels==[['1 – 0'],['1 – 1'],['2 – 1']][count-1],labels
 for opponent in ['LUNTIKI','Nemesis','Y27']:
  put(maps,opponent)
  assert page.evaluate('(n)=>teamLogos[n].naturalWidth>0',opponent)
 put(maps)
 for name,t in [('boundary',59.5),('veto',3),('map1',12),('map2',24),('map3',36),('series',48)]:
  labels=page.evaluate('renderAt',t)
  print(name,json.dumps(labels,ensure_ascii=False))
 assert not errors,errors
 # The same scene must keep moving behind the labels.
 page.evaluate('renderAt(5)')
 first=page.screenshot()
 page.evaluate('renderAt(6)')
 assert first!=page.screenshot(),'Smoke is static'
 # Exercise the real requestAnimationFrame loop across three minute boundaries.
 page.clock.install()
 page.goto(base+'/ww')
 page.evaluate('window.ready')
 put(maps)
 page.evaluate('''()=>{
 window.frames=0;window.lastFrame=0
 const render=draw
 draw=t=>{render(t);window.frames++;window.lastFrame=t}
 }''')
 for cycle in range(3):
  before=page.evaluate('frames')
  page.clock.fast_forward(58000)
  page.clock.run_for(3000)
  assert page.evaluate('frames')>before+20,'Animation stopped at loop boundary'
  assert not errors,errors
 assert page.evaluate('lastFrame')>180
 print('PASS: three real animation loop boundaries, moving smoke, no script errors')
 # Simulate older OBS APIs and unavailable decorative resources.
 compat=b.new_page(viewport={'width':406,'height':56},ignore_https_errors=True)
 compat.on('pageerror',lambda error:errors.append(str(error)))
 compat.add_init_script('''window.structuredClone=undefined; Image.prototype.decode=undefined;
 if(window.AbortSignal)AbortSignal.timeout=undefined;''')
 compat.route('**/gviz/**',lambda route:route.abort())
 compat.route('**/Mirage.jpg',lambda route:route.abort())
 compat.route('**/Oswald-SemiBold.ttf',lambda route:route.abort())
 compat.goto(base+'/ww#render')
 assert compat.evaluate('window.ready')
 compat.evaluate('(match)=>{setMatch(match);draw(22)}',{'teams':['WW','LUNTIKI'],'maps':maps})
 assert compat.evaluate('document.querySelector("canvas").dataset.ready')=='true'
 assert not errors,errors
 print('PASS: startup without image.decode, structuredClone, AbortSignal.timeout, map image or web font')
 print('PASS: 0–3 completed maps, ordered exact scores, all opponent logos, no script errors')
 b.close()
