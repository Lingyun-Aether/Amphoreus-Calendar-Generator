/* Reference geometry, font defaults, and per-page scene composition. */
(() => {
  const C=window.Cal, REF='Reference Outline', SANS='HarmonyOS Sans SC',
    SERIF='Noto Serif SC';
  C.REF_FONT=REF; C.SANS_FONT=SANS; C.SERIF_FONT=SERIF;
  const GOLD='#f3e3b8';
  const base=(id,name,kind,x,y,width,height,extra={})=>({
    id,name,kind,x,y,width,height,rotation:0,opacity:1,visible:true,locked:false,...extra
  });
  const txt=(id,name,text,x,y,width,height,extra={})=>base(id,name,'text',x,y,width,height,{
    text,fontFamily:SANS,fontSize:24,fontWeight:400,italic:false,letterSpacing:0,lineHeight:30,
    align:'left',baseline:23,color:GOLD,shadow:false,shadowX:2,shadowY:3,shadowBlur:2.2,shadowOpacity:.55,
    fitWidth:false,...extra
  });
  function boxFor(shapes) {
    const x=Math.min(...shapes.map(s=>s.x)),y=Math.min(...shapes.map(s=>s.y));
    const w=Math.max(...shapes.map(s=>s.x+s.w))-x,h=Math.max(...shapes.map(s=>s.y+s.h))-y;
    return {x,y,w,h};
  }
  function refText(id,name,text,shapes,size,extra={}) {
    const {x,y,w,h}=boxFor(shapes);
    const reference={text,baseSize:size,w,h,x,y,parts:shapes.map(s=>({...s,dx:s.x-x,dy:s.y-y}))};
    return txt(id,name,text,x,y,w,h,{
      fontFamily:REF,fontFallback:SERIF,fontSize:size,fontWeight:700,baseFontWeight:700,baseline:size*.91,
      color:shapes[0].color||GOLD,lineHeight:shapes.length>1?shapes[1].y-shapes[0].y:size,
      referenceLineHeight:shapes.length>1?shapes[1].y-shapes[0].y:size,
      reference,shadow:true,shadowX:1.7,shadowY:3.2,shadowBlur:1.6,shadowOpacity:.62,...extra
    });
  }
  C.newBlock=()=>({canvas:{},patches:{},added:[],removed:[],order:null});
  C.defaultState=()=>({
    version:3,lang:'zh',year:2026,month:1,weekStart:0,weekdayMode:'en',weekdayLabels:[...C.WEEK],scope:'month',zoom:100,guides:false,
    edits:{zh:{all:C.newBlock(),months:{}},en:{all:C.newBlock(),months:{}}},
    images:{},fonts:{},
    exports:{format:'png',scope:'current',selected:Array.from({length:13},(_,i)=>i),
      includeCover:true,customSize:false,width:C.W,height:C.H,ratio:true,transparent:false,quality:0.96,
      filename:'{year}-{mm}-{lang}',zipName:'Amphoreus-{year}-{lang}'}
  });
  function locale(m,l){return window.CAL_MANIFEST[m].locales[l];}
  C.pageName=(m,l)=>m===0?(l==='zh'?'首页':'Cover'):(l==='zh'?locale(m,l).text.title:locale(m,l).text.title.replace('\n',' '));
  C.defaultScene=(m,l)=>{
    const M=window.CAL_MANIFEST[m], g=M.locales[l], layers=[];
    const langZh=l==='zh', cover=m===0;
    const canvas={width:C.W,height:C.H,color:'#08070b',alpha:1,ratio:true,fit:'stretch'};
    for (const r of M.layers) {
      layers.push(base(r.id,r.name,'image',r.x,r.y,r.width,r.height,{
        role:r.role,source:{type:'original',month:m,id:r.id},fit:'stretch',tint:'',edgeThickness:0,
        clip:false,clipShape:r.role==='portrait'?M.clip:null,
        locked:r.role==='background'||r.role==='decoration'||r.role==='frame'||r.role==='panel',
        original:true
      }));
    }
    const labelColor=cover?'#e2c78e':'#d6bf86';
    const leftCenter=cover?720:531,rightCenter=cover?700:502;
    layers.push(txt('brandLeft','左侧竖排文字','HONKAI: STAR RAIL',
      46-91,leftCenter-10,182,20,{fontSize:13.3,fontWeight:300,letterSpacing:1.75,baseline:14,align:'center',rotation:-90,
      color:langZh?labelColor:(m===8||m===10||m===12?'#f3e9d0':labelColor),fitWidth:true,lineWidths:[181],baseWidth:182,baseText:'HONKAI: STAR RAIL',locked:true}));
    layers.push(txt('brandRight','右侧竖排文字','AMPHOREUS',
      1081-62,rightCenter-10,124,20,{fontSize:13.3,fontWeight:300,letterSpacing:1.9,baseline:14,align:'center',rotation:-90,
      color:labelColor,fitWidth:true,lineWidths:[113],baseWidth:124,baseText:'AMPHOREUS',locked:true}));
    layers.push(txt('brandLine','插画铭文','HONKAI: STAR RAIL',722,cover?1625:1553,145,26,{
      fontSize:12.5,fontWeight:300,baseline:15.5,letterSpacing:1.4,color:'#f7e8c5',fitWidth:true,
      baseText:'HONKAI: STAR RAIL',baseWidth:145,lineWidths:[145],shadow:true,shadowX:1,shadowY:3,shadowBlur:1.7,shadowOpacity:.48
    }));
    const q=g.quote, qlines=q.lines;
    const qRight=1017,qWidth=Math.max(...qlines.map(r=>r.width)),qBase=qlines[0].baseline;
    layers.push(txt('quote','角色台词',g.text.quote,qRight-qWidth,qBase-q.size,qWidth,
      (qlines.at(-1).baseline-qBase)+q.size+12,{
      fontFamily:SERIF,fontSize:q.size,fontWeight:600,baseline:q.size,align:'right',
      lineHeight:qlines.length>1?qlines[1].baseline-qBase:q.size+8,color:'#fff4df',
      fitWidth:true,baseText:g.text.quote,baseWidth:qWidth,lineWidths:qlines.map(r=>r.advance||r.width),
      shadow:true,shadowX:2.6,shadowY:4.2,shadowBlur:2.3,shadowOpacity:.62
    }));
    const typ=g.titleTypography,tsize=typ?.[0]?.fontSize||(cover?(langZh?132:92):(langZh?130:77));
    const titleLayer=refText('title',cover?'首页主标题':'月份名称',g.text.title,g.titleShapes,tsize,
      {color:g.titleColor,fontFallback:SERIF,texture:true,fontWeight:cover?900:700,baseFontWeight:cover?900:700});
    if(typ?.length){
      const gap=typ.length>1?typ[1].baseline-typ[0].baseline:tsize;
      Object.assign(titleLayer,{fontFamily:SERIF,baseline:typ[0].baseline-titleLayer.y,
        lineHeight:gap,referenceLineHeight:gap,fitWidth:true,baseWidth:titleLayer.width,
        baseText:g.text.title,lineWidths:typ.map(r=>r.advance),lineXOffsets:typ.map(r=>r.x-titleLayer.x)});
    }else titleLayer.fontFamily=SERIF;
    layers.push(titleLayer);
    if(!cover) {
      const mark=g.mark;
      layers.push(base('titleMark','标题星月饰件','shape',mark.x,mark.y,mark.w,mark.h,{
        shape:'path',path:mark.d,pathWidth:mark.w,pathHeight:mark.h,fill:mark.color||GOLD,
        stroke:'none',strokeWidth:0,shadow:true,shadowX:1.5,shadowY:2.5,shadowBlur:1.6,shadowOpacity:.55
      }));
    }
    layers.push(refText('script',cover?'手写副标题':'手写月份缩写',g.scriptShape.text,[g.scriptShape],104,
      {fontWeight:400,baseFontWeight:400,fontFallback:'"Calendar Italic", "Segoe Script", cursive',
        color:g.scriptColor,align:'left',shadowX:1.3,shadowY:2.1,shadowBlur:1.6,shadowOpacity:.48,texture:false}));
    if(cover) {
      const s=g.yearShape;
      layers.push(base('year','年份（叠写）','year',s.x,s.y,s.w,s.h,{
        text:'{year}',reference:{text:'2026',baseSize:100,w:s.w,h:s.h,x:s.x,y:s.y,
          parts:[{...s,dx:0,dy:0}]},fontFamily:REF,fontFallback:'"Calendar Numerals", "Times New Roman", serif',
        fontSize:100,fontWeight:400,baseFontWeight:400,color:s.color||'#896513',letterSpacing:0,
        lineHeight:62,referenceLineHeight:62,secondOffset:44,stacked:true,align:'left',
        shadow:false,fitWidth:false
      }));
      layers.push(txt('supplement','页脚副标题',g.text.supplement,langZh?864:744,2358,langZh?210:330,49,
        {fontFamily:SERIF,fontSize:langZh?29:30,fontWeight:600,baseline:34,align:'right',color:'#f3d998'}));
    } else {
      layers.push(txt('flower','幸运花名称',g.text.flower,langZh?530:560,1605,langZh?285:440,45,
        {fontFamily:SERIF,fontSize:34,fontWeight:700,baseline:33,color:g.flowerColor,
          shadow:true,shadowX:1.5,shadowY:3,shadowBlur:1.5,shadowOpacity:.42}));
      layers.push(txt('flowerLabel','幸运花说明',langZh?'本月幸运花':'Lucky Flower of the Month',
        langZh?531:560,1645,langZh?240:430,37,
        {fontSize:22,fontWeight:400,baseline:26,color:'#f8f0cf',
          shadow:true,shadowX:1,shadowY:2.4,shadowBlur:1.4,shadowOpacity:.5}));
      const normBase=langZh?1879:1882, normGap=langZh?80:78.6;
      layers.push(base('weekdays','星期文字','weekdays',128,1798,884,47,{
        labels:[...C.WEEK],labelMode:'inherit',fontFamily:SANS,fontSize:g.weekFontSize||32.5,fontWeight:400,color:'#fffdfa',letterSpacing:0,
        autoRows:true,referenceOffsets:g.grid.weekOffsets,referenceYear:2026,align:'center'
      }));
      const marks=m===11?[{id:'original-infinity',day:12,year:0,mode:'replace',text:'∞',color:'#ead29b',
        background:'#e9c989',shape:'original-infinity',size:1}]:[];
      layers.push(base('dates','日期与标注','dates',128,normBase,884,400,{
        fontFamily:SANS,fontSize:g.dateFontSize||36.5,fontWeight:300,color:'#fffdfa',letterSpacing:0,align:'center',
        weekendColor:'#fffdfa',weekendWeight:300,weekendDifferent:false,
        rowGap:normGap,autoRows:'reference',referenceMeta:g.grid,referenceYear:2026,
        markShape:g.infinity||null,marks,highlightSize:42,noteSize:15
      }));
      layers.push(txt('characterName','角色名称（可选）','',744,1278,268,38,{
        fontFamily:SERIF,fontSize:26,fontWeight:700,align:'right',visible:false,baseline:28,color:'#fff4df'
      }));
      layers.push(txt('monthYear','月份年份（可选）','{year}',860,1686,164,35,{
        fontSize:22,align:'right',baseline:25,visible:false
      }));
    }
    layers.push(txt('copyright','版权文字',langZh?'Copyright © miHoYo. All Rights Reserved.':'©COGNOSPHERE',
      255,2358,615,41,{fontSize:22.1,baseline:29,align:'center',color:cover?'#f1dea9':'#e5cba3',
      letterSpacing:langZh?.35:.12,fitWidth:true,baseText:langZh?'Copyright © miHoYo. All Rights Reserved.':'©COGNOSPHERE',
      baseWidth:615,lineWidths:[langZh?459:192]}));
    return {month:m,lang:l,canvas,layers};
  };

  C.ensureMonthBlock=(state,m=state.month,l=state.lang)=>{
    const map=state.edits[l].months;
    if (!map[m]) map[m]=C.newBlock();
    return map[m];
  };
  C.block=(s,scope=s.scope,m=s.month,l=s.lang)=>scope==='all'?s.edits[l].all:C.ensureMonthBlock(s,m,l);
  function applyBlock(scene,block){
    if(!block)return scene;
    Object.assign(scene.canvas,block.canvas||{});
    const removed=new Set(block.removed||[]);
    scene.layers=scene.layers.concat((block.added||[]).map(C.clone))
      .filter(l=>!removed.has(l.id)).map(l=>({...l,...C.clone((block.patches||{})[l.id]||{})}));
    if (block.order) {
      const rank=new Map(block.order.map((id,i)=>[id,i]));
      scene.layers=scene.layers.map((l,i)=>({l,i})).sort((a,b)=>
        (rank.has(a.l.id)?rank.get(a.l.id):block.order.length+a.i)-(rank.has(b.l.id)?rank.get(b.l.id):block.order.length+b.i))
        .map(o=>o.l);
    }
    return scene;
  }
  C.scene=(state,m=state.month,l=state.lang)=>{
    const scene=C.defaultScene(m,l),monthBlock=state.edits[l].months[m];
    if(!monthBlock?.ignoreGlobal)applyBlock(scene,state.edits[l].all);
    applyBlock(scene,monthBlock);return scene;
  };
  C.patchLayer=(state,id,patch,scope=state.scope)=>{
    const b=C.block(state,scope);
    b.patches[id]={...(b.patches[id]||{}),...patch};
  };
  C.patchCanvas=(state,patch,scope=state.scope)=>Object.assign(C.block(state,scope).canvas,patch);
  C.addLayer=(state,layer,scope=state.scope)=>{
    const b=C.block(state,scope);b.added.push(layer);
    if(b.order)b.order.push(layer.id);
  };
  C.deleteLayer=(state,id,scope=state.scope)=>{
    const b=C.block(state,scope);
    if(b.added.some(l=>l.id===id))b.added=b.added.filter(l=>l.id!==id);
    if(!b.removed.includes(id))b.removed.push(id);
    delete b.patches[id];
    if(b.order)b.order=b.order.filter(i=>i!==id);
  };
  C.reorder=(state,ids,scope=state.scope)=>{C.block(state,scope).order=[...ids];};
  C.resetLayer=(state,id,scope=state.scope)=>{
    const b=C.block(state,scope);delete b.patches[id];b.removed=b.removed.filter(x=>x!==id);
    if(scope==='month'){
      const original=C.defaultScene(state.month,state.lang).layers.find(l=>l.id===id);
      if(original) b.patches[id]=C.clone(original);
    }
  };
  C.newLayer=(kind,sub='rect')=>{
    const id=C.uid();
    if(kind==='text')return txt(id,'新文字','自定义文字',220,1000,600,90,{fontSize:48,baseline:55,lineHeight:58});
    if(kind==='shape')return base(id,sub==='line'?'新线条':sub==='ellipse'?'新椭圆':'新矩形','shape',240,1000,645,sub==='line'?5:185,
      {shape:sub,fill:sub==='line'?'none':'#f0dba1',stroke:'#f0dba1',strokeWidth:3,radius:12});
    return base(id,'新图像','image',160,800,600,600,{role:'custom',source:null,fit:'contain',tint:'',edgeThickness:0,clip:false});
  };
  C.normalizeState=input=>{
    const d=C.defaultState();if(!input||typeof input!=='object')throw Error('配置文件无效。');
    if(!input.edits||!input.edits.zh||!input.edits.en)throw Error('这不是本生成器的模板配置。');
    const s={...d,...C.clone(input),exports:{...d.exports,...(input.exports||{})}};
    s.year=Math.max(1,Math.trunc(C.num(s.year,2026)));s.month=C.clamp(Math.trunc(C.num(s.month,1)),0,12);
    s.lang=s.lang==='en'?'en':'zh';s.weekStart=s.weekStart===1?1:0;
    s.weekdayMode=['en','zh','custom'].includes(s.weekdayMode)?s.weekdayMode:'en';
    s.weekdayLabels=Array.isArray(s.weekdayLabels)&&s.weekdayLabels.length===7?s.weekdayLabels:[...C.WEEK];
    s.scope=s.scope==='all'?'all':'month';s.images=s.images||{};s.fonts=s.fonts||{};
    for(const l of ['zh','en']){
      s.edits[l].all={...C.newBlock(),...(s.edits[l].all||{})};
      s.edits[l].months=s.edits[l].months||{};
      for(const k of Object.keys(s.edits[l].months))s.edits[l].months[k]={...C.newBlock(),...s.edits[l].months[k]};
    }
    s.version=d.version;return s;
  };
})();
