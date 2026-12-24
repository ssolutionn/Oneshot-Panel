
const c=document.querySelector('canvas'),g=c.getContext('2d'),a=['assets/title.jpg','assets/Mirage.jpg','assets/Dust2.jpg','assets/Ancient.jpg','assets/Vision.png','assets/schedule.jpg','assets/shield.png','assets/live.png','assets/Nuke.jpg','assets/Anubis.jpg','assets/Inferno.jpg','assets/Cache.jpg'].map(s=>{let i=new Image;i.src=new URL(s,document.currentScript.src).href;return i}),cyan='#00d3ef';
const teamLogos=Object.fromEntries(Object.entries({WW:'ww',LUNTIKI:'luntiki',Nemesis:'nemesis',Y27:'y27'}).map(([name,file])=>{
 const image=new Image
 image.src=new URL('../teams/'+file+'.png',document.currentScript.src).href
 return [name,image]
}))
g.scale(2,2)
function teamLogo(name,x,y,w=48,h=32){
 const image=teamLogos[name]
 if(!image?.naturalWidth)return label(name,x,y+9,22,'white',600,100)
 const scale=Math.min(w/image.naturalWidth,h/image.naturalHeight)
 const width=image.naturalWidth*scale,height=image.naturalHeight*scale
 g.drawImage(image,x-width/2,y-height/2,width,height)
}
function box(x,y,w,h,f){g.fillStyle=f;g.fillRect(x,y,w,h)}
// Size by measured width. Canvas maxWidth would squeeze long team names.
function label(text,x,y,size,color='white',weight=600,width=100){
  g.fillStyle=color
  while(true){
    g.font='normal '+weight+' '+size+'px O, Arial, sans-serif'
    if(g.measureText(text).width<=width || size<=10)break
    size-=0.5
  }
  g.fillText(text,x,y)
}
function grad(x,y,X,Y,...colors){let b=g.createLinearGradient(x,y,X,Y);colors.forEach((v,i)=>b.addColorStop(i/(colors.length-1),v));return b}
function e(t){t=Math.min(1,Math.max(0,t));return t*t*t*(10+t*(-15+6*t))}
const cycleSeconds=60,titleStart=57
const panoramas=new Map
function panorama(art){
 if(panoramas.has(art))return panoramas.get(art)
 const frame=document.createElement('canvas');frame.width=600;frame.height=104
 const ctx=frame.getContext('2d')
 if(Number.isInteger(art))ctx.drawImage(a[art],0,110,600,104,0,0,600,104)
 ctx.fillStyle='#29051db0';ctx.fillRect(0,0,600,104)
 ctx.globalCompositeOperation='destination-in'
 const fade=ctx.createLinearGradient(490,0,600,0)
 fade.addColorStop(0,'black');fade.addColorStop(1,'transparent')
 ctx.fillStyle=fade;ctx.fillRect(0,0,600,104)
 panoramas.set(art,frame)
 return frame
}
// Reapply the same live background over the edge of the card viewport.
const edge=document.createElement('canvas')
edge.width=96;edge.height=112
const edgeCtx=edge.getContext('2d')
const edgeMask=edgeCtx.createLinearGradient(0,0,96,0)
for(let i=0;i<=16;i++)edgeMask.addColorStop(i/16,'rgba(0,0,0,'+e(Math.min(1,i/13))+')')
const revealLayer=document.createElement('canvas')
revealLayer.width=648;revealLayer.height=112
const revealCtx=revealLayer.getContext('2d')
function revealMap(art,x,w){
 const mask=revealCtx.createLinearGradient(2*x,0,2*(x+w),0)
 const rim=32/w
 mask.addColorStop(0,'transparent');mask.addColorStop(rim,'black')
 mask.addColorStop(1-rim,'black');mask.addColorStop(1,'transparent')
 revealCtx.globalCompositeOperation='copy'
 revealCtx.drawImage(panorama(art),0,0,648,112)
 revealCtx.globalCompositeOperation='destination-in'
 revealCtx.fillStyle=mask;revealCtx.fillRect(0,0,648,112)
 g.drawImage(revealLayer,0,0,324,56)
}
const leftEdge=document.createElement('canvas')
leftEdge.width=116;leftEdge.height=112
const leftCtx=leftEdge.getContext('2d')
const leftMask=leftCtx.createLinearGradient(0,0,74,0)
for(let i=0;i<=16;i++)leftMask.addColorStop(i/16,'rgba(0,0,0,'+(1-e(i/16))+')')
const mapImages=new Map
function mapImage(index){
 if(mapImages.has(index))return mapImages.get(index)
 const image=document.createElement('canvas');image.width=108;image.height=56
 const ctx=image.getContext('2d')
 ctx.drawImage(a[index],0,62,600,210,0,0,108,56)
 ctx.globalCompositeOperation='destination-in'
 let fade=ctx.createLinearGradient(0,0,108,0)
 fade.addColorStop(0,'#0000');fade.addColorStop(.13,'#000b');fade.addColorStop(.87,'#000b');fade.addColorStop(1,'#0000')
 ctx.fillStyle=fade;ctx.fillRect(0,0,108,56)
 fade=ctx.createLinearGradient(0,0,0,56)
 fade.addColorStop(0,'#000a');fade.addColorStop(.42,'#0007');fade.addColorStop(1,'#0000')
 ctx.fillStyle=fade;ctx.fillRect(0,0,108,56)
 mapImages.set(index,image)
 return image
}
// Cache a seamless cloud texture. Two cached layers move each frame.
const smoke=document.createElement('canvas');smoke.width=512;smoke.height=128
{
 const ctx=smoke.getContext('2d'),pixels=ctx.createImageData(512,128)
 const hash=(x,y,period)=>{
  x=((x%period)+period)%period
  let n=Math.imul(x,374761393)+Math.imul(y,668265263)
  n=Math.imul(n^(n>>>13),1274126177)
  return ((n^(n>>>16))>>>0)/4294967295
 }
 function noise(x,y,period){
  const X=Math.floor(x),Y=Math.floor(y),u=e(x-X),v=e(y-Y)
  const a=hash(X,Y,period)*(1-u)+hash(X+1,Y,period)*u
  const b=hash(X,Y+1,period)*(1-u)+hash(X+1,Y+1,period)*u
  return a*(1-v)+b*v
 }
 for(let y=0;y<128;y++)for(let x=0;x<512;x++){
  let density=0
  for(let octave=0;octave<4;octave++){
   const scale=2**octave
   density+=noise(x/512*8*scale,y/128*4*scale,8*scale)*.55/scale
  }
  const i=(y*512+x)*4
  pixels.data[i]=229;pixels.data[i+1]=91;pixels.data[i+2]=166
  pixels.data[i+3]=Math.max(0,density-.35)*190*Math.sin(Math.PI*y/128)**2
 }
 ctx.putImageData(pixels,0,0)
}
function smokeFrame(time){
 g.save();g.globalCompositeOperation='screen'
 for(let layer=0;layer<2;layer++){
  const width=512+layer*160,offset=(time*(9-layer*15))%width
  const x=((offset%width)+width)%width-width
  const y=-45+Math.sin(time*.14+layer*2)*12
  g.globalAlpha=layer?.55:.8
  for(let tile=0;tile<2;tile++)g.drawImage(smoke,x+tile*width,y,width,128)
 }
 g.restore()
}
function mask(i,x,y,w,h,alpha=false){
let b=document.createElement('canvas');b.width=w;b.height=h
let d=b.getContext('2d');d.drawImage(a[i],x,y,w,h,0,0,w,h)
let im=d.getImageData(0,0,w,h),p=im.data
for(let j=0;j<p.length;j+=4){
if(!alpha)p[j+3]=(p[j+1]-104)*2.1
p[j]=p[j+1]=p[j+2]=255
}
d.putImageData(im,0,0);return b
}
let state=null, marks
window.setMatch=data=>{
 if(data==null){state=null;return}
 const {teams,maps}=JSON.parse(JSON.stringify(data))
 if(teams.length!==2||maps.length!==3||!teams.every(v=>typeof v==='string'&&v.trim()))throw Error('Invalid BO3')
 const wins=[0,0];let last=-1,live=0
 for(const [i,m] of maps.entries()){
 if(!m.name||![0,1,null].includes(m.pick))throw Error('Invalid map')
 if(m.score!=null){
 let [l,r]=m.score
 if(i!==last+1||Math.max(...wins)>=2||m.live||m.score.length!==2||l===r||![l,r].every(n=>Number.isInteger(n)&&n>=0))throw Error('Invalid result')
 wins[l>r?0:1]++;last=i
 }
 if(m.live&&(i!==last+1||++live>1||Math.max(...wins)>=2))throw Error('Invalid LIVE')
 }
 state={teams,maps,wins:data.series||wins,last,scheduled:data.scheduled,summaryOnly:data.summaryOnly,date:data.date,time:data.time}
}
function draw(t){
const elapsed=t
if(!marks)marks=[mask(0,375,250,1008,250),mask(0,370,532,375,131),mask(6,16,5,168,190,true),mask(0,108,183,89,98),mask(5,306,269,47,99),mask(5,1394,270,50,97)]
let [title,season,shield,stack,left,right]=marks
t%=cycleSeconds
if(t>=cycleSeconds-1.5)t-=cycleSeconds
g.clearRect(0,0,406,56);g.save();g.textAlign='center';g.imageSmoothingQuality='high'
function bg(){
g.drawImage(a[5],300,603,1170,223,0,0,406,56)
box(0,0,406,56,grad(0,0,406,0,'#31091a99','#69002b20','#43072788'))
smokeFrame(elapsed)
}
function edges(){
g.drawImage(left,0,0,24,56);g.drawImage(right,386,0,20,56)
}
function brand(){
bg();edges()
g.drawImage(shield,37,7,37,42)
g.drawImage(title,91,8,161,40)
box(268,10,1,36,'#ffffff88')
g.drawImage(season,285,13,87,30)
}
if(!state){brand();g.strokeStyle='#ffffffbb';g.strokeRect(.5,.5,405,55);g.restore();return}
let {teams,maps:list,wins,last}=state
function pickLabel(m){
return m.unknown?'ПИК НЕ УКАЗАН':m.pick===null?'DECIDER':'ПИК '+teams[m.pick]
}
const artFor=m=>({Mirage:1,Dust2:2,Ancient:3,Nuke:8,Anubis:9,Inferno:10,Cache:11})[m.name]
function maps(selected=-1,open=0,slide=0){
 for(let i=0;i<3;i++){
  if(slide===1||i===selected)continue
  const m=list[i],art=artFor(m)
  // Neighbors on one side travel as a single strip under the viewport clip.
  const distance=i<selected ? -(14+98*selected) : 242-98*selected
  g.save();g.translate(2+i*98+distance*slide,0)
  if(Number.isInteger(art))g.drawImage(mapImage(art),0,0)
  g.shadowColor='#150210';g.shadowBlur=3;g.shadowOffsetY=1
  label(m.name==='Dust2'?'DUST II':m.name.toUpperCase(),54,26,22)
  g.shadowBlur=g.shadowOffsetY=0
  label(pickLabel(m),54,48,14,m.pick===0?'#ffd1e9':m.pick===1?'#c8e4ff':'white',600,100)
  g.restore()
 }
 if(selected<0)return
 const m=list[selected],art=artFor(m),w=108+216*open,x=(2+selected*98)*(1-open)
 g.save();g.beginPath();g.rect(x,0,w,56);g.clip()
 if(Number.isInteger(art)){
  g.save();g.globalAlpha*=1-open;g.drawImage(mapImage(art),x+w/2-54,0,108,56);g.restore()
  // Reveal a wider crop of the same photo as the card opens.
  g.save();g.globalAlpha*=open
  revealMap(art,x,w)
  g.restore()
 }
 // Keep the title attached to the moving card, including on the return.
 g.shadowColor='#170011';g.shadowBlur=4
 g.save()
 g.translate(x+w/2,26+9*open)
 const scale=1-3*open/22
 g.scale(scale,scale)
 label(m.name==='Dust2'?'DUST II':m.name.toUpperCase(),0,0,22)
 g.restore()
 if(open<.45){
  g.save();g.globalAlpha*=1-e(open/.45)
  label(pickLabel(m),x+w/2,48,14,m.pick===0?'#ffd1e9':m.pick===1?'#c8e4ff':'white')
  g.restore()
 }
 if(open>.78){
  g.globalAlpha*=e((open-.78)/.22)
  score(selected)
 }
 g.restore()
}
function score(index=null){
 const series=index===null,pair=series?wins:list[index].score
 g.save();g.shadowColor='#170011';g.shadowBlur=5
 if(series){
  teamLogo(teams[0],62,28,64,46)
  teamLogo(teams[1],262,28,64,46)
  const rise=state.summaryOnly?1:e((t-48.45)/.65)
  g.globalAlpha*=rise;g.translate(0,12*(1-rise))
  label(pair.join(' – '),162,42,36)
  g.restore()
  return
 }
 const leftSide=list[index].pick===1?1:0
 const age=motion
 const enter=e((age-1.48)/.72)
 if(enter>0){
  g.save();g.globalAlpha*=enter;g.translate(0,-50*(1-enter))
  teamLogo(teams[leftSide],37,28,60,44)
  teamLogo(teams[1-leftSide],287,28,60,44)
  g.restore()
 }
 const rise=e((age-2.04)/.62)
 g.globalAlpha*=rise;g.translate(0,14*(1-rise))
 label(String(pair[leftSide]),96,42,36,'white',600,48)
 label(String(pair[1-leftSide]),228,42,36,'white',600,48)
 g.restore()
}
bg()
leftCtx.globalCompositeOperation='copy'
leftCtx.drawImage(c,0,0,116,112,0,0,116,112)
leftCtx.globalCompositeOperation='destination-in'
leftCtx.fillStyle=leftMask;leftCtx.fillRect(0,0,116,112)
edgeCtx.globalCompositeOperation='copy'
edgeCtx.drawImage(c,588,0,96,112,0,0,96,112)
edgeCtx.globalCompositeOperation='destination-in'
edgeCtx.fillStyle=edgeMask;edgeCtx.fillRect(0,0,96,112)
g.save();g.beginPath();g.rect(0,0,342,56);g.clip()
function schedule(){
edges()
teamLogo(teams[0],54,28,52,40)
teamLogo(teams[1],270,28,52,40)
label(state.date+' МСК',162,17,14)
label(state.time||'BO3',162,48,28)
}
// Every completed map gets its own slot, in map order, within the minute.
const completed=list.flatMap((m,i)=>m.score?[i]:[])
// Each 12s slot opens from the veto and returns to it before the next pick.
const slot=Math.floor((t-8)/12),local=t-8-slot*12
const age=Math.min(local,10-local),motion=Math.max(0,age-.14)
const bridge=completed.length&&!state.summaryOnly?e((t-43)/1.8)*(1-e((t-47)/1.8)):0
const travel=Math.max(bridge,t<0?1-e((t+1.5)/1.5):e((t-titleStart)/1.5))
g.globalAlpha*=1-e(travel/.52)
if(state.scheduled)schedule()
else if(state.summaryOnly||(completed.length&&t>=46))score()
else if(slot>=0&&slot<completed.length&&local<10){
 const progress=seconds=>(1-Math.cos(Math.PI*Math.min(1,seconds/1.72)))/2
 maps(completed[slot],progress(motion),progress(age))
}else maps()
g.restore()
g.save()
 if(!state.scheduled&&!state.summaryOnly&&(!completed.length||t<46)){
  const expanding=slot>=0&&slot<completed.length&&local<10
  g.save();g.globalAlpha=expanding?1-e(motion/1.5):1
  g.drawImage(leftEdge,0,0,58,56);g.restore()
 }
 g.drawImage(edge,294,0,48,56)
 const vision=e((t-1.5)/1.1)*(1-e((t-15)/1.1))+e((t-28)/1.1)*(1-e((t-41)/1.1))
 if(vision>0){
  g.save();g.globalAlpha=e(vision/.75)
  g.drawImage(a[4],98,36,336,106,322.5,16+46*(1-vision),68,22)
  g.restore()
 }
 g.globalAlpha=e((1-vision)/.75)
 g.translate(0,-46*vision)
 const u=travel,unfold=e(u/.6)
 if(u){g.save();g.globalAlpha*=u;edges();g.restore()}
 g.drawImage(shield,346-309*u,7,37,42)

 if(u>0){
  g.save();g.globalAlpha*=unfold
  g.drawImage(title,394-303*u,8,161,40)
  g.globalAlpha*=e((u-.55)/.45)
  box(398-130*u,10,1,36,'#ffffff88')
  g.drawImage(season,414-129*u,13,87,30)
  g.restore()
 }
g.restore()
g.strokeStyle='#ffffffbb';g.lineWidth=1;g.strokeRect(.5,.5,405,55)
g.restore()
}
// OBS can reject image decoding independently of a successful image load.
// A failed decorative asset must not prevent the other scenes from starting.
function imageReady(image){
 return new Promise(resolve=>{
  let timer
  const finish=()=>{clearTimeout(timer);image.removeEventListener('load',finish);image.removeEventListener('error',finish);resolve()}
  if(image.complete)return resolve()
  image.addEventListener('load',finish,{once:true});image.addEventListener('error',finish,{once:true})
  timer=setTimeout(finish,10000)
 })
}
window.ready=Promise.all([...a.map(imageReady),...Object.values(teamLogos).map(imageReady),
 Promise.race([document.fonts.load('600 26px O').catch(()=>{}),new Promise(resolve=>setTimeout(resolve,2500))])
]).then(()=>{
 for(let i=0;i<a.length;i++)if(!a[i].naturalWidth){
  const fallback=document.createElement('canvas');fallback.width=1536;fallback.height=1536
  a[i]=fallback
 }
 c.dataset.ready='true'
 let start=performance.now()
 function tick(now){draw((now-start)/1000);requestAnimationFrame(tick)}
 if(location.hash!='#render')requestAnimationFrame(tick)
 return true
})
