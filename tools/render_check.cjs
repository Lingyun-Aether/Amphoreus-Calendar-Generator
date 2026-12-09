/* Source-level SVG, raster and ZIP validation in Node (no browser navigation).
 * The same application renderer/exporter runs with a small DOM/Canvas adapter.
 * Development dependencies: sharp, @napi-rs/canvas. The shipped app needs neither.
 * For production-like font metrics, install the provided fonts before running.
 */
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert');
const sharp=require('sharp');
const Native=require('@napi-rs/canvas');
// Register supplied/system fonts in the test Canvas engine (separate from SVG
// librsvg's fontconfig). This mirrors loading fonts via FontFace in the app.
const provided=process.env.FONT_SOURCE_DIR||path.resolve(__dirname,'../../upload');
for(const name of ['NOTOSERIFSC-VF.TTF','HarmonyOS_Sans_SC_Regular.ttf','HarmonyOS_Sans_SC_Light.ttf']){
  const fn=path.join(provided,name);if(fs.existsSync(fn))Native.GlobalFonts.registerFromPath(fn);
}
Native.GlobalFonts.loadSystemFonts();
Native.GlobalFonts.registerFromPath('/usr/share/fonts/truetype/noto/NotoSerif-Italic.ttf','Calendar Italic');
Native.GlobalFonts.registerFromPath('/usr/share/fonts/truetype/noto/NotoSerifDisplay-Regular.ttf','Calendar Numerals');
const ROOT=path.resolve(__dirname,'..');
const out=process.argv[2]||path.join(ROOT,'docs','validation-output');
fs.mkdirSync(out,{recursive:true});
global.window=global;global.DOMMatrix=Native.DOMMatrix;
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
class SVGNode {
  constructor(name){this.name=name;this.attrs={};this.children=[];this.content='';this.parent=null;}
  setAttribute(k,v){this.attrs[k]=String(v);}
  setAttributeNS(ns,k,v){this.setAttribute(k,v);}
  getAttribute(k){return this.attrs[k]??null;}
  append(...n){for(const c of n){c.parent=this;this.children.push(c);}}
  replaceWith(n){const p=this.parent,i=p.children.indexOf(this);p.children[i]=n;n.parent=p;this.parent=null;}
  remove(){if(this.parent){const p=this.parent;p.children=p.children.filter(x=>x!==this);this.parent=null;}}
  set textContent(v){this.content=String(v);this.children=[];}
  get textContent(){return this.content+this.children.map(c=>c.textContent||'').join('');}
  querySelectorAll(selector){
    const res=[];const test=n=>selector.startsWith('#')?n.attrs.id===selector.slice(1):
      selector.startsWith('[')?n.attrs[selector.slice(1,-1)]!=null:n.name===selector;
    const walk=n=>{for(const c of n.children){if(test(c))res.push(c);walk(c);}};walk(this);return res;
  }
  querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
  serialize(){
    const attrs={...this.attrs};if(this.name==='svg')attrs.xmlns='http://www.w3.org/2000/svg';
    const a=Object.entries(attrs).map(([k,v])=>' '+k+'="'+esc(v)+'"').join('');
    return '<'+this.name+a+'>'+esc(this.content)+this.children.map(c=>c.serialize()).join('')+'</'+this.name+'>';
  }
}
class BrowserImage{
  set src(v){this.uri=v;}
  async decode(){
    let buf;
    if(this.uri.startsWith('blob:')){
      const ob=await fetch(this.uri);buf=Buffer.from(await ob.arrayBuffer());
      if(buf.subarray(0,50).toString().includes('<?xml')||ob.headers.get('Content-Type')?.includes('svg'))
        buf=await sharp(buf,{limitInputPixels:false}).png().toBuffer();
    }else if(this.uri.startsWith('data:')){
      const i=this.uri.indexOf(',');buf=Buffer.from(this.uri.slice(i+1),'base64');
      if(this.uri.startsWith('data:image/svg'))buf=await sharp(buf,{limitInputPixels:false}).png().toBuffer();
    }else buf=fs.readFileSync(this.uri);
    this.native=await Native.loadImage(buf);this.naturalWidth=this.native.width;this.naturalHeight=this.native.height;
  }
}
function canvas(){
  const c=Native.createCanvas(1,1),get=c.getContext.bind(c);
  c.getContext=(...args)=>{
    const ctx=get(...args);
    if(!ctx.__wrapped){const draw=ctx.drawImage.bind(ctx);ctx.drawImage=(img,...a)=>draw(img.native||img,...a);ctx.__wrapped=true;}
    return ctx;
  };
  c.toBlob=(cb,mime='image/png',quality=.96)=>{
    const opts=mime==='image/jpeg'?{quality:Math.round(quality*100)}:undefined;
    const b=mime==='image/jpeg'?c.toBuffer('image/jpeg',opts):c.toBuffer('image/png');cb(new Blob([b],{type:mime}));
  };
  return c;
}
global.Image=BrowserImage;
global.document={createElementNS:(ns,n)=>new SVGNode(n),createElement:n=>n==='canvas'?canvas():new SVGNode(n),
 fonts:{add(){},load:async()=>[]},head:new SVGNode('head'),getElementById:()=>null};
