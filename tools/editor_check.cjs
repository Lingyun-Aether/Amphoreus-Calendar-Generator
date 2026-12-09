/* Event-wiring integration check for the actual editor.js without a browser.
 * A small event-capable DOM stand-in checks controls and state transitions.
 * Actual image/font and export integration is tested separately by render_check.cjs.
 */
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert');
const {createCanvas}=require('@napi-rs/canvas');
const ROOT=path.resolve(__dirname,'..');
global.window=global;
const camel=s=>s.replace(/-([a-z])/g,(_,x)=>x.toUpperCase());
class Node {
  constructor(tag){
    this.tagName=tag.toUpperCase();this.tag=tag;this.attrs={};this.children=[];this.parent=null;this._text='';
    this.style={};this.dataset={};this.className='';this.listeners={};this.value='';this.checked=false;
    this.disabled=false;this.hidden=false;this.open=false;this.scrollTop=0;this.clientWidth=850;this.clientHeight=760;
    this.classList={toggle:(n,b)=>{const s=new Set(this.className.split(/\s+/).filter(Boolean));const add=b===undefined?!s.has(n):b;
      if(add)s.add(n);else s.delete(n);this.className=[...s].join(' ');return add;},
      add:n=>this.classList.toggle(n,true),remove:n=>this.classList.toggle(n,false),contains:n=>this.className.split(/\s+/).includes(n)};
  }
  setAttribute(k,v){v=String(v);this.attrs[k]=v;if(k==='id')this.id=v;if(k==='class')this.className=v;
    if(k.startsWith('data-'))this.dataset[camel(k.slice(5))]=v;if(k==='hidden')this.hidden=true;if(k==='value')this.value=v;}
  getAttribute(k){return k.startsWith('data-')?this.dataset[camel(k.slice(5))]??null:this.attrs[k]??null;}
  append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n);}}
  replaceChildren(...nodes){for(const c of this.children)c.parent=null;this.children=[];this._text='';this.append(...nodes);}
  remove(){if(this.parent){this.parent.children=this.parent.children.filter(c=>c!==this);this.parent=null;}}
  replaceWith(n){const p=this.parent,i=p.children.indexOf(this);p.children[i]=n;n.parent=p;this.parent=null;}
  set textContent(v){this._text=String(v);this.children=[];}
  get textContent(){return this._text+this.children.map(c=>c.textContent).join('');}
  addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);}
  async fire(type,extra={}){
    const e={target:this,currentTarget:this,preventDefault(){},stopPropagation(){},...extra};
    for(const f of this.listeners[type]||[])await f(e);
  }
  click(){return this.fire('click');}
  showModal(){this.open=true;} close(){this.open=false;this.fire('close');}
  scrollIntoView(){}
  match(sel){
    if(sel.startsWith('#'))return this.id===sel.slice(1);
    if(sel.startsWith('.'))return this.classList.contains(sel.slice(1));
    if(sel.startsWith('[')){
      const m=sel.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);if(!m)return false;
      const val=this.getAttribute(m[1]);return val!=null&&(m[2]===undefined||val===m[2]);
    }
    return this.tag===sel;
  }
  querySelectorAll(sel){const out=[];function walk(n){for(const c of n.children){if(c.match(sel))out.push(c);walk(c);}}walk(this);return out;}
  querySelector(sel){return this.querySelectorAll(sel)[0]||null;}
  closest(sel){for(let n=this;n;n=n.parent)if(n.match(sel))return n;return null;}
  getBBox(){return {x:0,y:0,width:100,height:50};}
  getScreenCTM(){return {inverse:()=>({})};}
  createSVGPoint(){return {x:0,y:0,matrixTransform(){return {x:this.x,y:this.y};}};}
}
const body=new Node('body'),head=new Node('head'),doc=new Node('doc');doc.append(head,body);
const html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
for(const m of html.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*?)>/gi)){
  const [_,tag,a]=m;if(!/\bid=|\bdata-(?:add|close|reset|export-scope|format)=/.test(a))continue;
  const n=new Node(tag);for(const k of a.matchAll(/([\w:-]+)="([^"]*)"/g))n.setAttribute(k[1],k[2]);
  if(/\bhidden\b/.test(a))n.hidden=true;body.append(n);
}
global.document={head,body,activeElement:null,createElementNS:(ns,n)=>new Node(n),createElement:n=>n==='canvas'?createCanvas(1,1):new Node(n),
  getElementById:id=>doc.querySelector('#'+id),querySelectorAll:s=>doc.querySelectorAll(s),
  addEventListener:()=>{},fonts:{load:async()=>[],add:()=>{}}};
