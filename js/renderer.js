/* Pure SVG renderer. The editor never enters the generated SVG document. */
(() => {
  const C=window.Cal,NS='http://www.w3.org/2000/svg';
  let nextSVG=0;
  C.svgElement=(tag,attrs={},parent=null,text=null)=>{
    const e=document.createElementNS(NS,tag);
    for(const [key,value] of Object.entries(attrs))
      if(value!==null && value!==undefined)e.setAttribute(key,String(value));
    if(text!==null)e.textContent=String(text);
    if(parent)parent.append(e);
    return e;
  };
  const E=C.svgElement;
  C.layerTransform=l=>'translate('+l.x+' '+l.y+') rotate('+(l.rotation||0)+' '+(l.width/2)+' '+(l.height/2)+')';
  const family=l=>l.fontFamily===C.REF_FONT?(l.fontFallback||C.SERIF_FONT):(l.fontFamily||C.SANS_FONT);
  const anchor=l=>l.align==='right'?'end':l.align==='center'?'middle':'start';
  const anchorX=l=>l.align==='right'?l.width:l.align==='center'?l.width/2:0;
  function textNode(parent,value,x,y,l,extra={}){
    const a={x,y,fill:l.color||'#fff','font-family':family(l),'font-size':l.fontSize||30,
      'font-weight':l.fontWeight||400,'font-style':l.italic?'italic':'normal','text-anchor':anchor(l),
      'letter-spacing':l.letterSpacing||0,'text-rendering':'geometricPrecision',...extra};
    return E('text',a,parent,value);
  }
  function makeFilter(ctx,l,tag){
    const id=ctx.id+'-'+tag+'-'+ctx.filterCount++;
    if(l.tint||l.edgeThickness){
      const f=E('filter',{id,x:'-15%',y:'-15%',width:'130%',height:'130%','color-interpolation-filters':'sRGB'},ctx.defs);
      let src='SourceGraphic';
      if(l.edgeThickness){
        E('feMorphology',{in:src,operator:l.edgeThickness>0?'dilate':'erode',radius:Math.abs(l.edgeThickness),result:'edge'},f);src='edge';
      }
      if(l.tint){
        E('feFlood',{'flood-color':l.tint,result:'tint'},f);
        E('feComposite',{in:'tint',in2:src,operator:'in'},f);
      }
      return 'url(#'+id+')';
    }
    if(l.shadow){
      const f=E('filter',{id,x:'-30%',y:'-35%',width:'160%',height:'185%','color-interpolation-filters':'sRGB'},ctx.defs);
      E('feDropShadow',{dx:l.shadowX??2,dy:l.shadowY??3,stdDeviation:l.shadowBlur??2,
        'flood-color':'#130e14','flood-opacity':l.shadowOpacity??.55},f);
      return 'url(#'+id+')';
    }
    return null;
  }
  function grain(ctx,l){
    if(!l.texture)return l.color;
    const id=ctx.id+'-grain-'+ctx.filterCount++;
    const p=E('pattern',{id,width:25,height:25,patternUnits:'userSpaceOnUse'},ctx.defs);
    E('rect',{width:25,height:25,fill:l.color||'#f5e6bb'},p);
    // Deterministic fine gold grain, not a raster of fixed lettering.
    let r=23917; const rnd=()=>{r=(r*16807)%2147483647;return r/2147483647;};
    for(let i=0;i<105;i++){
      const x=rnd()*25,y=rnd()*25,w=.18+rnd()*.55;
      E('circle',{cx:x.toFixed(2),cy:y.toFixed(2),r:w.toFixed(2),fill:i%3?'#8e714b':'#fff9e5',opacity:(.045+rnd()*.12).toFixed(2)},p);
    }
    return 'url(#'+id+')';
  }
  function referenceMatches(l,value){
    return l.reference&&l.fontFamily===C.REF_FONT&&value===l.reference.text&&
      !l.italic&&Math.abs(C.num(l.letterSpacing,0))<.001&&C.num(l.fontWeight,400)>=C.num(l.baseFontWeight,400);
  }
  function drawReference(g,l,value,ctx){
    const R=l.reference;
    const fontScale=C.num(l.fontSize,R.baseSize)/R.baseSize;
    const sx=l.width/R.w*fontScale,sy=l.height/R.h*fontScale;
    const contentW=R.w*sx;
    const dx=l.align==='right'?l.width-contentW:l.align==='center'?(l.width-contentW)/2:0;
    const shapeGroup=E('g',{transform:'translate('+dx+' 0) scale('+sx+' '+sy+')','data-text':value,'aria-label':value},g);
    E('title',{},shapeGroup,value);
    const fill=grain(ctx,l)||'#f5e3b4';
    let stroke=Math.max(0,(C.num(l.fontWeight,400)-C.num(l.baseFontWeight,400))*.004);
    R.parts.forEach((s,i)=>{
      const lineShift=i*(C.num(l.lineHeight,l.referenceLineHeight)-C.num(l.referenceLineHeight,l.lineHeight))/Math.max(.01,sy);
      E('path',{d:s.d,transform:'translate('+s.dx+' '+(s.dy+lineShift)+')',
        fill,'fill-rule':'evenodd',stroke:stroke>0?l.color:null,'stroke-width':stroke||null,'stroke-linejoin':'round'},shapeGroup);
    });
  }
  function drawText(g,l,ctx){
    const value=C.interpolate(l.text,ctx.year,ctx.scene.month,ctx.scene.lang);
    if(referenceMatches(l,value)){drawReference(g,l,value,ctx);return;}
    const lines=value.split('\n'),base=l.baseline??l.fontSize*.9;
    for(let i=0;i<lines.length;i++){
      const text=lines[i],attr={};
      if(l.fitWidth&&text.length&&l.baseText===l.text&&Array.isArray(l.lineWidths)&&l.lineWidths[i]){
        attr.textLength=Math.max(1,l.lineWidths[i]*(l.width/(l.baseWidth||l.width)));
        attr.lengthAdjust='spacingAndGlyphs';
      }else if(l.fitWidth&&text.length){
        attr.textLength=Math.max(1,l.width);
        attr.lengthAdjust='spacingAndGlyphs';
      }
      let xpos=anchorX(l);
      if(l.fitWidth&&l.baseText===l.text&&l.align==='left'&&l.lineXOffsets?.[i]!=null)xpos+=l.lineXOffsets[i]*(l.width/(l.baseWidth||l.width));
      if(l.texture)attr.fill=grain(ctx,l);
      textNode(g,text,xpos,base+i*(l.lineHeight||l.fontSize*1.25),l,attr);
    }
  }
  function drawYear(g,l,ctx){
    const value=C.interpolate(l.text,ctx.year,ctx.scene.month,ctx.scene.lang);
    if(l.stacked&&referenceMatches(l,value)&&l.secondOffset===44&&l.lineHeight===l.referenceLineHeight){
      drawReference(g,l,value,ctx);return;
    }
    const sz=l.fontSize,first=l.stacked?value.slice(0,Math.ceil(value.length/2)):value,
      second=l.stacked?value.slice(Math.ceil(value.length/2)):'';
    const attrs={'text-anchor':l.align==='center'?'middle':l.align==='right'?'end':'start'};
    const align=l.align==='center'?l.width/2:l.align==='right'?l.width:0;
    if(!l.stacked){textNode(g,value,align,sz*.83,l,attrs);return;}
    // Dynamic year remains two overlapping rows on the gold disc.
    const scale=Math.min(1,4/Math.max(4,value.length));
    const ps={...l,fontSize:sz*scale};
    textNode(g,first,align,sz*.73*scale,ps,attrs);
    textNode(g,second,align+(l.secondOffset||0),sz*.73*scale+(l.lineHeight||62),ps,attrs);
  }
  let measureCtx=null;
  function measureWidth(name,l){
    measureCtx=measureCtx||document.createElement('canvas').getContext('2d');
    measureCtx.font=(l.italic?'italic ':'')+(l.fontWeight||400)+' '+l.fontSize+'px '+family(l);
    return measureCtx.measureText(name).width+Math.max(0,[...name].length-1)*(l.letterSpacing||0);
  }
  function drawWeekdays(g,l,ctx){
    if(!ctx.scene.month)return;
    const cal=ctx.calendar,shift=l.autoRows&&cal.rows===6?-22:0, labels=C.weekdayLabels(ctx.state,l);
    const original=labels.every((v,i)=>v===C.WEEK[i]);
    const ref=original&&ctx.year===l.referenceYear&&ctx.weekStart===0?l.referenceOffsets:null;
    for(let i=0;i<7;i++){
      const index=(i+ctx.weekStart)%7,name=String(labels[index]??C.WEEK[index]);
      const dx=ref?.[i]?.[0]||0,dy=ref?.[i]?.[1]||0;
      const step=l.width/7;let x=step*(i+.5)+dx*(l.width/884);
      if(l.align==='left')x=step*i+8;else if(l.align==='right')x=step*(i+1)-8;
      const attrs={'text-anchor':l.align==='left'?'start':l.align==='right'?'end':'middle','data-weekday':index};
      const w=measureWidth(name,l);
      if(w>step-12){attrs.textLength=Math.max(1,step-12);attrs.lengthAdjust='spacingAndGlyphs';}
      textNode(g,name,x,shift+dy,l,attrs);
    }
  }
  function drawDates(g,l,ctx){
    if(!ctx.scene.month)return;
    const cal=ctx.calendar,meta=l.referenceMeta,style=l.autoRows||'reference';
    let offset=0,gap=l.rowGap||80;
    if(style==='reference'&&cal.rows===6){
      offset=ctx.scene.lang==='zh'?-31:-34;
      gap=gap*73.5/(ctx.scene.lang==='zh'?80:78.6);
    }else if(style==='spread'&&cal.rows>1){gap=(l.height-l.fontSize)/(cal.rows-1);}
    const ref=style==='reference'&&ctx.year===l.referenceYear&&ctx.weekStart===0&&meta?.rows===cal.rows;
    for(const d of cal.days){
      let x=(d.col+.5)*l.width/7,y=offset+d.row*gap;
      if(ref){
        const adjust=meta.cells?.[String(d.day)];
        if(adjust&&adjust[2]===d.row&&adjust[3]===d.col){
          x+=adjust[0]*l.width/884;
          y+=adjust[1]*gap/meta.rowGap;
        }
      }
      let color=d.weekend&&l.weekendDifferent?l.weekendColor:l.color;
      let fontWeight=d.weekend&&l.weekendDifferent?l.weekendWeight:l.fontWeight;
      const marks=(l.marks||[]).filter(a=>Number(a.day)===d.day&&(!Number(a.year)||Number(a.year)===ctx.year)&&
        (!Number(a.month)||Number(a.month)===ctx.scene.month));
      const wrapper=E('g',{'data-day':d.day,'data-col':d.col,'data-row':d.row},g);
      let value=String(d.day),replacement=null;
      for(const a of marks){
        if(a.mode==='highlight'||a.mode==='circle'){
          const size=(l.highlightSize||42)*(a.size||1);
          E('circle',{cx:x,cy:y-l.fontSize*.36,r:size/2,fill:a.background||'#e0c27e',
            opacity:a.mode==='circle'?0:0.78,stroke:a.mode==='circle'?(a.background||'#e0c27e'):null,
            'stroke-width':a.mode==='circle'?2.2:null},wrapper);
          if(a.color)color=a.color;
        }else if(a.mode==='replace'){
          value=a.text||String(d.day);replacement=a;if(a.color)color=a.color;
        }else if(a.mode==='underline'){
          E('line',{x1:x-21,y1:y+5,x2:x+21,y2:y+5,stroke:a.background||'#edd59a','stroke-width':2.4},wrapper);
          if(a.color)color=a.color;
        }
      }
      if(replacement?.shape==='original-infinity'&&replacement.text==='∞'&&l.markShape){
        const s=l.markShape,w=s.w*(replacement.size||1)*l.fontSize/36.5,h=s.h*(replacement.size||1)*l.fontSize/36.5;
        E('path',{d:s.d,transform:'translate('+(x-w/2)+' '+(y-h+1)+') scale('+(w/s.w)+' '+(h/s.h)+')',
          fill:color,'fill-rule':'evenodd','aria-label':'12 / ∞'},wrapper);
      }else{
        const cellStep=l.width/7,anchorX=l.align==='left'?d.col*cellStep+8:l.align==='right'?(d.col+1)*cellStep-8:x;
        textNode(wrapper,value,anchorX,y,{...l,color,fontWeight},
          {'text-anchor':l.align==='left'?'start':l.align==='right'?'end':'middle','data-date-value':d.day});
      }
      let noteY=y+(l.noteSize||15)+5;
      for(const a of marks.filter(a=>a.mode==='note'||((a.mode==='highlight'||a.mode==='circle')&&a.text))){
        if(!a.text)continue;
        textNode(wrapper,a.text,x,noteY,{...l,fontSize:l.noteSize||15,color:a.color||color,fontWeight:400},
          {'text-anchor':'middle'});noteY+=(l.noteSize||15)+3;
      }
    }
  }
  function drawImage(g,l,ctx){
    const src=C.assetHref(l.source,ctx.state,ctx.portable);
    if(!src)return;
    let parent=g;
    if(l.clip&&l.clipShape){
      const s=l.clipShape,id=ctx.id+'-clip-'+ctx.filterCount++;
      const clip=E('clipPath',{id,clipPathUnits:'userSpaceOnUse'},ctx.defs);
      E('path',{d:s.d,transform:'scale('+(l.width/s.w)+' '+(l.height/s.h)+')','fill-rule':'evenodd'},clip);
      parent=E('g',{'clip-path':'url(#'+id+')'},g);
    }
    E('image',{href:src,x:0,y:0,width:l.width,height:l.height,
      preserveAspectRatio:l.fit==='cover'?'xMidYMid slice':l.fit==='contain'?'xMidYMid meet':'none',
      'image-rendering':'auto'},parent);
  }
  function drawShape(g,l){
    const opts={fill:l.fill||'none',stroke:l.stroke||'none','stroke-width':l.strokeWidth||0,
      'stroke-linecap':'round','stroke-linejoin':'round'};
    if(l.shape==='path'){
      E('path',{d:l.path,'fill-rule':'evenodd',transform:'scale('+(l.width/l.pathWidth)+' '+(l.height/l.pathHeight)+')',...opts},g);
    }else if(l.shape==='ellipse'){
      E('ellipse',{cx:l.width/2,cy:l.height/2,rx:l.width/2,ry:l.height/2,...opts},g);
    }else if(l.shape==='line'){
      E('line',{x1:0,y1:0,x2:l.width,y2:l.height,...opts,stroke:l.stroke||l.fill||'#f0dba1'},g);
    }else{
      E('rect',{x:0,y:0,width:l.width,height:l.height,rx:l.radius||0,...opts},g);
    }
  }
  C.renderSVG=(state,scene,opts={})=>{
    const width=opts.width||scene.canvas.width,height=opts.height||scene.canvas.height,id='cal'+(++nextSVG);
    const svg=E('svg',{viewBox:'0 0 '+C.W+' '+C.H,width,height,
      preserveAspectRatio:scene.canvas.fit==='contain'?'xMidYMid meet':'none',
      role:'img','aria-label':state.year+' '+C.pageName(scene.month,scene.lang),'data-month':scene.month,'data-lang':scene.lang});
    const defs=E('defs',{},svg);
    const ctx={id,defs,state,scene,year:opts.year??state.year,weekStart:opts.weekStart??state.weekStart,
      calendar:scene.month?C.calendar(opts.year??state.year,scene.month,opts.weekStart??state.weekStart):null,
      portable:!!opts.portable,filterCount:0};
    if(opts.portable){
      const css=E('style',{type:'text/css'},defs);css.textContent=C.fontCSS(state,scene);
    }
    if(!opts.transparent&&scene.canvas.alpha>0)
      E('rect',{x:0,y:0,width:C.W,height:C.H,fill:scene.canvas.color,'fill-opacity':scene.canvas.alpha},svg);
    for(const l of scene.layers){
      if(!l.visible||Number(l.opacity)<=0||(opts.transparent&&l.role==='background'))continue;
      const g=E('g',{'data-layer-id':l.id,'data-kind':l.kind,transform:C.layerTransform(l),opacity:l.opacity??1},svg);
      const fil=makeFilter(ctx,l,l.id);
      if(fil)g.setAttribute('filter',fil);
      if(l.kind==='image')drawImage(g,l,ctx);
      else if(l.kind==='text')drawText(g,l,ctx);
      else if(l.kind==='year')drawYear(g,l,ctx);
      else if(l.kind==='weekdays')drawWeekdays(g,l,ctx);
      else if(l.kind==='dates')drawDates(g,l,ctx);
      else if(l.kind==='shape')drawShape(g,l);
    }
    return svg;
  };
  C.serializeSVG=svg=>'<?xml version="1.0" encoding="UTF-8"?>\n'+new XMLSerializer().serializeToString(svg);
})();
