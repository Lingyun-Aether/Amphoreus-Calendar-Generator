/* SVG, raster export and UTF-8 ZIP packing. No network or external runtime. */
(() => {
  const C=window.Cal;
  C.download=(blob,name)=>{
    const a=document.createElement('a'),url=URL.createObjectURL(blob);
    a.href=url;a.download=name;a.style.display='none';document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  };
  C.exportSize=(scene,opts)=>{
    const w=Math.round(opts.customSize?Number(opts.width):Number(scene.canvas.width));
    const h=Math.round(opts.customSize?Number(opts.height):Number(scene.canvas.height));
    if(!(w>0&&h>0&&w<=16384&&h<=16384&&w*h<=68000000))throw Error('输出尺寸超出范围（每边最大 16384 px，总像素不超过 6800 万）。');
    return {width:w,height:h};
  };
  // SVG-as-image can isolate CSS fonts from the parent document. For PNG/JPG,
  // rasterize text from the same measured SVG coordinates with the actual
  // loaded system/imported fonts first, then composite the SVG scene.
  C.rasterizeTextNodes=(svg,outputScale=1,shouldRasterize=()=>true)=>{
    const factor=Math.max(1.5,outputScale*1.5),scratch=document.createElement('canvas');
    const probe=scratch.getContext('2d');
    for(const t of Array.from(svg.querySelectorAll('text'))){
      const value=t.textContent;if(!value||!shouldRasterize(t))continue;
      const attr=k=>t.getAttribute(k);
      const size=Number(attr('font-size'))||30,weight=attr('font-weight')||'400',
        fam=attr('font-family')||'sans-serif',italic=attr('font-style')==='italic';
      const family=fam.includes(',')||fam.startsWith('"')?fam:'"'+fam.replaceAll('"','\\"')+'"';
      const font=(italic?'italic ':'')+weight+' '+size+'px '+family;
      const track=Number(attr('letter-spacing'))||0;
      const align=attr('text-anchor')==='middle'?'center':attr('text-anchor')==='end'?'right':'left';
      const nativeTracking='letterSpacing' in probe;
      const setup=ctx=>{
        ctx.font=font;ctx.textAlign=align;ctx.textBaseline='alphabetic';
        if(nativeTracking)ctx.letterSpacing=track+'px';
      };
      setup(probe);
      let met=probe.measureText(value),manual=!nativeTracking&&track!==0;
      const count=[...value].length,advance=Math.max(.01,met.width+(manual?Math.max(0,count-1)*track:0));
      const requested=Number(attr('textLength'))||0,sx=requested>0?requested/advance:1;
      const pad=5,left=-met.actualBoundingBoxLeft*sx-pad-(manual?Math.abs(track*count):0),
        right=met.actualBoundingBoxRight*sx+pad+(manual?Math.abs(track*count):0),
        top=-Math.max(size*.6,met.actualBoundingBoxAscent||0)-pad,
        bottom=Math.max(size*.16,met.actualBoundingBoxDescent||0)+pad;
      const w=Math.max(1,right-left),h=Math.max(1,bottom-top);
      const canvas=document.createElement('canvas');canvas.width=Math.ceil(w*factor);canvas.height=Math.ceil(h*factor);
      const ctx=canvas.getContext('2d');setup(ctx);
      ctx.setTransform(factor*sx,0,0,factor,-left*factor,-top*factor);
      let fill=attr('fill')||'#fff';
      if(fill.startsWith('url(#')){
        const name=fill.slice(5,-1),pattern=svg.querySelector('#'+name);
        fill=pattern?.querySelector('rect')?.getAttribute('fill')||'#f5e3b4';
        if(pattern){
          const tile=document.createElement('canvas');tile.width=25*3;tile.height=25*3;
          const tc=tile.getContext('2d');tc.scale(3,3);tc.fillStyle=fill;tc.fillRect(0,0,25,25);
          for(const circle of pattern.querySelectorAll('circle')){
            tc.globalAlpha=Number(circle.getAttribute('opacity'))||1;tc.fillStyle=circle.getAttribute('fill');
            tc.beginPath();tc.arc(Number(circle.getAttribute('cx')),Number(circle.getAttribute('cy')),Number(circle.getAttribute('r')),0,Math.PI*2);tc.fill();
          }
          const pat=ctx.createPattern(tile,'repeat');
          if(pat&&typeof DOMMatrix!=='undefined'&&pat.setTransform){pat.setTransform(new DOMMatrix().scale(1/3));fill=pat;}
        }
      }
      ctx.fillStyle=fill;
      if(manual){
        ctx.textAlign='left';let x=align==='center'?-advance/2:align==='right'?-advance:0;
        for(const ch of value){ctx.fillText(ch,x,0);x+=probe.measureText(ch).width+track;}
      }else ctx.fillText(value,0,0);
      const img=C.svgElement('image',{href:canvas.toDataURL('image/png'),x:Number(attr('x')||0)+left,
        y:Number(attr('y')||0)+top,width:w,height:h,preserveAspectRatio:'none'});
      t.replaceWith(img);canvas.width=canvas.height=1;
    }
  };
  C.exportPage=async(state,month,opts={})=>{
    const scene=C.scene(state,month,state.lang);
    await Promise.all([C.preparePortableAssets(scene,state),C.installFonts(state)]);
    const dim=C.exportSize(scene,opts),format=opts.format||'png',transparent=format!=='jpg'&&!!opts.transparent;
    const svg=C.renderSVG(state,scene,{...dim,portable:true,transparent});
    if(format!=='svg'){
      const imported=Object.values(state.fonts||{}).map(f=>f.family);
      // Standard system fonts are resolved by the same SVG renderer as the
      // preview. Imported faces / bundled artistic fallback faces are drawn
      // through the document's Canvas so they survive SVG image isolation.
      C.rasterizeTextNodes(svg,Math.max(dim.width/C.W,dim.height/C.H),t=>{
        const fam=t.getAttribute('font-family')||'';
        return imported.some(f=>fam.includes(f))||fam.includes('Calendar Italic')||fam.includes('Calendar Numerals');
      });
    }
    const xml=C.serializeSVG(svg),svgBlob=new Blob([xml],{type:'image/svg+xml;charset=utf-8'});
    if(format==='svg')return svgBlob;
    const objectUrl=URL.createObjectURL(svgBlob);
    try{
      const img=new Image();img.src=objectUrl;await img.decode();
      const canvas=document.createElement('canvas');canvas.width=dim.width;canvas.height=dim.height;
      const ctx=canvas.getContext('2d',{alpha:format!=='jpg'});
      if(format==='jpg'){ctx.fillStyle=scene.canvas.alpha>0?scene.canvas.color:'#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);}
      ctx.drawImage(img,0,0,dim.width,dim.height);
      const mime=format==='jpg'?'image/jpeg':'image/png';
      const blob=await new Promise((res,rej)=>canvas.toBlob(b=>b?res(b):rej(Error('浏览器无法编码图像。')),mime,C.num(opts.quality,.96)));
      canvas.width=canvas.height=1;return blob;
    }finally{URL.revokeObjectURL(objectUrl);}
  };
  const crcTable=(()=>{const T=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;T[n]=c>>>0;}return T;})();
  const crc32=data=>{let crc=~0;for(let i=0;i<data.length;i++)crc=crcTable[(crc^data[i])&255]^(crc>>>8);return (~crc)>>>0;};
  function dosTime(d=new Date()){
    return {time:(d.getHours()<<11)|(d.getMinutes()<<5)|(d.getSeconds()>>1),
      date:((Math.max(1980,d.getFullYear())-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate()};
  }
  class ZIP {
    constructor(){this.parts=[];this.entries=[];this.offset=0;}
    async add(filename,blob){
      const name=new TextEncoder().encode(filename),bytes=new Uint8Array(await blob.arrayBuffer());
      const crc=crc32(bytes),n=bytes.length,dt=dosTime(),h=new Uint8Array(30+name.length),v=new DataView(h.buffer);
      v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x0800,true);v.setUint16(8,0,true);
      v.setUint16(10,dt.time,true);v.setUint16(12,dt.date,true);v.setUint32(14,crc,true);
      v.setUint32(18,n,true);v.setUint32(22,n,true);v.setUint16(26,name.length,true);h.set(name,30);
      this.entries.push({name,n,crc,offset:this.offset,dt});
      this.parts.push(h,blob);this.offset+=h.length+n;
    }
    finish(){
      const centralStart=this.offset;let centralSize=0;
      for(const e of this.entries){
        const h=new Uint8Array(46+e.name.length),v=new DataView(h.buffer);
        v.setUint32(0,0x02014b50,true);v.setUint16(4,20,true);v.setUint16(6,20,true);v.setUint16(8,0x0800,true);
        v.setUint16(12,e.dt.time,true);v.setUint16(14,e.dt.date,true);
        v.setUint32(16,e.crc,true);v.setUint32(20,e.n,true);v.setUint32(24,e.n,true);
        v.setUint16(28,e.name.length,true);v.setUint32(42,e.offset,true);h.set(e.name,46);
        this.parts.push(h);centralSize+=h.length;
      }
      const h=new Uint8Array(22),v=new DataView(h.buffer);
      v.setUint32(0,0x06054b50,true);v.setUint16(8,this.entries.length,true);v.setUint16(10,this.entries.length,true);
      v.setUint32(12,centralSize,true);v.setUint32(16,centralStart,true);this.parts.push(h);
      return new Blob(this.parts,{type:'application/zip'});
    }
  }
  C.ZipWriter=ZIP;
  C.outputName=(state,m,pattern,format)=>{
    const title=C.pageName(m,state.lang),page=m?'month':'cover';
    const f=C.interpolate(pattern||'{year}-{mm}-{lang}',state.year,m,state.lang)
      .replaceAll('{title}',title).replaceAll('{page}',page);
    return C.cleanFilename(f.replace(/\.(png|jpe?g|svg)$/i,''))+'.'+format;
  };
  C.exportBatch=async(state,months,opts,progress=()=>{},abort=null)=>{
    const zip=new ZIP(),used=new Set();
    for(let i=0;i<months.length;i++){
      if(abort?.aborted)throw new DOMException('已取消导出。','AbortError');
      const month=months[i];progress(i,months.length,month);
      const blob=await C.exportPage(state,month,opts);
      if(abort?.aborted)throw new DOMException('已取消导出。','AbortError');
      let name=C.outputName(state,month,opts.filename,opts.format),base=name;
      let count=2;while(used.has(name)){name=base.replace(/(\.[^.]+)$/,'-'+count+++'$1');}
      used.add(name);await zip.add(name,blob);
    }
    progress(months.length,months.length,null);return zip.finish();
  };
})();