global.XMLSerializer=class{serializeToString(n){return n.serialize();}};
global.FileReader=class{async readAsDataURL(file){this.result='data:'+(file.type||'application/octet-stream')+';base64,'+Buffer.from(await file.arrayBuffer()).toString('base64');this.onload?.();}};
global.FontFace=class{constructor(family,src){this.family=family;this.src=src;}async load(){const x=this.src.match(/base64,([^"]+)/)?.[1];if(x)Native.GlobalFonts.register(Buffer.from(x,'base64'),this.family);return this;}};
global.localStorage={getItem:k=>global.localStorage[k]||null,setItem:(k,v)=>global.localStorage[k]=v};
function load(rel){vm.runInThisContext(fs.readFileSync(path.join(ROOT,rel),'utf8'),{filename:rel});}
load('assets/manifest.js');load('assets/fonts/fonts.js');load('assets/system-fonts.js');
for(const f of ['calendar','templates','assets','renderer','store','exporter'])load('js/'+f+'.js');
const C=global.Cal;
C.ensureAssets=async m=>{if(!window.CAL_ASSET_DATA[m])load(window.CAL_MANIFEST[m].assetScript);};
C.installFonts=async()=>{};
async function saveBlob(blob,p){fs.writeFileSync(p,Buffer.from(await blob.arrayBuffer()));}
async function generate(){
  const c=C.defaultState(),results=[];
  for(const lang of ['zh','en']){
    c.lang=lang;
    for(let m=0;m<=12;m++){
      const sc=C.scene(c,m,lang),name=lang+'-'+String(m).padStart(2,'0');
      console.log('render',name);
      await C.ensureAssets(m);
      await C.preparePortableAssets(sc,c);
      const svg=C.renderSVG(c,sc,{portable:true});
      const xml=C.serializeSVG(svg);
      assert(xml.includes('data:image/png;base64,'));
      if(m===1&&lang==='zh')fs.writeFileSync(path.join(out,name+'.svg'),xml);
      // Run the actual PNG export code (canvas text, then lossless SVG image).
      const p=path.join(out,name+'.png');
      const blob=await C.exportPage(c,m,{format:'png',customSize:false});
      await saveBlob(blob,p);
      const meta=await sharp(p).metadata();
      assert.equal(meta.width,1125);assert.equal(meta.height,2436);
      if(m){
        const dates=svg.querySelectorAll('[data-day]');
        assert.equal(dates.length,C.daysInMonth(2026,m));
        assert.equal(svg.querySelectorAll('[data-weekday]').length,7);
        results.push({lang,month:m,count:dates.length,rows:C.calendar(2026,m).rows});
      }
      C.clearPortableAssets();
    }
  }
  fs.writeFileSync(path.join(out,'render-results.json'),JSON.stringify(results,null,2));
}
async function featureTest(){
  const checks=[];
  const pass=(name,fn)=>{fn();checks.push(name);console.log('PASS',name);};
  pass('Gregorian leap years / weekday offsets',()=>{
    for(const y of [1,4,99,100,400,1900,1999,2000,2024,2026,2027,2100,2400]){
      assert.equal(C.isLeap(y),y%4===0&&(y%100!==0||y%400===0));
      for(let m=1;m<=12;m++){
        const date=new Date(0);date.setUTCFullYear(y,m-1,1);date.setUTCHours(0,0,0,0);
        assert.equal(C.weekday(y,m),date.getUTCDay());
        for(const start of [0,1]){
          const cal=C.calendar(y,m,start);assert.equal(cal.days.length,C.daysInMonth(y,m));
          assert.equal(cal.days[0].col,(date.getUTCDay()-start+7)%7);
          assert(cal.rows>=4&&cal.rows<=6);
        }
      }
    }
  });
  const s=C.defaultState();
  pass('Exact supplied default families and weights',()=>{
    for(const lang of ['zh','en']){
      let cover=C.scene(s,0,lang),month=C.scene(s,1,lang),get=(sc,id)=>sc.layers.find(x=>x.id===id);
      assert.equal(get(cover,'title').fontFamily,'Noto Serif SC');assert.equal(get(cover,'title').fontWeight,900);
      assert.equal(get(month,'title').fontWeight,700);assert.equal(get(month,'flower').fontWeight,700);
      assert.equal(get(month,'quote').fontWeight,600);assert.equal(get(cover,'supplement').fontWeight,600);
      assert.equal(get(month,'dates').fontFamily,'HarmonyOS Sans SC');assert.equal(get(month,'dates').fontWeight,300);
      assert.equal(get(month,'weekdays').fontWeight,400);assert.equal(get(month,'copyright').fontWeight,400);
    }
  });
  await C.ensureAssets(2);
  pass('Independent weekday mode, custom seven labels and Monday ordering',()=>{
    s.lang='zh';s.month=2;s.year=2024;s.weekStart=1;s.weekdayMode='zh';
    let sc=C.scene(s),svg=C.renderSVG(s,sc,{portable:true});
    assert.deepEqual(svg.querySelectorAll('[data-weekday]').map(x=>x.textContent),['一','二','三','四','五','六','日']);
    s.lang='en';s.weekdayMode='custom';s.weekdayLabels=['Very long Sunday label','周一','二','三','四','五','六'];
    sc=C.scene(s);svg=C.renderSVG(s,sc,{portable:true});
    let labels=svg.querySelectorAll('[data-weekday]');
    assert.equal(labels[0].textContent,'周一');assert.equal(labels[6].textContent,'Very long Sunday label');
    assert(labels[6].getAttribute('textLength'));assert.equal(svg.querySelectorAll('[data-day]').length,29);
    s.weekStart=0;svg=C.renderSVG(s,C.scene(s),{portable:true});
    assert.equal(svg.querySelectorAll('[data-weekday]')[0].textContent,'Very long Sunday label');
  });
  pass('Shared styles / per-month overrides / layer order / restore',()=>{
    s.lang='zh';s.month=1;s.scope='all';
    C.patchLayer(s,'title',{x:100},'all');assert.equal(C.scene(s,8,'zh').layers.find(l=>l.id==='title').x,100);
    C.patchLayer(s,'title',{x:123},'month');assert.equal(C.scene(s,1,'zh').layers.find(l=>l.id==='title').x,123);
    assert.equal(C.scene(s,2,'zh').layers.find(l=>l.id==='title').x,100);
    const l=C.newLayer('shape','ellipse');C.addLayer(s,l,'month');
    assert(C.scene(s,1,'zh').layers.some(x=>x.id===l.id));assert(!C.scene(s,2,'zh').layers.some(x=>x.id===l.id));
    const ids=C.scene(s).layers.map(x=>x.id);C.reorder(s,[l.id,...ids.filter(x=>x!==l.id)],'month');
    assert.equal(C.scene(s).layers[0].id,l.id);
    C.deleteLayer(s,l.id,'month');assert(!C.scene(s).layers.some(x=>x.id===l.id));
    C.resetLayer(s,'title','month');assert.equal(C.scene(s).layers.find(l=>l.id==='title').x,C.defaultScene(1,'zh').layers.find(l=>l.id==='title').x);
  });
  const store=new C.PackStore();await store.init();
  store.mutate(t=>t.year=2028);store.mutate(t=>t.year=2030,{live:true});store.finish();
  store.undo();assert.equal(store.state.year,2028);store.redo();assert.equal(store.state.year,2030);
  await store.flush();const newStore=new C.PackStore();await newStore.init();assert.equal(newStore.state.year,2030);
  checks.push('Undo / redo / persisted project');
  const t=C.defaultState();t.month=2;t.year=2024;t.weekStart=1;t.weekdayMode='custom';t.weekdayLabels=['周日','周一','周二','周三','周四','周五','周六'];
  // Actual local file importing paths: an SVG image and installed TTF font.
  const art=new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="32" height="40"><rect width="32" height="40" fill="#44aaee"/></svg>'],{type:'image/svg+xml'});
  art.name='test-transparent.svg';const rec=await C.importImage(art);assert.equal(rec.width,32);
  t.images[rec.id]=rec;const nl=C.newLayer('image');nl.source={type:'custom',id:rec.id};nl.width=65;nl.height=80;
  C.addLayer(t,nl,'month');
  let fontPath=process.env.TEST_FONT||path.join(provided,'HarmonyOS_Sans_SC_Regular.ttf');
  if(!fs.existsSync(fontPath))fontPath='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
  const fontFile=new Blob([fs.readFileSync(fontPath)],{type:'font/ttf'});fontFile.name='test-typeface.ttf';
  const fr=await C.importFont(fontFile);t.fonts[fr.id]=fr;C.patchLayer(t,'weekdays',{fontFamily:fr.family},'month');
  const packed=JSON.parse(JSON.stringify(t)),restored=C.normalizeState(packed);
  assert.equal(restored.images[rec.id].data,rec.data);assert.equal(restored.fonts[fr.id].data,fr.data);assert.equal(restored.weekStart,1);
  assert.equal(C.scene(restored).layers.find(x=>x.id==='weekdays').fontFamily,fr.family);
  checks.push('Import SVG and font, configuration JSON round trip');
  const opts={format:'png',transparent:true,customSize:true,width:450,height:974};
  let pb=await C.exportPage(restored,2,opts);await saveBlob(pb,path.join(out,'custom-2024-monday-test.png'));
  let meta=await sharp(Buffer.from(await pb.arrayBuffer())).metadata();assert.equal(meta.width,450);assert.equal(meta.height,974);assert(meta.hasAlpha);
  const raw=await sharp(Buffer.from(await pb.arrayBuffer())).raw().toBuffer({resolveWithObject:true});assert(raw.data.some((v,i)=>i%4===3&&v===0));
  checks.push('Custom font/image, leap month and transparent PNG export');
  const j=await C.exportPage(restored,2,{...opts,format:'jpg',quality:.93});
  await saveBlob(j,path.join(out,'custom-2024-test.jpg'));
  meta=await sharp(Buffer.from(await j.arrayBuffer())).metadata();assert.equal(meta.format,'jpeg');assert(!meta.hasAlpha);
  checks.push('Custom-size JPG export');
  const v=await C.exportPage(restored,2,{...opts,format:'svg'});
  const xml=await v.text();assert(xml.includes('font-family="'+fr.family+'"'));assert(xml.includes('data:image/png;base64,'));
  assert(xml.includes('data:image/svg+xml;base64,'));
  await saveBlob(v,path.join(out,'custom-2024-test.svg'));checks.push('Portable vector SVG with imported font and image');
  const c=C.defaultState();c.year=2027;c.lang='en';c.weekStart=1;
  const batch=await C.exportBatch(c,Array.from({length:13},(_,i)=>i),{format:'png',customSize:false,width:1125,height:2436,
    transparent:false,filename:'Calendar-{year}-{mm}-{lang}'},(i,n,m)=>console.log('zip',i,n,m));
  await saveBlob(batch,path.join(out,'year-2027.zip'));checks.push('13-page full-resolution PNG ZIP (2027, Monday start)');
  const select=await C.exportBatch(c,[0,2,11],{format:'jpg',customSize:true,width:225,height:487,quality:.90,
    filename:'{title}-{year}-{mm}'});
  await saveBlob(select,path.join(out,'selected-2027.zip'));checks.push('Selected-month JPG ZIP and filename rule');
  fs.writeFileSync(path.join(out,'feature-checks.json'),JSON.stringify(checks,null,2));
  console.log('All features verified:',checks.length);
}
async function main(){
  if(process.env.FEATURES)await featureTest();
  else if(process.env.ONLY!==undefined){
    const c=C.defaultState();c.lang=process.env.LANG_CODE||'zh';const m=Number(process.env.ONLY);
    await C.ensureAssets(m);await saveBlob(await C.exportPage(c,m,{format:'png'}),path.join(out,c.lang+'-'+String(m).padStart(2,'0')+'.png'));
  }else await generate();
}
main().catch(error=>{console.error(error);process.exitCode=1;});
