import createVerovioModule from 'verovio/wasm'; import {VerovioToolkit} from 'verovio/esm'; import {Resvg} from '@resvg/resvg-js'; import fs from 'fs'
const [,,shard,nsh]=process.argv.map(Number); const G=JSON.parse(fs.readFileSync('glyphs.json'));const CL=JSON.parse(fs.readFileSync('classes.json'))
const m=await createVerovioModule(); const t=new VerovioToolkit(m); fs.mkdirSync('data',{recursive:true})
let seed=shard*7919+13; const R=()=>(seed=seed*48271%2147483647)/2147483647; const pick=a=>a[Math.floor(R()*a.length)]
const names=Object.keys(G.fonts); const files=fs.readdirSync('xml').sort().filter((_,i)=>i%nsh===shard); const U=180,D=20
for(const f of files){
 t.setOptions({pageWidth:pick([1800,2100,2100,2500]),pageHeight:2970,scale:100,font:pick(['Leipzig','Bravura','Leland','Petaluma','Gootville']),footer:'none',header:pick(['auto','none']),spacingLinear:pick([.18,.25,.3]),spacingStaff:pick([8,12,14]),staffLineWidth:pick([.12,.15,.2]),stemWidth:pick([.15,.2,.25]),barLineWidth:pick([.25,.3,.4]),beamMaxSlope:pick([5,10,20]),ledgerLineThickness:pick([.2,.25,.3]),ledgerLineExtension:pick([.35,.54,.7])})
 try{ if(!t.loadData(fs.readFileSync('xml/'+f,'utf8'))) continue }catch{continue}
 const pages=Math.min(t.getPageCount(),f[0]=='c'?3:4)
 for(let p=1;p<=pages;p++){
  let svg=t.renderToSVG(p); const font=R()<.8?G.fonts[pick(names)]:null
  const bounds={}
  svg=svg.replace(/<path id="([0-9A-F]+)-([^"]+)" transform="scale\(1,-1\)" d="([^"]*)" ?\/>/g,(a,cp,id,d)=>{
   const g=font?.[cp]; if(g){bounds[cp]=g.b;return `<path id="${cp}-${id}" transform="scale(${g.u},${-g.u})" d="${g.d}"/>`}
   const n=d.match(/-?\d+\.?\d*/g)?.map(Number)??[]; let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9; for(let i=0;i+1<n.length;i+=2){x0=Math.min(x0,n[i]);x1=Math.max(x1,n[i]);y0=Math.min(y0,n[i+1]);y1=Math.max(y1,n[i+1])} bounds[cp]=[x0,y0,x1,y1]; return a})
  const pm=svg.match(/class="page-margin" transform="translate\((-?[\d.]+), (-?[\d.]+)\)"/); const ox=+pm[1],oy=+pm[2]
  const vb=svg.match(/viewBox="0 0 (\d+) (\d+)"/); const W=+vb[1],H=+vb[2]
  // 라벨과 마스크
  const st=[]; const labels=[]; const mask=[]
  for(const line of svg.slice(svg.indexOf('class="page-margin"')).split('\n').slice(1)){
   const s=line.trim(); let r
   if((r=s.match(/^<g\b([^>]*)>/))&&!r[1].endsWith('/')){st.push((r[1].match(/class="(\S+?)["\s]/)||[])[1]);continue}
   if(s.startsWith('</g')){st.pop();continue}
   const top=st[st.length-1]
   if((r=s.match(/^<use xlink:href="#([0-9A-F]+)-\S+" transform="translate\((-?[\d.]+), (-?[\d.]+)\) scale\(([\d.]+)/))){ let c=G.map[r[1]]; const b=bounds[r[1]]; if(!c||!b)continue; const k=+r[4]; if(k<.6){ if(['black','half','whole'].includes(c)) c='grace'; else if(!['gclef','fclef','tup3','tup6','dot'].includes(c)) continue }
     labels.push([CL.indexOf(c),+r[2]+ox+(b[0]+b[2])/2*k,+r[3]+oy-(b[1]+b[3])/2*k]) }
   else if((r=s.match(/^<ellipse cx="(-?[\d.]+)" cy="(-?[\d.]+)"/))&&top==='dots') labels.push([CL.indexOf('dot'),+r[1]+ox,+r[2]+oy])
   else { const col=top==='beam'&&s.startsWith('<polygon')?'#f00':top==='stem'?'#0f0':['tie','slur'].includes(top)?'#00f':top==='barLine'&&s.startsWith('<path')?'#ff0':null
     if(col&&/^<(path|polygon)/.test(s)) mask.push(s.replace('/>',` ${s.includes('fill="none"')||top==='stem'||top==='barLine'?`stroke="${col}"`:`fill="${col}" stroke="${col}"`} />`).replace(/stroke="currentColor"/,'')) }
  }
  if(labels.length<20) continue
  const pw=Math.round(W/U*D); const fit={fitTo:{mode:'width',value:pw}}
  const bodyCss=svg.replace(/<svg width="[^"]*" height="[^"]*"/,`<svg width="${W}" height="${H}"`)
  const a=new Resvg(bodyCss,{...fit,background:'#fff',font:{loadSystemFonts:true}}).render()
  const b=new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#000"/><g transform="translate(${ox},${oy})">${mask.join('')}</g></svg>`,fit).render()
  const A=a.pixels,B=b.pixels,n=a.width*a.height; const o=Buffer.alloc(n*4); for(let i=0;i<n;i++){o[i]=A[i*4];o[n+i]=B[i*4];o[2*n+i]=B[i*4+1];o[3*n+i]=B[i*4+2]}
  const nm=`data/${f.split('.')[0]}_${p}`; fs.writeFileSync(nm+'.raw',o); fs.writeFileSync(nm+'.json',JSON.stringify({w:a.width,h:a.height,labels:labels.map(([c,x,y])=>[c,+(x/U*D).toFixed(2),+(y/U*D).toFixed(2)])}))
 }}
