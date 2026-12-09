/* Visual workbench: layer selection/dragging, property inspector and file tools. */
(() => {
  const C=window.Cal, $=id=>document.getElementById(id), store=new C.PackStore();
  const state=()=>store.state, scene=()=>C.scene(state());
  let selectedId='title', inspectorTab='layer', currentSVG=null, currentScene=null, drawToken=0, frame=null,
      drag=null, imageIntent=null, fontIntent=null, overviewToken=0, exportController=null, toastTimer=null, fontAttempted=false;
  const TYPE={image:'▧',text:'T',year:'Y',weekdays:'W',dates:'31',shape:'◇'};
  const KIND={image:'图像图层',text:'文字图层',year:'年份文字',weekdays:'星期排版',dates:'日历日期',shape:'矢量图形'};
  const FONT_BASE=[C.SERIF_FONT,C.SANS_FONT,C.REF_FONT,'Calendar Italic','Calendar Numerals','Arial','Times New Roman','Georgia',
    'Microsoft YaHei','SimSun','SimHei','Segoe UI','Segoe Script','Brush Script MT','Noto Sans SC','Noto Sans CJK SC'];
  function el(tag,attrs={},text=null,parent=null){
    const n=document.createElement(tag);
    for(const [key,value] of Object.entries(attrs)){
      if(key==='class')n.className=value;
      else if(key==='type')n.type=value;
      else if(key==='dataset')Object.assign(n.dataset,value);
      else if(key==='disabled')n.disabled=!!value;
      else if(key==='checked')n.checked=!!value;
      else if(value!=null)n.setAttribute(key,String(value));
    }
    if(text!=null)n.textContent=String(text);
    if(parent)parent.append(n);return n;
  }
  function toast(msg,error=false){
    const n=$('toast');n.textContent=msg;n.classList.toggle('error',error);n.hidden=false;
    clearTimeout(toastTimer);toastTimer=setTimeout(()=>n.hidden=true,error?6500:2700);
  }
  function button(parent,label,fn,cls='button compact',id=null,disabled=false){
    const b=el('button',{type:'button',class:cls,id,disabled},label,parent);b.addEventListener('click',fn);return b;
  }
  function formGroup(parent,title){
    const g=el('section',{class:'form-group'},null,parent);el('h3',{},title,g);return g;
  }
  function grid(parent){return el('div',{class:'field-grid'},null,parent);}
  function field(parent,label,value,onUpdate,opts={}){
    const w=el('label',{class:opts.inline?'':'field'},null,parent);
    el('span',{},label,w);
    let input;
    if(opts.options){
      input=el('select',{id:opts.id,disabled:opts.disabled,dataset:{property:opts.key||''}},null,w);
      for(const opt of opts.options){
        const [v,t]=Array.isArray(opt)?opt:[opt,opt];el('option',{value:v},t,input);
      }
      input.value=String(value??'');
      input.addEventListener('change',()=>onUpdate(opts.numeric?Number(input.value):input.value,false));
    }else if(opts.type==='textarea'){
      input=el('textarea',{rows:opts.rows||3,id:opts.id,disabled:opts.disabled,dataset:{property:opts.key||''}},null,w);
      input.value=String(value??'');
      input.addEventListener('input',()=>onUpdate(input.value,true));
      input.addEventListener('change',()=>store.finish());
    }else{
      const type=opts.type||'text';
      input=el('input',{type,min:opts.min,max:opts.max,step:opts.step,placeholder:opts.placeholder,
        list:opts.list,id:opts.id,disabled:opts.disabled,dataset:{property:opts.key||''}},null,w);
      input.value=type==='color'?(String(value).match(/^#[0-9a-f]{6}$/i)?value:'#ffffff'):String(value??'');
      const read=()=>{
        if(type==='number'||type==='range'){
          if(input.value===''||!Number.isFinite(Number(input.value)))return null;
          let v=Number(input.value);
          if(opts.min!==undefined)v=Math.max(Number(opts.min),v);
          if(opts.max!==undefined)v=Math.min(Number(opts.max),v);
          return v;
        }
        return input.value;
      };
      input.addEventListener('input',()=>{const v=read();if(v!==null)onUpdate(v,true);});
      input.addEventListener('change',()=>{
        const v=read();
        if(v!==null&&type==='number')input.value=String(v);
        store.finish();
      });
      if(opts.font)input.addEventListener('pointerdown',()=>loadSystemFonts(false),{once:true});
    }
    return input;
  }
  function check(parent,label,value,onUpdate,opts={}){
    const w=el('label',{class:'checkbox-line'},null,parent);
    const i=el('input',{type:'checkbox',id:opts.id,checked:value,disabled:opts.disabled,dataset:{property:opts.key||''}},null,w);
    el('span',{},label,w);i.addEventListener('change',()=>onUpdate(i.checked,false));return i;
  }
  function note(parent,text,cls='subtle'){el('p',{class:cls},text,parent);}
  function getLayer(id=selectedId){return scene().layers.find(l=>l.id===id);}
  function selectLayer(id,{scroll=false}={}){
    if(!scene().layers.some(l=>l.id===id))return;
    selectedId=id;inspectorTab='layer';renderLayers(scroll);renderInspector();setTab();paintOverlay();
  }
  function patch(id,values,live=false,scope=state().scope){
    const hasGlobal=C.defaultScene(state().month,state().lang).layers.some(l=>l.id===id)||state().edits[state().lang].all.added.some(l=>l.id===id);
    if(scope==='all'&&!hasGlobal)scope='month';
    store.mutate(s=>C.patchLayer(s,id,values,scope),{live});
  }
  function patchCanvas(values,live=false){
    store.mutate(s=>C.patchCanvas(s,values),{live});
  }
  function setTab(){
    $('layerTab').classList.toggle('active',inspectorTab==='layer');
    $('canvasTab').classList.toggle('active',inspectorTab==='canvas');
  }
  function updateFontOptions(){
    const defaults=C.systemFonts.length?[C.SERIF_FONT,C.SANS_FONT,C.REF_FONT,'Calendar Italic','Calendar Numerals']:FONT_BASE;
    const list=$('fontOptions'),names=[...new Set([...defaults,...C.systemFonts,...Object.values(state().fonts).map(f=>f.family)])];
    list.replaceChildren();
    for(const name of names)el('option',{value:name},name===C.REF_FONT?'原稿字形（独立矢量轮廓）':null,list);
  }
  async function loadSystemFonts(manual=true){
    if((fontAttempted||C.systemFonts.length)&&!manual)return;
    fontAttempted=true;
    try{
      const fonts=await C.readSystemFonts();updateFontOptions();
      if(manual)toast(fonts.length?'已读取 '+fonts.length+' 个系统字体族。':'可直接输入系统字体族名称；Windows 启动器也能读取列表。');
    }catch(error){
      updateFontOptions();
      if(manual)toast(C.systemFonts.length?'已使用 Windows 读取的系统字体列表。':'浏览器未授权本机字体列表；仍可输入字体名称或使用 Start-Calendar.bat。',!C.systemFonts.length);
    }
  }
  function layerField(parent,l,label,key,opts={}){
    return field(parent,label,l[key],(v,live)=>{
      const p={[key]:v};
      // Content changed from the original measured line width: use its actual
      // font metrics unless the user re-enables width fitting.
      if(key==='text'&&v!==l.baseText&&l.fitWidth)p.fitWidth=false;
      patch(l.id,p,live);
    },{id:'prop-'+key,key,disabled:l.locked,...opts});
  }
  function layerCheck(parent,l,label,key,opts={}){
    return check(parent,label,l[key],(v)=>patch(l.id,{[key]:v}),{id:'prop-'+key,key,disabled:l.locked,...opts});
  }
  function fontFields(parent,l,withLineHeight=false){
    const f=formGroup(parent,'字体与排版');
    layerField(f,l,'字体族（本机字体 / 导入字体）','fontFamily',{list:'fontOptions',font:true});
    const ff=el('div',{class:'form-actions'},null,f);
    button(ff,'读取系统字体',()=>loadSystemFonts(true),'button compact');
    button(ff,'导入字体文件',()=>{fontIntent={id:l.id,scope:state().scope};$('fontFile').click();},'button compact',null,l.locked);
    const g=grid(f);
    layerField(g,l,'字号 (px)','fontSize',{type:'number',min:1,max:500,step:.5});
    layerField(g,l,'字重','fontWeight',{options:[[100,'Thin 100'],[200,'ExtraLight 200'],[300,'Light 300'],[400,'Regular 400'],[500,'Medium 500'],[600,'SemiBold 600'],[700,'Bold 700'],[800,'ExtraBold 800'],[900,'Black 900']],numeric:true});
    layerField(g,l,'字间距 (px)','letterSpacing',{type:'number',min:-20,max:100,step:.2});
    layerField(g,l,'字体颜色','color',{type:'color'});
    if(withLineHeight){
      layerField(g,l,'行间距 / 行高 (px)','lineHeight',{type:'number',min:1,max:800,step:1});
      if(l.kind!=='year')layerField(g,l,'基线偏移 (px)','baseline',{type:'number',min:-500,max:800,step:1});
      if(l.kind!=='year')layerField(g,l,'对齐','align',{options:[['left','左对齐'],['center','居中'],['right','右对齐']]});
      if(l.kind!=='year')layerCheck(f,l,'倾斜','italic');
      if(l.kind!=='year')layerCheck(f,l,'在文字宽度内适配','fitWidth');
    }else if(l.kind==='weekdays'||l.kind==='dates')layerField(f,l,'单元格文字对齐','align',{options:[['left','左对齐'],['center','居中'],['right','右对齐']]});
    if(l.reference)note(f,'可选择 Reference Outline 以显示从原稿提取的矢量字形；改写文字时使用真实字体。');
    return f;
  }
  function shadowFields(parent,l){
    const g=formGroup(parent,'文字 / 图形效果');
    layerCheck(g,l,'阴影','shadow');
    if(l.shadow){
      const x=grid(g);layerField(x,l,'水平偏移','shadowX',{type:'number',min:-60,max:60,step:.5});
      layerField(x,l,'垂直偏移','shadowY',{type:'number',min:-60,max:60,step:.5});
      layerField(x,l,'模糊程度','shadowBlur',{type:'number',min:0,max:50,step:.2});
      layerField(x,l,'阴影不透明度','shadowOpacity',{type:'number',min:0,max:1,step:.05});
    }
    if(l.kind==='text')layerCheck(g,l,'金色细颗粒纹理','texture');
  }
  function layoutFields(parent,l){
    const f=formGroup(parent,'位置与尺寸');
    if(l.kind==='dates'||l.kind==='weekdays')note(f,'Y 为第一行的基线坐标，坐标单位为原稿像素。');
    const g=grid(f);
    layerField(g,l,'X 坐标','x',{type:'number',min:-20000,max:20000,step:.5});
    layerField(g,l,'Y 坐标','y',{type:'number',min:-20000,max:20000,step:.5});
    layerField(g,l,'宽度','width',{type:'number',min:1,max:20000,step:1});
    layerField(g,l,'高度','height',{type:'number',min:1,max:20000,step:1});
    layerField(g,l,'旋转角度 (°)','rotation',{type:'number',min:-360,max:360,step:1});
    layerField(g,l,'不透明度 0–1','opacity',{type:'number',min:0,max:1,step:.05});
    const a=el('div',{class:'form-actions'},null,f);
    button(a,'水平居中',()=>patch(l.id,{x:(C.W-l.width)/2}),'button compact',null,l.locked);
    button(a,'垂直居中',()=>patch(l.id,{y:(C.H-l.height)/2}),'button compact',null,l.locked);
  }
  function markFields(parent,l){
    const f=formGroup(parent,'指定日期标注');
    const marks=l.marks||[];
    const changeMark=(i,p,live=false)=>{
      const latest=C.clone(getLayer(l.id)?.marks||[]);if(!latest[i])return;
      Object.assign(latest[i],p);patch(l.id,{marks:latest},live);
    };
    marks.forEach((m,i)=>{
      const box=el('div',{class:'mark-row'},null,f),head=el('div',{class:'mark-header'},null,box);
      el('span',{},'日期 '+m.day+(m.id==='original-infinity'?' · 原稿符号':''),head);
      button(head,'×',()=>patch(l.id,{marks:(getLayer(l.id).marks||[]).filter((_,j)=>j!==i)}),'icon-btn danger',null,l.locked);
      const g=grid(box);
      field(g,'日期 (1–31)',m.day,(v,live)=>changeMark(i,{day:v},live),{type:'number',min:1,max:31,step:1,disabled:l.locked,id:'mark-day-'+i});
      field(g,'年份（0 全年循环）',m.year||0,(v,live)=>changeMark(i,{year:v},live),{type:'number',min:0,max:999999,step:1,disabled:l.locked});
      if(state().scope==='all')field(g,'月份（0 任意月）',m.month||0,(v,live)=>changeMark(i,{month:v},live),{type:'number',min:0,max:12,step:1,disabled:l.locked});
      field(g,'标注方式',m.mode,(v)=>changeMark(i,{mode:v}),{options:[['highlight','填色高亮'],['circle','圆圈描边'],['replace','替换数字'],['note','下方备注'],['underline','下划线']],disabled:l.locked});
      field(box,'显示文本 / 备注',m.text||'',(v,live)=>changeMark(i,{text:v},live),{disabled:l.locked});
      const g2=grid(box);
      field(g2,'日期 / 备注色',m.color||'#fffdfa',(v,live)=>changeMark(i,{color:v},live),{type:'color',disabled:l.locked});
      field(g2,'高亮 / 线条色',m.background||'#e5c98c',(v,live)=>changeMark(i,{background:v},live),{type:'color',disabled:l.locked});
      field(g2,'符号 / 高亮比例',m.size||1,(v,live)=>changeMark(i,{size:v},live),{type:'number',min:.2,max:4,step:.1,disabled:l.locked});
    });
    if(!marks.length)note(f,'添加日期标注、高亮或替换符号。');
    button(f,'＋ 添加日期标注',()=>{
      patch(l.id,{marks:[...(getLayer(l.id).marks||[]),{id:C.uid('mark'),day:1,year:0,
        month:state().scope==='all'?state().month:0,mode:'highlight',text:'',color:'#fffdfa',background:'#d1a86a',size:1}]});
    },'button compact', 'addDateMark',l.locked);
  }
  function renderInspector(){
    const host=$('inspector'),scroll=host.scrollTop;host.replaceChildren();updateFontOptions();
    if(inspectorTab==='canvas'){
      const sc=scene(),c=sc.canvas;
      const summary=el('div',{class:'inspector-summary'},null,host),title=el('div',{},null,summary);
      el('h3',{},'画布设置',title);el('p',{},'输出尺寸与底色',title);
      const f=formGroup(host,'分辨率');
      const g=grid(f);
      field(g,'宽度 (px)',c.width,(v,live)=>patchCanvas(c.ratio?{width:v,height:Math.round(v*C.H/C.W)}:{width:v},live),
        {type:'number',min:1,max:16384,step:1,id:'canvas-width'});
      field(g,'高度 (px)',c.height,(v,live)=>patchCanvas(c.ratio?{height:v,width:Math.round(v*C.W/C.H)}:{height:v},live),
        {type:'number',min:1,max:16384,step:1,id:'canvas-height'});
      check(f,'锁定原稿比例 1125 : 2436',c.ratio,v=>patchCanvas(v?{ratio:true,height:Math.round(c.width*C.H/C.W)}:{ratio:false}),{id:'canvas-ratio'});
      field(f,'画布适配方式',c.fit,v=>patchCanvas({fit:v}),{options:[['stretch','铺满自定义画布'],['contain','保持比例并留空']]});
      note(f,'各图层使用 1125 × 2436 的参考坐标；输出分辨率统一缩放。');
      const bg=formGroup(host,'背景');
      field(bg,'背景色（图层透明部分）',c.color,(v,live)=>patchCanvas({color:v},live),{type:'color',id:'canvas-color'});
      field(bg,'背景色不透明度',c.alpha,(v,live)=>patchCanvas({alpha:v},live),{type:'number',min:0,max:1,step:.05,id:'canvas-alpha'});
      const bgLayer=sc.layers.find(l=>l.role==='background');
      if(bgLayer){
        check(bg,'显示原背景图层',bgLayer.visible,v=>patch(bgLayer.id,{visible:v}));
        button(bg,'编辑 / 替换背景图层',()=>selectLayer(bgLayer.id,{scroll:true}),'button compact');
      }
      button(host,'恢复原稿画布尺寸',()=>patchCanvas({...C.defaultScene(state().month,state().lang).canvas}),'button compact');
      host.scrollTop=scroll;return;
    }
    const l=getLayer();
    if(!l){note(host,'请从左侧选择一个图层，或新建图层。');return;}
    const sum=el('div',{class:'inspector-summary'},null,host),heading=el('div',{},null,sum);
    el('h3',{},l.name,heading);el('p',{},(KIND[l.kind]||l.kind)+(l.visible?' · 显示':' · 隐藏'),heading);
    button(sum,l.locked?'解锁':'锁定',()=>patch(l.id,{locked:!l.locked}),'button compact','toggleLock');
    if(l.locked)el('div',{class:'locked-note'},'此图层已锁定。解锁后可编辑和拖动。',host);
    field(host,'图层名称',l.name,(v,live)=>patch(l.id,{name:v},live),{id:'prop-name'});
    check(host,'显示此图层',l.visible,v=>patch(l.id,{visible:v}),{id:'prop-visible'});
    layoutFields(host,l);
    if(l.kind==='image'){
      const f=formGroup(host,'图像素材');
      const rec=l.source?.type==='custom'?state().images[l.source.id]:null;
      note(f,rec?rec.name+' · '+rec.width+' × '+rec.height:'原稿独立素材 · '+l.width+' × '+l.height);
      const a=el('div',{class:'form-actions'},null,f);
      button(a,'替换本图层图片',()=>{
        imageIntent={mode:'replace',id:l.id,scope:state().scope};$('imageFile').click();
      },'button compact','replaceImage',l.locked);
      if(l.original)button(a,'恢复原始素材',()=>restoreSource(l),'button compact',null,l.locked);
      layerField(f,l,'图像适配','fit',{options:[['stretch','拉伸至图层尺寸'],['contain','完整显示'],['cover','裁切铺满']]});
      if(l.clipShape)layerCheck(f,l,'保留原稿拱形裁切','clip');
      if(l.role==='frame'||l.role==='decoration'||l.role==='panel'||l.role==='custom'){
        check(f,'统一着色',!!l.tint,v=>patch(l.id,{tint:v?'#e6c88a':''}),{disabled:l.locked});
        if(l.tint)layerField(f,l,'着色颜色','tint',{type:'color'});
        if(l.role==='frame'||l.role==='decoration')layerField(f,l,'纹饰粗细变化 (px)','edgeThickness',{type:'number',min:-3,max:10,step:.5});
      }
      note(f,'PNG、WebP、SVG 和 JPG 可直接导入。相互融合的光影保留在原图层中。');
    }else if(l.kind==='text'||l.kind==='year'){
      const f=formGroup(host,'文字内容');
      layerField(f,l,l.kind==='year'?'年份文本（支持 {year}）':'可编辑文字','text',{type:'textarea',rows:l.kind==='year'?2:3});
      note(f,'可用 {year}、{month}、{mm}、{monthName} 和 {lang} 动态变量。');
      if(l.kind==='year'){
        layerCheck(f,l,'上下两组年份数字叠写','stacked');
        const g=grid(f);layerField(g,l,'第二组横向偏移','secondOffset',{type:'number',min:-300,max:400,step:1});
        layerField(g,l,'两组数字行距','lineHeight',{type:'number',min:1,max:400,step:1});
      }
      fontFields(host,l,l.kind!=='year');
      shadowFields(host,l);
    }else if(l.kind==='weekdays'){
      const f=formGroup(host,'星期显示模式');
      layerField(f,l,'此图层星期模式','labelMode',{options:[['inherit','跟随顶部独立星期设置'],['en','英文 SUN…'],['zh','中文 日…'],['custom','本图层自定义']]});
      const actual=C.weekdayLabels(state(),l);
      if(l.labelMode==='custom'){
        const g=grid(f);
        C.WEEK_ZH.forEach((d,i)=>field(g,'星期'+d,l.labels?.[i]??actual[i],(v,live)=>{
          const labels=[...(getLayer(l.id).labels||C.WEEK)];labels[i]=v;patch(l.id,{labels},live);
        },{disabled:l.locked,id:'weekday-label-'+i}));
        const a=el('div',{class:'form-actions'},null,f);
        button(a,'英文缩写',()=>patch(l.id,{labels:[...C.WEEK]}),'button compact',null,l.locked);
        button(a,'中文简写',()=>patch(l.id,{labels:[...C.WEEK_ZH]}),'button compact',null,l.locked);
        button(a,'周日、周一…',()=>patch(l.id,{labels:C.WEEK_ZH.map(x=>'周'+x)}),'button compact',null,l.locked);
      }else{
        note(f,'当前：'+actual.join(' / '));
        button(f,'编辑全局自定义星期',()=>openWeekdayDialog(),'button compact');
      }
      layerCheck(f,l,'六行月份自动上移星期行','autoRows');
      fontFields(host,l);
    }else if(l.kind==='dates'){
      const f=formGroup(host,'日期排列');
      layerField(f,l,'日期行布局','autoRows',{options:[['reference','原稿自适应（4 / 5 / 6 行）'],['fixed','固定首行和行距'],['spread','在指定高度内均匀分布']]});
      layerField(f,l,'日期行间距 (px)','rowGap',{type:'number',min:1,max:400,step:.5});
      if(l.autoRows==='spread')note(f,'使用图层高度决定首末日期行距离。');
      fontFields(host,l);
      const wk=formGroup(host,'周末样式');
      layerCheck(wk,l,'单独设置周六与周日','weekendDifferent');
      if(l.weekendDifferent){
        const g=grid(wk);layerField(g,l,'周末字体颜色','weekendColor',{type:'color'});
        layerField(g,l,'周末字重','weekendWeight',{options:[[300,'Light 300'],[400,'Regular 400'],[500,'Medium 500'],[600,'SemiBold 600'],[700,'Bold 700'],[900,'Black 900']],numeric:true});
      }
      const mg=grid(wk);layerField(mg,l,'高亮直径','highlightSize',{type:'number',min:5,max:150,step:1});
      layerField(mg,l,'备注字号','noteSize',{type:'number',min:5,max:100,step:1});
      markFields(host,l);
    }else if(l.kind==='shape'){
      const f=formGroup(host,'图形样式');
      if(l.shape!=='path')layerField(f,l,'形状','shape',{options:[['rect','矩形'],['ellipse','椭圆'],['line','线条']]});
      check(f,'填充图形',l.fill!=='none',v=>patch(l.id,{fill:v?'#e9d197':'none'}),{disabled:l.locked});
      if(l.fill!=='none')layerField(f,l,'填充颜色','fill',{type:'color'});
      check(f,'描边',l.stroke!=='none'&&l.strokeWidth>0,v=>patch(l.id,v?{stroke:'#e9d197',strokeWidth:3}:{stroke:'none',strokeWidth:0}),{disabled:l.locked});
      if(l.stroke!=='none'&&l.strokeWidth>0){
        const g=grid(f);layerField(g,l,'描边颜色','stroke',{type:'color'});
        layerField(g,l,'描边粗细','strokeWidth',{type:'number',min:0,max:100,step:.5});
      }
      if(l.shape==='rect')layerField(f,l,'圆角','radius',{type:'number',min:0,max:1000,step:1});
      shadowFields(host,l);
    }
    host.scrollTop=scroll;
  }
  function restoreSource(l){
    const orig=C.defaultScene(state().month,state().lang).layers.find(x=>x.id===l.id);
    if(!orig)return;
    if(state().scope==='all'){
      store.mutate(s=>{
        const b=C.block(s,'all');
        if(b.patches[l.id]){
          delete b.patches[l.id].source;delete b.patches[l.id].clip;delete b.patches[l.id].fit;
        }
      });
    }else patch(l.id,{source:orig.source,clip:orig.clip,fit:orig.fit});
    toast('原始素材已恢复。');
  }
  function layerDragOrder(from,to){
    if(from===to)return;
    const ids=scene().layers.map(l=>l.id).reverse(),i=ids.indexOf(from),j=ids.indexOf(to);
    if(i<0||j<0)return;
    ids.splice(i,1);ids.splice(ids.indexOf(to),0,from);
    store.mutate(s=>C.reorder(s,ids.reverse()));
  }
  function renderLayers(scroll=false){
    const host=$('layersList'),sc=scene(),top=host.scrollTop;
    if(!sc.layers.some(l=>l.id===selectedId))selectedId=sc.layers.at(-1)?.id||null;
    host.replaceChildren();$('layerCount').textContent=sc.layers.length;
    const visual=[...sc.layers].reverse();
    for(const l of visual){
      const row=el('div',{class:'layer-row'+(l.id===selectedId?' active':'')+(l.visible?'':' invisible'),
        role:'button',tabindex:'0',draggable:'true',dataset:{layerId:l.id}},null,host);
      row.title=l.name;
      const eye=button(row,l.visible?'◉':'○',e=>{e.stopPropagation();patch(l.id,{visible:!l.visible});},
        'layer-ctrl'+(l.visible?'':' off'));
      eye.title=l.visible?'隐藏图层':'显示图层';eye.setAttribute('aria-label',eye.title);eye.dataset.action='visibility';
      el('span',{class:'layer-type'},TYPE[l.kind]||'•',row);
      el('span',{class:'layer-name'},l.name,row);
      const lock=button(row,l.locked?'▣':'▢',e=>{e.stopPropagation();patch(l.id,{locked:!l.locked});},
        'layer-ctrl'+(l.locked?'':' off'));
      lock.title=l.locked?'解锁图层':'锁定图层';lock.setAttribute('aria-label',lock.title);lock.dataset.action='lock';
      row.addEventListener('click',()=>selectLayer(l.id));
      row.addEventListener('keydown',e=>{if(e.key==='Enter')selectLayer(l.id);});
      row.addEventListener('dragstart',e=>{e.dataTransfer.setData('text/plain',l.id);e.dataTransfer.effectAllowed='move';});
      row.addEventListener('dragover',e=>{e.preventDefault();row.classList.add('drag-over');});
      row.addEventListener('dragleave',()=>row.classList.remove('drag-over'));
      row.addEventListener('drop',e=>{e.preventDefault();row.classList.remove('drag-over');layerDragOrder(e.dataTransfer.getData('text/plain'),l.id);});
    }
    host.scrollTop=top;
    if(scroll&&selectedId)host.querySelector('[data-layer-id="'+CSS.escape(selectedId)+'"]')?.scrollIntoView({block:'nearest'});
    const l=getLayer(),idx=sc.layers.findIndex(x=>x.id===selectedId);
    $('layerUp').disabled=!l||idx===sc.layers.length-1;$('layerDown').disabled=!l||idx<=0;
    $('duplicateLayer').disabled=!l;$('deleteLayer').disabled=!l||l.locked;
    $('restoreLayer').disabled=!l||!C.defaultScene(state().month,state().lang).layers.some(x=>x.id===l.id);
  }
  function moveLayer(dir){
    const ids=scene().layers.map(l=>l.id),i=ids.indexOf(selectedId),j=i+dir;
    if(i<0||j<0||j>=ids.length)return;
    [ids[i],ids[j]]=[ids[j],ids[i]];store.mutate(s=>C.reorder(s,ids));
  }
  function add(kind,sub){
    const l=C.newLayer(kind,sub);selectedId=l.id;inspectorTab='layer';store.mutate(s=>C.addLayer(s,l));
  }
  function duplicate(){
    const l=getLayer();if(!l)return;
    const newL={...C.clone(l),id:C.uid(),name:l.name+' 副本',x:l.x+24,y:l.y+24,locked:false,original:false};
    selectedId=newL.id;store.mutate(s=>C.addLayer(s,newL));toast('已复制图层。');
  }
  function controls(){
    const s=state(),sc=scene(),lang=s.lang;
    $('langZh').classList.toggle('active',lang==='zh');$('langEn').classList.toggle('active',lang==='en');
    if(document.activeElement!==$('yearInput'))$('yearInput').value=s.year;
    const month=$('monthSelect');
    if(month.dataset.lang!==lang){
      month.dataset.lang=lang;month.replaceChildren();
      for(let i=0;i<=12;i++)el('option',{value:i},(i?String(i).padStart(2,'0')+' · ':'00 · ')+C.pageName(i,lang),month);
    }
    month.value=s.month;$('weekStart').value=s.weekStart;$('weekdayMode').value=s.weekdayMode;
    $('customWeekdaysBtn').hidden=s.weekdayMode!=='custom';
    $('scopeMonth').classList.toggle('active',s.scope==='month');$('scopeAll').classList.toggle('active',s.scope==='all');
    $('scopeBadge').textContent=s.scope==='all'?'全年':'本页';
    let msg=s.scope==='all'?'应用于当前语言的全部页面；单页覆盖优先。':'修改仅应用于当前页面。';
    if(s.edits[lang].months[s.month]?.ignoreGlobal)msg+=' 当前页独立使用原稿，可恢复继承。';
    $('scopeNote').textContent=msg;
    $('undoBtn').disabled=store.past.length===0&&!store.editStart;$('redoBtn').disabled=store.future.length===0;
    $('guidesBtn').setAttribute('aria-pressed',String(s.guides));
    $('pageEyebrow').textContent=s.year+' / '+(s.month?'MONTH '+String(s.month).padStart(2,'0'):'COVER');
    $('pageTitle').textContent=C.pageName(s.month,lang);
    $('previewDimensions').textContent=sc.canvas.width+' × '+sc.canvas.height+' px';
    const c=s.month?C.calendar(s.year,s.month,s.weekStart):null;
    $('dateStatus').textContent=c?c.count+' 天 · '+c.rows+' 行':'首页排版';
    setTab();
  }
  function updateZoom(){
    if(!currentSVG)return;
    const s=state(),c=currentScene.canvas,stage=$('stage'),ratio=c.width/c.height;
    const fitW=Math.max(80,Math.min(stage.clientWidth-36,(stage.clientHeight-36)*ratio));
    let w=fitW*s.zoom/100,h=w/ratio;
    $('artboard').style.width=w+'px';$('artboard').style.height=h+'px';
    currentSVG.style.width=w+'px';currentSVG.style.height=h+'px';
    $('stageInner').style.width=Math.max(stage.clientWidth,w+36)+'px';
    $('stageInner').style.height=Math.max(stage.clientHeight,h+36)+'px';
    $('zoomSlider').max=Math.max(400,Math.ceil(c.width/fitW*100/5)*5);
    $('zoomSlider').value=s.zoom;$('zoomValue').textContent=Math.round(s.zoom)+'%';
    $('zoomSlider').title='以适合窗口的显示尺寸为 100%';
  }
  function svgOverlay(){
    if(!currentSVG)return null;
    currentSVG.querySelector('.editor-overlay')?.remove();
    return C.svgElement('g',{class:'editor-overlay','pointer-events':'none'},currentSVG);
  }
  function paintOverlay(force=false){
    if(!currentSVG)return;
    currentSVG.querySelector('.editor-overlay')?.remove();
    if(!state().guides&&!force&&!drag)return;
    const over=svgOverlay(),E=C.svgElement;
    if(state().guides){
      const style={stroke:'#77c5e4','stroke-width':1.5,'stroke-dasharray':'8 9',opacity:.72};
      E('line',{x1:C.W/2,y1:0,x2:C.W/2,y2:C.H,...style},over);
      E('line',{x1:0,y1:C.H/2,x2:C.W,y2:C.H/2,...style},over);
      if(state().month){
        E('rect',{x:95,y:1708,width:936,height:541,fill:'none',...style},over);
      }
    }
    const g=currentSVG.querySelector('[data-layer-id="'+CSS.escape(selectedId||'')+'"]');
    if(g){
      try{
        const b=g.getBBox(),o=E('g',{transform:g.getAttribute('transform')},over);
        if(b.width||b.height){
          const sty={stroke:'#ffe19e','stroke-width':2.5,'stroke-dasharray':'10 6',fill:'none'};
          E('rect',{x:b.x-3,y:b.y-3,width:Math.max(5,b.width+6),height:Math.max(5,b.height+6),...sty},o);
          for(const [x,y] of [[b.x,b.y],[b.x+b.width,b.y],[b.x+b.width,b.y+b.height],[b.x,b.y+b.height]])
            E('rect',{x:x-4,y:y-4,width:8,height:8,fill:'#ffe19e',stroke:'#201b26','stroke-width':1},o);
        }
      }catch(error){}
    }
  }
  async function preview(){
    const token=++drawToken,sc=scene(),snapshot=state();
    try{
      await Promise.all([C.loadSceneAssets(sc),C.installFonts(snapshot)]);
      if(token!==drawToken||drag)return;
      currentScene=sc;currentSVG=C.renderSVG(snapshot,sc);
      $('artboard').replaceChildren(currentSVG);
      currentSVG.addEventListener('pointerdown',beginDrag);
      updateZoom();paintOverlay();
    }catch(error){if(token===drawToken)toast(error.message||'无法渲染页面。',true);}
  }
  function schedulePreview(){
    if(frame!=null)cancelAnimationFrame(frame);
    frame=requestAnimationFrame(()=>{frame=null;preview();});
  }
  function point(e,svg=currentSVG){
    const m=svg.getScreenCTM();const p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;return p.matrixTransform(m.inverse());
  }
  function beginDrag(e){
    if(e.button!==0||!currentSVG)return;
    const g=e.target.closest('[data-layer-id]');
    if(!g)return;
    const id=g.dataset.layerId,l=getLayer(id);if(!l)return;
    if(id!==selectedId)selectLayer(id);
    if(l.locked){paintOverlay(true);return;}
    const p=point(e);drag={id,g,l,origin:p,x:l.x,y:l.y,moved:false,pointer:e.pointerId};
    e.preventDefault();paintOverlay(true);
  }
  window.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.pointer)return;
    const p=point(e),dx=p.x-drag.origin.x,dy=p.y-drag.origin.y;
    if(Math.max(Math.abs(dx),Math.abs(dy))>.8)drag.moved=true;
    if(!drag.moved)return;
    drag.x=Math.round((drag.l.x+dx)*10)/10;drag.y=Math.round((drag.l.y+dy)*10)/10;
    drag.g.setAttribute('transform',C.layerTransform({...drag.l,x:drag.x,y:drag.y}));
    const x=$('prop-x'),y=$('prop-y');if(x)x.value=drag.x;if(y)y.value=drag.y;
    paintOverlay(true);e.preventDefault();
  },{passive:false});
  function finishDrag(e){
    if(!drag||e?.pointerId!=null&&e.pointerId!==drag.pointer)return;
    const d=drag;drag=null;
    if(d.moved)patch(d.id,{x:d.x,y:d.y});else paintOverlay();
  }
  window.addEventListener('pointerup',finishDrag);window.addEventListener('pointercancel',finishDrag);
  window.addEventListener('blur',()=>{if(drag)finishDrag();store.finish();});

  function navigate(m){
    const s=state();m=(Number(m)+13)%13;
    store.mutate(st=>st.month=m,{history:false,reason:'navigate'});
    if(!scene().layers.some(l=>l.id===selectedId))selectedId='title';
  }
  function openWeekdayDialog(){
    const host=$('weekdayFields');host.replaceChildren();
    C.WEEK_ZH.forEach((d,i)=>{
      const w=el('label',{},null,host);el('span',{},'星期'+d,w);
      const inp=el('input',{type:'text',id:'global-weekday-'+i},null,w);inp.value=state().weekdayLabels[i]??C.WEEK[i];
    });
    $('weekdayDialog').showModal();
  }
  function setWeekdayDialogValues(values){values.forEach((v,i)=>$('global-weekday-'+i).value=v);}
  async function openOverview(){
    const token=++overviewToken,host=$('overviewGrid'),s=C.clone(state());
    $('overviewTitle').textContent=s.year+' 年 · '+(s.lang==='zh'?'中文版':'English')+' 全年预览';
    host.replaceChildren();$('overviewDialog').showModal();
    const cards=[];
    for(let m=0;m<=12;m++){
      const card=el('button',{class:'overview-card'+(m===s.month?' current':''),type:'button',dataset:{month:m}},null,host);
      const thumb=el('div',{class:'overview-thumb'},null,card);el('span',{class:'placeholder'},'加载素材…',thumb);
      el('div',{class:'overview-label'},String(m).padStart(2,'0')+' · '+C.pageName(m,s.lang),card);
      card.addEventListener('click',()=>{$('overviewDialog').close();navigate(m);});
      cards.push(thumb);
    }
    await C.installFonts(s);
    for(let m=0;m<=12;m++){
      if(token!==overviewToken||!$('overviewDialog').open)return;
      const sc=C.scene(s,m,s.lang);
      try{
        await C.loadSceneAssets(sc);if(token!==overviewToken)return;
        cards[m].style.aspectRatio=sc.canvas.width+' / '+sc.canvas.height;
        cards[m].replaceChildren(C.renderSVG(s,sc));
      }catch(error){cards[m].textContent='素材读取失败';}
    }
  }
  const exportPatch=p=>store.mutate(s=>Object.assign(s.exports,p),{history:false,reason:'export'});
  function exportMonths(){
    const s=state(),ex=s.exports;
    if(ex.scope==='current')return [s.month];
    if(ex.scope==='selected')return [...new Set(ex.selected.map(Number))].filter(m=>m>=0&&m<=12).sort((a,b)=>a-b);
    return Array.from({length:12+(ex.includeCover?1:0)},(_,i)=>i+(ex.includeCover?0:1));
  }
  function syncExport(){
    if(!$('exportDialog').open)return;
    const s=state(),e=s.exports;
    document.querySelectorAll('[data-export-scope]').forEach(b=>b.classList.toggle('active',b.dataset.exportScope===e.scope));
    document.querySelectorAll('[data-format]').forEach(b=>b.classList.toggle('active',b.dataset.format===e.format));
    $('exportMonthChoices').hidden=e.scope!=='selected';$('includeCoverRow').hidden=e.scope!=='all';
    $('includeCover').checked=e.includeCover;
    $('transparentExport').checked=e.format!=='jpg'&&e.transparent;$('transparentExport').disabled=e.format==='jpg';
    $('jpgQualityRow').hidden=e.format!=='jpg';$('jpgQuality').value=Math.round(e.quality*100);$('jpgQualityValue').value=Math.round(e.quality*100)+'%';
    $('customExportSize').checked=e.customSize;$('exportRatio').checked=e.ratio;
    for(const [id,key] of [['exportWidth','width'],['exportHeight','height']]){
      $(id).disabled=!e.customSize;
      if(document.activeElement!==$(id))$(id).value=e.customSize?e[key]:scene().canvas[key];
    }
    $('exportRatio').disabled=!e.customSize;
    if(document.activeElement!==$('exportFilename'))$('exportFilename').value=e.filename;
    if(document.activeElement!==$('exportZipName'))$('exportZipName').value=e.zipName;
    const host=$('exportMonthChoices');
    if(e.scope==='selected'){
      host.replaceChildren();
      for(let m=0;m<=12;m++)button(host,m===0?'首页':m+' 月',()=>{
        const sel=new Set(state().exports.selected);if(sel.has(m))sel.delete(m);else sel.add(m);
        exportPatch({selected:[...sel]});
      },'month-choice'+(e.selected.includes(m)?' active':''));
    }
    const months=exportMonths(),batch=e.scope!=='current';
    $('zipNameRow').hidden=!batch;
    $('exportExample').textContent='示例：'+C.outputName(s,months[0]??s.month,e.filename,e.format);
    $('exportSummary').textContent=months.length+' 页 · '+e.format.toUpperCase()+(batch?' · ZIP':'');
    $('runExport').disabled=!months.length||!!exportController;
  }
  async function runExport(){
    if(exportController)return;
    const s=C.clone(state()),e=s.exports,months=exportMonths();
    if(!months.length)return toast('请选择至少一个页面。',true);
    exportController=new AbortController();$('exportProgress').hidden=false;$('cancelExport').hidden=false;$('runExport').disabled=true;
    $('exportMeter').max=months.length;$('exportMeter').value=0;
    const progress=(i,n,m)=>{$('exportMeter').value=i;$('exportProgressText').textContent=i===n?'已完成全部页面':'正在生成 '+(i+1)+' / '+n+' · '+C.pageName(m,s.lang);};
    try{
      let blob,name;
      if(e.scope==='current'){
        progress(0,1,months[0]);blob=await C.exportPage(s,months[0],e);name=C.outputName(s,months[0],e.filename,e.format);
        if(exportController.signal.aborted)throw new DOMException('已取消','AbortError');progress(1,1,null);
      }else{
        blob=await C.exportBatch(s,months,e,progress,exportController.signal);
        name=C.cleanFilename(C.interpolate(e.zipName,s.year,s.month,s.lang).replace(/\.zip$/i,''))+'.zip';
      }
      C.download(blob,name);toast('导出完成 · '+name);$('exportDialog').close();
    }catch(error){toast(error.name==='AbortError'?'已取消生成。':('导出失败：'+error.message),error.name!=='AbortError');}
    finally{
      exportController=null;$('exportProgress').hidden=true;$('cancelExport').hidden=true;syncExport();
    }
  }
  // Navigation and primary actions.
  $('langZh').addEventListener('click',()=>store.mutate(s=>s.lang='zh',{history:false,reason:'navigate'}));
  $('langEn').addEventListener('click',()=>store.mutate(s=>s.lang='en',{history:false,reason:'navigate'}));
  $('yearInput').addEventListener('input',()=>{
    const year=Number($('yearInput').value);
    if(Number.isInteger(year)&&year>=1&&year<=999999)store.mutate(s=>s.year=year,{live:true});
  });
  $('yearInput').addEventListener('change',()=>{store.finish();$('yearInput').value=state().year;});
  $('monthSelect').addEventListener('change',e=>navigate(Number(e.target.value)));
  $('prevMonth').addEventListener('click',()=>navigate(state().month-1));$('nextMonth').addEventListener('click',()=>navigate(state().month+1));
  $('weekStart').addEventListener('change',e=>store.mutate(s=>s.weekStart=Number(e.target.value)));
  $('weekdayMode').addEventListener('change',e=>{
    store.mutate(s=>s.weekdayMode=e.target.value);
    if(e.target.value==='custom')openWeekdayDialog();
  });
  $('customWeekdaysBtn').addEventListener('click',openWeekdayDialog);
  $('weekdayShortZh').addEventListener('click',()=>setWeekdayDialogValues(C.WEEK_ZH));
  $('weekdayLongZh').addEventListener('click',()=>setWeekdayDialogValues(C.WEEK_ZH.map(x=>'周'+x)));
  $('weekdayEnglish').addEventListener('click',()=>setWeekdayDialogValues(C.WEEK));
  $('saveWeekdays').addEventListener('click',()=>{
    const labels=Array.from({length:7},(_,i)=>$('global-weekday-'+i).value);
    store.mutate(s=>{s.weekdayLabels=labels;s.weekdayMode='custom';});$('weekdayDialog').close();
  });
  $('scopeMonth').addEventListener('click',()=>store.mutate(s=>s.scope='month',{history:false,reason:'scope'}));
  $('scopeAll').addEventListener('click',()=>store.mutate(s=>s.scope='all',{history:false,reason:'scope'}));
  $('overviewBtn').addEventListener('click',openOverview);
  $('overviewDialog').addEventListener('close',()=>overviewToken++);
  $('layerTab').addEventListener('click',()=>{inspectorTab='layer';setTab();renderInspector();});
  $('canvasTab').addEventListener('click',()=>{inspectorTab='canvas';setTab();renderInspector();});
  $('addLayerBtn').addEventListener('click',e=>{e.stopPropagation();$('addMenu').hidden=!$('addMenu').hidden;});
  document.addEventListener('click',e=>{if(!e.target.closest('.add-wrap'))$('addMenu').hidden=true;});
  document.querySelectorAll('[data-add]').forEach(b=>b.addEventListener('click',()=>{
    $('addMenu').hidden=true;const k=b.dataset.add;
    if(k==='image'){imageIntent={mode:'new',scope:state().scope};$('imageFile').click();}
    else if(k==='text')add('text');else add('shape',k);
  }));
  $('layerUp').addEventListener('click',()=>moveLayer(1));$('layerDown').addEventListener('click',()=>moveLayer(-1));
  $('duplicateLayer').addEventListener('click',duplicate);
  $('deleteLayer').addEventListener('click',()=>{
    const l=getLayer();if(l&&!l.locked){store.mutate(s=>C.deleteLayer(s,l.id));toast('已删除图层，可撤销。');}
  });
  $('restoreLayer').addEventListener('click',()=>{
    if(selectedId){store.mutate(s=>C.resetLayer(s,selectedId));toast('已恢复所选原稿图层。');}
  });
  $('guidesBtn').addEventListener('click',()=>store.mutate(s=>s.guides=!s.guides,{history:false,reason:'view'}));
  $('zoomSlider').addEventListener('input',e=>{state().zoom=Number(e.target.value);updateZoom();store.schedule();});
  $('zoomFit').addEventListener('click',()=>store.mutate(s=>s.zoom=100,{history:false,reason:'view'}));
  $('zoomActual').addEventListener('click',()=>{
    const sc=scene(),stage=$('stage'),fit=Math.max(80,Math.min(stage.clientWidth-36,(stage.clientHeight-36)*sc.canvas.width/sc.canvas.height));
    store.mutate(s=>s.zoom=sc.canvas.width/fit*100,{history:false,reason:'view'});
  });
  $('undoBtn').addEventListener('click',()=>store.undo());$('redoBtn').addEventListener('click',()=>store.redo());
  window.addEventListener('keydown',e=>{
    if(!e.ctrlKey&&!e.metaKey)return;
    if(/INPUT|TEXTAREA/.test(document.activeElement?.tagName||'')&&!e.shiftKey)return;
    if(e.key.toLowerCase()==='z'){e.preventDefault();if(e.shiftKey)store.redo();else store.undo();}
    else if(e.key.toLowerCase()==='y'){e.preventDefault();store.redo();}
  });
  $('saveTemplateBtn').addEventListener('click',async()=>{
    store.finish();await store.flush();
    const s=state(),blob=new Blob([JSON.stringify(s,null,2)],{type:'application/json;charset=utf-8'});
    C.download(blob,'CalendarTemplate-'+s.year+'.json');toast('模板 JSON 已保存，包含导入的图像和字体。');
  });
  $('loadTemplateBtn').addEventListener('click',()=>$('templateFile').click());
  $('templateFile').addEventListener('change',async e=>{
    const f=e.target.files[0];e.target.value='';if(!f)return;
    try{const data=JSON.parse(await f.text());store.replace(data);toast('模板已导入。');}
    catch(error){toast('无法导入模板：'+error.message,true);}
  });
  $('imageFile').addEventListener('change',async e=>{
    const file=e.target.files[0],intent=imageIntent;e.target.value='';imageIntent=null;
    if(!file||!intent)return;
    try{
      const rec=await C.importImage(file);
      if(intent.mode==='replace'){
        const l=getLayer(intent.id);if(!l)return;
        store.mutate(s=>{s.images[rec.id]=rec;C.patchLayer(s,l.id,{source:{type:'custom',id:rec.id},
          fit:l.role==='portrait'?'cover':l.fit,clip:l.role==='portrait'&&!!l.clipShape},intent.scope);});
      }else{
        const l=C.newLayer('image');l.name=rec.name;l.source={type:'custom',id:rec.id};
        l.width=Math.min(600,rec.width);l.height=l.width*rec.height/rec.width;
        if(l.height>1200){l.height=1200;l.width=l.height*rec.width/rec.height;}
        l.x=(C.W-l.width)/2;l.y=(C.H-l.height)/2;selectedId=l.id;
        store.mutate(s=>{s.images[rec.id]=rec;C.addLayer(s,l,intent.scope);});
      }
      toast('图像素材已导入。');
    }catch(error){toast('无法读取图像：'+error.message,true);}
  });
  $('fontFile').addEventListener('change',async e=>{
    const file=e.target.files[0],intent=fontIntent;e.target.value='';fontIntent=null;
    if(!file)return;
    try{
      const rec=await C.importFont(file);store.mutate(s=>{
        s.fonts[rec.id]=rec;if(intent?.id)C.patchLayer(s,intent.id,{fontFamily:rec.family},intent.scope);
      });toast('字体已导入：'+rec.name);
    }catch(error){toast('无法读取字体：'+error.message,true);}
  });
  $('resetBtn').addEventListener('click',()=>$('resetDialog').showModal());
  document.querySelectorAll('[data-reset]').forEach(b=>b.addEventListener('click',()=>{
    const code=b.dataset.reset;
    if(code==='project'){store.replace(C.defaultState());}
    else store.mutate(s=>{
      if(code==='inherit')delete s.edits[s.lang].months[s.month];
      else if(code==='page')s.edits[s.lang].months[s.month]={...C.newBlock(),ignoreGlobal:true};
      else s.edits[s.lang]={all:C.newBlock(),months:{}};
    });
    $('resetDialog').close();toast('已恢复，可撤销。');
  }));
  $('helpBtn').addEventListener('click',()=>$('helpDialog').showModal());
  document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>{
    if(b.dataset.close==='exportDialog'&&exportController)exportController.abort();
    $(b.dataset.close).close();
  }));
  $('exportBtn').addEventListener('click',()=>{store.finish();$('exportDialog').showModal();syncExport();});
  document.querySelectorAll('[data-export-scope]').forEach(b=>b.addEventListener('click',()=>exportPatch({scope:b.dataset.exportScope})));
  document.querySelectorAll('[data-format]').forEach(b=>b.addEventListener('click',()=>exportPatch({format:b.dataset.format})));
  $('includeCover').addEventListener('change',e=>exportPatch({includeCover:e.target.checked}));
  $('transparentExport').addEventListener('change',e=>exportPatch({transparent:e.target.checked}));
  $('jpgQuality').addEventListener('input',e=>exportPatch({quality:Number(e.target.value)/100}));
  $('customExportSize').addEventListener('change',e=>exportPatch(e.target.checked?{customSize:true,width:scene().canvas.width,height:scene().canvas.height}:{customSize:false}));
  $('exportRatio').addEventListener('change',e=>exportPatch(e.target.checked?{ratio:true,height:Math.round(state().exports.width*C.H/C.W)}:{ratio:false}));
  $('exportWidth').addEventListener('input',e=>{
    const v=Number(e.target.value);if(v>=1&&v<=16384)exportPatch(state().exports.ratio?{width:v,height:Math.round(v*C.H/C.W)}:{width:v});
  });
  $('exportHeight').addEventListener('input',e=>{
    const v=Number(e.target.value);if(v>=1&&v<=16384)exportPatch(state().exports.ratio?{height:v,width:Math.round(v*C.W/C.H)}:{height:v});
  });
  $('exportFilename').addEventListener('input',e=>exportPatch({filename:e.target.value}));
  $('exportZipName').addEventListener('input',e=>exportPatch({zipName:e.target.value}));
  $('runExport').addEventListener('click',runExport);$('cancelExport').addEventListener('click',()=>exportController?.abort());
  $('exportDialog').addEventListener('cancel',()=>exportController?.abort());

  store.onSave=status=>{
    $('saveStatus').textContent=status==='pending'?'正在保存…':status==='saved'?'已自动保存':'自动保存失败 · 请保存模板';
    $('saveStatus').style.color=status==='error'?'#dfa2a7':'';
  };
  store.listen((reason,s)=>{
    if(reason==='export'){syncExport();return;}
    if(reason==='view'){controls();updateZoom();paintOverlay();return;}
    if(reason==='live'){controls();schedulePreview();return;}
    controls();renderLayers();renderInspector();schedulePreview();
  });
  new ResizeObserver(()=>updateZoom()).observe($('stage'));
  window.addEventListener('pagehide',()=>store.flush());
  // Expose the same scene/export pipeline for reproducible local validation.
  window.CalApp={store,getState:state,getScene:scene,selectLayer,navigate,refresh:()=>{controls();renderLayers();renderInspector();return preview();},
    exportPage:(m,opts)=>C.exportPage(state(),m,opts),exportBatch:(ms,opts)=>C.exportBatch(state(),ms,opts)};
  store.init().then(()=>{controls();renderLayers();renderInspector();schedulePreview();});
})();
