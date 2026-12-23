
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
  g.fillText(text,Math.round(x),Math.round(y))
}
function grad(x,y,X,Y,...colors){let b=g.createLinearGradient(x,y,X,Y);colors.forEach((v,i)=>b.addColorStop(i/(colors.length-1),v));return b}
function e(t){t=Math.min(1,Math.max(0,t));return t*t*t*(10+t*(-15+6*t))}
const logoSeconds=15,cycleSeconds=60,titleStart=56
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
if(t>=cycleSeconds-.68)t-=cycleSeconds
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
function maps(){
for(let i=0;i<3;i++){
let m=list[i],art={Mirage:1,Dust2:2,Ancient:3,Nuke:8,Anubis:9,Inferno:10,Cache:11}[m.name]
g.save();g.translate(i*108,0)
if(Number.isInteger(art))g.drawImage(mapImage(art),0,0)
g.shadowColor='#150210';g.shadowBlur=3;g.shadowOffsetY=1
label(m.name==='Dust2'?'DUST II':m.name.toUpperCase(),54,26,22)
g.shadowBlur=g.shadowOffsetY=0
label(pickLabel(m),54,48,14,m.pick===0?'#ffd1e9':m.pick===1?'#c8e4ff':'white',600,100)
g.restore()
}
}
function score(index=null){
const series=index===null,pair=series?wins:list[index].score
edges()
for(let i=0;i<2;i++)teamLogo(teams[i],54+216*i,32,76,44)
label(series?'СЕРИЯ · BO3':list[index].name.toUpperCase(),162,13,13,'#ffe0f0',600,134)
g.textBaseline='middle'
label(String(pair[0]),127,32,34,'white',600,55)
label('–',162,32,24)
label(String(pair[1]),197,32,34,'white',600,55)
g.textBaseline='alphabetic'
}
bg()
g.save();g.beginPath();g.rect(0,0,324,56);g.clip()
function schedule(){
edges()
teamLogo(teams[0],54,28,52,40)
teamLogo(teams[1],270,28,52,40)
label(state.date+' МСК',162,17,14)
label(state.time||'BO3',162,48,28)
}
// Every completed map gets its own slot, in map order, within the minute.
const completed=list.flatMap((m,i)=>m.score?[i]:[])
const screens=[maps,...completed.map(i=>()=>score(i)),()=>score()]
const starts=[0,...completed.map((_,i)=>20+i*24/completed.length),44]
// The closing wipe uses negative time. It must return to the first screen.
let id=0
if(completed.length)for(let i=1;i<starts.length;i++)if(t>=starts[i])id=i
if(state.scheduled||state.summaryOnly){
  screens[0]=state.scheduled?schedule:()=>score()
  id=0
}
let u=id?e((t-starts[id])/.56):1
if(u<1){g.save();g.translate(0,-56*u);screens[id-1]();g.restore()}
g.translate(0,56*(1-u));screens[id]();g.restore()
g.save()
let phase=t/logoSeconds,n=Math.floor(phase),p=e((phase-n)*logoSeconds/.58)
let v=n<=0?1:n%2?1-p:p
function logoMix(opacity,dy,fn){
if(!opacity)return
g.save();g.globalAlpha*=opacity;g.translate(365,28+dy);g.scale(.84+.16*opacity,.84+.16*opacity);g.translate(-365,-28);fn();g.restore()
}
logoMix(v,(1-v)*(n%2?-14:14),()=>g.drawImage(a[4],98,36,336,106,331,17,68,22))
logoMix(1-v,v*(n%2?14:-14),()=>{g.drawImage(shield,330,10,31,36);g.drawImage(stack,366,10,33,36)})
g.restore()
let cover=t<0?1-e((t+.68)/.68):e((t-titleStart)/.68)
if(cover>0){g.save();g.beginPath();g.rect(406*(1-cover),0,406,56);g.clip();brand();g.restore()}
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
