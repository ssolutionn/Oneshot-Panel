
const c=document.querySelector('canvas'),g=c.getContext('2d'),a=['assets/title.jpg','assets/Mirage.jpg','assets/Dust2.jpg','assets/Ancient.jpg','assets/Vision.png','assets/schedule.jpg','assets/shield.png','assets/live.png','assets/Nuke.jpg','assets/Anubis.jpg','assets/Inferno.jpg','assets/Cache.jpg'].map(s=>{let i=new Image;i.src=new URL(s,document.currentScript.src).href;return i}),cyan='#00d3ef';
g.scale(2,2)
function box(x,y,w,h,f){g.fillStyle=f;g.fillRect(x,y,w,h)}
// Size by measured width. Canvas maxWidth would squeeze long team names.
function label(text,x,y,size,color='white',weight=600,width=100){
  g.fillStyle=color
  while(true){
    g.font='normal '+weight+' '+size+'px O'
    if(g.measureText(text).width<=width || size<=10)break
    size-=0.5
  }
  g.fillText(text,Math.round(x),Math.round(y))
}
function grad(x,y,X,Y,...colors){let b=g.createLinearGradient(x,y,X,Y);colors.forEach((v,i)=>b.addColorStop(i/(colors.length-1),v));return b}
function e(t){t=Math.min(1,Math.max(0,t));return t*t*t*(10+t*(-15+6*t))}
const logoSeconds=15,cycleSeconds=60,titleStart=56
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
 const {teams,maps}=structuredClone(data)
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
if(!marks)marks=[mask(0,375,250,1008,250),mask(0,370,532,375,131),mask(6,16,5,168,190,true),mask(0,108,183,89,98),mask(5,306,269,47,99),mask(5,1394,270,50,97)]
let [title,season,shield,stack,left,right]=marks
t%=cycleSeconds
if(t>=cycleSeconds-.68)t-=cycleSeconds
g.clearRect(0,0,406,56);g.save();g.textAlign='center';g.imageSmoothingQuality='high'
function bg(){
g.drawImage(a[5],300,603,1170,223,0,0,406,56)
box(0,0,406,56,grad(0,0,406,0,'#31091a99','#69002b20','#43072788'))
}
function edges(){
g.drawImage(left,0,0,24,56);g.drawImage(right,386,0,20,56)
}
function lines(){for(let x of [108,216,324])box(x-.5,0,1,56,'#ffffff88')}
function brand(){
bg();edges()
g.drawImage(shield,37,7,37,42)
g.drawImage(title,91,8,161,40)
box(268,10,1,36,'#ffffff88')
g.drawImage(season,285,13,87,30)
}
if(!state){brand();g.strokeStyle='#ffffffbb';g.strokeRect(.5,.5,405,55);g.restore();return}
let {teams,maps:list,wins,last}=state
function maps(){
for(let i=0;i<3;i++){
let m=list[i],active=m.live,won=m.score,art={Mirage:1,Dust2:2,Ancient:3,Nuke:8,Anubis:9,Inferno:10,Cache:11}[m.name]
g.save();g.translate(i*108,0)
if(Number.isInteger(art))g.drawImage(a[art],0,62,600,210,0,0,108,36)
box(0,0,108,36,grad(0,0,0,36,'#19051491','#200312b5','#200212c9'))
if(active)box(0,35,108,21,'#b4115a')
if(won)box(0,35,108,21,'#fff')
g.shadowColor='#150210';g.shadowBlur=3;g.shadowOffsetY=1
const marked=won && m.pick!==null
label(m.name==='Dust2'?'DUST II':m.name.toUpperCase(),marked?45:54,26,22,'white',600,marked?84:100)
if(marked){
 const held=won[m.pick]>won[1-m.pick]
 g.strokeStyle=held?'#84ffbd':'#ff899c'
 g.lineWidth=2.6;g.lineCap='round';g.lineJoin='round'
 g.beginPath()
 if(held){g.moveTo(89,18);g.lineTo(93,22);g.lineTo(101,12)}
 else{g.moveTo(91,13);g.lineTo(100,22);g.moveTo(100,13);g.lineTo(91,22)}
 g.stroke()
}
g.shadowBlur=g.shadowOffsetY=0
if(won){
label(teams[won[0]>won[1]?0:1]+' '+Math.max(...won)+':'+Math.min(...won),54,51,15,'#781340',600,100)
}else if(active){
label('LIVE',20,51,15,'white',700,33)
box(40,39,1,13,'#ffffff99')
label(m.unknown?'КАРТА '+(i+1):m.pick===null?'DECIDER':teams[m.pick],74,51,15,'white',600,60)
}else label(m.unknown?(i===2?'DECIDER':'BO3'):m.pick===null?'DECIDER':teams[m.pick]+' PICK',54,51,15)
g.restore()
}
lines()
}
function score(series){
if(last<0&&!series)return maps()
let pair=series?wins:list[last].score
edges();box(108,0,108,56,'#36041c77')
for(let i=0;i<2;i++){
let win=pair[i]>pair[1-i],x=216*i
if(win)box(x,0,108,56,'#dc1f7255')
label(teams[i],x+54,37,24,'white',600,100)
}
label(series?'BO3':list[last].name.toUpperCase(),162,17,14)
label(pair.join(' – '),162,48,28)
lines()
}
bg()
g.save();g.beginPath();g.rect(0,0,324,56);g.clip()
function schedule(){
edges()
label(teams[0],54,37,24)
label(teams[1],270,37,24)
box(108,0,108,56,'#36041c77')
label(state.date+' МСК',162,17,14)
label(state.time||'BO3',162,48,28)
lines()
}
const screens=[maps,()=>score(false),()=>score(true),maps]
let id=last<0||t<30?0:t<40?1:t<50?2:3
if(state.scheduled||state.summaryOnly){
  screens[0]=state.scheduled?schedule:()=>score(true)
  id=0
}
let u=id?e((t-[0,30,40,50][id])/.56):1
if(u<1){g.save();g.translate(0,-56*u);screens[id-1]();g.restore()}
g.translate(0,56*(1-u));screens[id]();g.restore()
g.save();box(324,0,82,56,'#26001655');box(324,0,1,56,'#ffffffaa')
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
window.ready=Promise.all([...a.map(i=>i.decode()),document.fonts.load('600 26px O')]).then(()=>{let start=performance.now();function tick(now){draw((now-start)/1000);requestAnimationFrame(tick)}if(location.hash!='#render')requestAnimationFrame(tick);return true})