global.CSS={escape:s=>String(s)};global.ResizeObserver=class{observe(){}};
global.requestAnimationFrame=f=>setTimeout(f,0);global.cancelAnimationFrame=clearTimeout;
const windowEvents={};global.addEventListener=(name,fn)=>{(windowEvents[name]??=[]).push(fn);};
const windowFire=async(name,event)=>{for(const f of windowEvents[name]||[])await f(event);};
global.localStorage={getItem:k=>global.localStorage[k]||null,setItem:(k,v)=>global.localStorage[k]=v};
function load(p){vm.runInThisContext(fs.readFileSync(path.join(ROOT,p),'utf8'),{filename:p});}
load('assets/manifest.js');load('assets/fonts/fonts.js');load('assets/system-fonts.js');
for(const f of ['calendar','templates','assets','renderer','store','exporter'])load('js/'+f+'.js');
const C=global.Cal;
C.ensureAssets=async m=>{if(!window.CAL_ASSET_DATA[m])load(window.CAL_MANIFEST[m].assetScript);};
C.installFonts=async()=>{};
const downloads=[];C.download=(blob,name)=>downloads.push({blob,name});
load('js/editor.js');
const $=id=>document.getElementById(id),wait=ms=>new Promise(r=>setTimeout(r,ms));
async function click(id){await $(id).click();await wait(15);}
async function change(id,value){const x=$(id);assert(x,id);x.value=String(value);await x.fire('change');await wait(15);}
async function input(id,value){const x=$(id);assert(x,id);x.value=String(value);await x.fire('input');await x.fire('change');await wait(15);}
async function main(){
  await wait(120);
  const A=global.CalApp,S=()=>A.getState(),L=id=>A.getScene().layers.find(x=>x.id===id);
  assert(A);assert.equal(Number(S().year),2026);assert($('artboard').children[0].tag==='svg');
  await change('monthSelect',2);await input('yearInput',2024);await change('weekStart',1);
  assert.equal(S().month,2);assert.equal(S().year,2024);assert.equal(S().weekStart,1);assert.equal($('dateStatus').textContent,'29 天 · 5 行');
  await change('weekdayMode','custom');assert($('weekdayDialog').open);
  await click('weekdayLongZh');assert.equal($('global-weekday-0').value,'周日');
  $('global-weekday-5').value='Friday';await click('saveWeekdays');
  await click('langEn');assert.equal(S().lang,'en');assert.equal(S().weekdayMode,'custom');assert.equal(S().weekdayLabels[5],'Friday');
  A.selectLayer('title');const original=L('title').x;await input('prop-x',original+33);assert.equal(L('title').x,original+33);
  await click('undoBtn');assert.equal(L('title').x,original);await click('redoBtn');assert.equal(L('title').x,original+33);
  // Real pointer handlers with an identity SVG screen transform.
  const svg=$('artboard').children[0],group=svg.querySelector('[data-layer-id="title"]'),prior=L('title').x;
  await svg.fire('pointerdown',{target:group,button:0,pointerId:1,clientX:100,clientY:100});
  await windowFire('pointermove',{pointerId:1,clientX:128,clientY:113,preventDefault(){}});
  await windowFire('pointerup',{pointerId:1});await wait(20);assert.equal(L('title').x,prior+28);
  await click('toggleLock');assert(L('title').locked);await click('toggleLock');assert(!L('title').locked);
  const vis=$('prop-visible');vis.checked=false;await vis.fire('change');await wait(15);assert(!L('title').visible);
  const vis2=$('prop-visible');vis2.checked=true;await vis2.fire('change');await wait(15);assert(L('title').visible);
  await click('scopeAll');A.selectLayer('dates');await input('prop-fontSize',43);
  assert.equal(C.scene(S(),7,'en').layers.find(x=>x.id==='dates').fontSize,43);
  await click('scopeMonth');await input('prop-fontSize',39);assert.equal(L('dates').fontSize,39);
  assert.equal(C.scene(S(),7,'en').layers.find(x=>x.id==='dates').fontSize,43);
  await click('addDateMark');assert(L('dates').marks.length===1);assert($('mark-day-0'));await input('mark-day-0',14);assert.equal(L('dates').marks[0].day,14);
  const oldCount=A.getScene().layers.length;await click('addLayerBtn');
  const shape=document.querySelectorAll('[data-add]').find(x=>x.dataset.add==='ellipse');await shape.click();await wait(15);
  assert.equal(A.getScene().layers.length,oldCount+1);await click('duplicateLayer');assert.equal(A.getScene().layers.length,oldCount+2);
  await click('deleteLayer');assert.equal(A.getScene().layers.length,oldCount+1);
  await click('canvasTab');await input('canvas-width',900);assert.equal(A.getScene().canvas.width,900);
  assert.equal(A.getScene().canvas.height,Math.round(900*C.H/C.W));
  await click('zoomFit');assert.equal(S().zoom,100);
  await click('saveTemplateBtn');assert(downloads[0].name.endsWith('.json'));const data=JSON.parse(await downloads[0].blob.text());assert.equal(data.year,2024);
  const template=new Blob([JSON.stringify({...data,year:2032})],{type:'application/json'});template.name='program-template.json';
  $('templateFile').files=[template];await $('templateFile').fire('change');await wait(20);assert.equal(S().year,2032);
  await click('exportBtn');assert($('exportDialog').open);
  const format=document.querySelectorAll('[data-format]').find(x=>x.dataset.format==='svg');await format.click();assert.equal(S().exports.format,'svg');
  const selected=document.querySelectorAll('[data-export-scope]').find(x=>x.dataset.exportScope==='selected');await selected.click();
  assert.equal($('exportMonthChoices').children.length,13);assert.equal(S().exports.scope,'selected');
  $('exportDialog').close();
  await click('overviewBtn');
  for(let i=0;i<40&&$('overviewGrid').children.some(c=>c.children[0]?.children[0]?.tag!=='svg');i++)await wait(20);
  assert.equal($('overviewGrid').children.length,13);
  assert($('overviewGrid').children.every(c=>c.children[0].children[0].tag==='svg'));
  await $('overviewGrid').children[11].click();await wait(20);assert.equal(S().month,11);
  await click('resetBtn');const o=document.querySelectorAll('[data-reset]').find(x=>x.dataset.reset==='all');await o.click();await wait(20);
  assert.equal(C.scene(S(),7,'en').layers.find(x=>x.id==='dates').fontSize,C.defaultScene(7,'en').layers.find(x=>x.id==='dates').fontSize);
  console.log('PASS editor event wiring: navigation, custom weekdays, inspector, pointer dragging, locks/visibility, undo/redo, scope, date marks, layers, canvas ratio, template JSON save/import, export dialog, annual overview and reset.');
  await A.store.flush();process.exit(0);
}
main().catch(e=>{console.error(e.stack);process.exit(1);});
