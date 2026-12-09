/* Offline image/font loading; preview object URLs and portable export data. */
(() => {
  const C=window.Cal, loading=new Map(), urls=new Map(), portableImages=new Map();
  const assetKey=source=>source?.type==='original'?'original:'+source.month+':'+source.id:'custom:'+source?.id;
  const mimeOf=f=>f.type||(/\.svg$/i.test(f.name)?'image/svg+xml':/\.webp$/i.test(f.name)?'image/webp':/\.png$/i.test(f.name)?'image/png':'image/jpeg');
  C.ensureAssets=m=>{
    if(window.CAL_ASSET_DATA[m])return Promise.resolve();
    if(loading.has(m))return loading.get(m);
    const promise=new Promise((resolve,reject)=>{
      const s=document.createElement('script');s.src=window.CAL_MANIFEST[m].assetScript;
      s.onload=()=>window.CAL_ASSET_DATA[m]?resolve():reject(Error('素材包未加载'));
      s.onerror=()=>reject(Error('无法读取 '+s.src+'。请完整解压 ZIP 后打开 index.html。'));
      document.head.append(s);
    }).catch(err=>{loading.delete(m);throw err;});
    loading.set(m,promise);return promise;
  };
  C.dataToBlob=data=>{
    const [head,payload]=data.split(',',2),mime=head.match(/^data:([^;]+)/)?.[1]||'application/octet-stream';
    if(!head.includes(';base64'))return new Blob([decodeURIComponent(payload)],{type:mime});
    const raw=atob(payload),u8=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)u8[i]=raw.charCodeAt(i);
    return new Blob([u8],{type:mime});
  };
  C.assetData=(source,state)=>{
    if(!source)return '';
    if(source.type==='original')return window.CAL_ASSET_DATA[source.month]?.[source.id]||'';
    if(source.type==='custom')return state.images[source.id]?.data||'';
    return '';
  };
  C.assetHref=(source,state,portable=false)=>{
    const data=C.assetData(source,state);
    if(!data)return data;
    const key=assetKey(source);
    if(portable){const cached=portableImages.get(key);return cached?.original===data?cached.png:data;}
    const cached=urls.get(key);
    if(cached?.data!==data){
      if(cached)URL.revokeObjectURL(cached.url);
      urls.set(key,{data,url:URL.createObjectURL(C.dataToBlob(data))});
    }
    return urls.get(key).url;
  };
  C.loadSceneAssets=async scene=>{
    const months=new Set(scene.layers.filter(l=>l.kind==='image'&&l.source?.type==='original').map(l=>l.source.month));
    await Promise.all([...months].map(C.ensureAssets));
  };
  // PNG is the broadly supported raster format inside a stand-alone SVG.
  // WebP remains the lossless, compact source in the local editor.
  C.preparePortableAssets=async(scene,state)=>{
    await C.loadSceneAssets(scene);
    for(const l of scene.layers){
      if(l.kind!=='image'||!l.source||!l.visible)continue;
      const data=C.assetData(l.source,state),key=assetKey(l.source);
      if(!data||!/^data:image\/(webp|gif);/i.test(data))continue;
      if(portableImages.get(key)?.original===data)continue;
      const img=new Image();img.src=data;await img.decode();
      const canvas=document.createElement('canvas');
      canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
      canvas.getContext('2d').drawImage(img,0,0);
      portableImages.set(key,{original:data,png:canvas.toDataURL('image/png')});
      canvas.width=canvas.height=1;
    }
  };
  C.clearPortableAssets=()=>portableImages.clear();
  C.fileData=file=>new Promise((resolve,reject)=>{
    const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.readAsDataURL(file);
  });
  C.importImage=async file=>{
    const id=C.uid('img');let data=await C.fileData(file);
    if(!file.type)data=data.replace(/^data:[^;]+/,'data:'+mimeOf(file));
    const img=new Image();img.src=data;
    await img.decode();
    return {id,name:file.name,data,width:img.naturalWidth||1125,height:img.naturalHeight||2436,mime:mimeOf(file)};
  };
  async function variableWeight(file,ext){
    if(ext!=='ttf'&&ext!=='otf')return 400;
    const b=new DataView(await file.arrayBuffer());
    if(b.byteLength<12)return 400;
    const tag=o=>String.fromCharCode(...[0,1,2,3].map(i=>b.getUint8(o+i)));
    const count=b.getUint16(4);
    for(let i=0;i<count&&12+i*16+16<=b.byteLength;i++){
      const p=12+i*16;
      if(tag(p)!=='fvar')continue;
      const off=b.getUint32(p+8);
      if(off+16>b.byteLength)break;
      const start=off+b.getUint16(off+4),n=b.getUint16(off+8),step=b.getUint16(off+10);
      for(let j=0;j<n&&start+j*step+16<=b.byteLength;j++){
        const q=start+j*step;
        if(tag(q)==='wght'){
          const min=Math.round(b.getInt32(q+4)/65536),max=Math.round(b.getInt32(q+12)/65536);
          return min+' '+max;
        }
      }
    }
    return 400;
  }
  C.importFont=async file=>{
    const id=C.uid('font'),name=file.name.replace(/\.[^.]+$/,'');
    const family='Imported '+name+' '+id.slice(-5);
    let data=await C.fileData(file);
    const ext=file.name.split('.').at(-1).toLowerCase();
    const mime={ttf:'font/ttf',otf:'font/otf',woff:'font/woff',woff2:'font/woff2'}[ext]||file.type||'font/ttf';
    data=data.replace(/^data:[^;]+/,'data:'+mime);
    const weight=await variableWeight(file,ext);
    const face=new FontFace(family,'url("'+data+'")',{weight:String(weight)});
    await face.load();document.fonts.add(face);
    return {id,name,fileName:file.name,family,data,weight,style:'normal'};
  };
  const safeCSS=s=>String(s).replaceAll('\\','\\\\').replaceAll('"','\\"').replace(/[\r\n]/g,' ');
  const LOCAL_NAMES={'noto-serif':['Noto Serif SC','NotoSerifSC-ExtraLight'],
    'harmony-light':['HarmonyOS Sans SC Light','HarmonyOS_Sans_SC_Light'],
    'harmony-regular':['HarmonyOS Sans SC','HarmonyOS_Sans_SC']};
  C.fontCSS=(state,scene)=>[...(window.CAL_FONTS||[]),...Object.values(state.fonts||{})].map(f=>{
    const local=(LOCAL_NAMES[f.faceId]||[]).map(n=>'local("'+safeCSS(n)+'")').join(',');
    const weight=String(f.weight||400).match(/^\d+( \d+)?$/)?f.weight:400;
    return '@font-face{font-family:"'+safeCSS(f.family)+'";src:'+(local?local+',':'')+
      'url("'+f.data+'");font-weight:'+weight+';font-style:'+(f.style==='italic'?'italic':'normal')+';font-display:swap;}';
  }).join('\n');
  C.systemFonts=[...new Set(window.CAL_SYSTEM_FONTS||[])].sort((a,b)=>a.localeCompare(b));
  let fontQuery=null;
  C.readSystemFonts=async()=>{
    if(typeof window.queryLocalFonts!=='function')return C.systemFonts;
    if(fontQuery)return fontQuery;
    fontQuery=window.queryLocalFonts().then(list=>{
      C.systemFonts=[...new Set([...C.systemFonts,...list.map(f=>f.family)])].filter(Boolean).sort((a,b)=>a.localeCompare(b));
      return C.systemFonts;
    }).catch(error=>{fontQuery=null;throw error;});
    return fontQuery;
  };
  let fontSig='', fontPromise=null;
  C.installFonts=state=>{
    const sig=Object.values(state.fonts||{}).map(f=>f.id+':'+f.data.length).join('|')+'|'+(window.CAL_FONTS||[]).length;
    if(sig===fontSig&&fontPromise)return fontPromise;
    fontSig=sig;
    let node=document.getElementById('calendar-fonts');
    if(!node){node=document.createElement('style');node.id='calendar-fonts';document.head.append(node);}
    node.textContent=C.fontCSS(state);
    fontPromise=Promise.all([document.fonts.load('300 36px "HarmonyOS Sans SC"'),document.fonts.load('400 32px "HarmonyOS Sans SC"'),
      document.fonts.load('700 32px "Noto Serif SC"'),document.fonts.load('600 30px "Noto Serif SC"'),
      document.fonts.load('900 40px "Noto Serif SC"'),document.fonts.load('400 40px "Calendar Italic"'),
      ...Object.values(state.fonts||{}).map(f=>document.fonts.load('400 36px "'+safeCSS(f.family)+'"').catch(()=>[]))]);
    return fontPromise;
  };
})();
