"""Apply a refined, text-free plate to already separated artwork without
re-extracting the unaltered parts. Preserve alpha and edit cases where the
visible opaque layer owns the repaired pixel. Repack the offline bundles.
"""
from pathlib import Path
import argparse, json, base64
import numpy as np
from PIL import Image
from build_layers import ROOT,W,H,MONTHS,read_rgb,polish
from prepare_assets import bbox

def composite(layers):
    dst=Image.new('RGBA',(W,H),(0,0,0,0))
    for r,im in layers:dst.alpha_composite(Image.fromarray(im,'RGBA'),(r['x'],r['y']))
    return np.array(dst.convert('RGB'))

def apply_retouch(folder,new,records):
    layers=[(r,np.array(Image.open(ROOT/r['path']).convert('RGBA'))) for r in records]
    old=composite(layers); changed=np.any(old!=new,axis=2)
    yy,xx=np.where(changed);n=len(xx)
    if not n:return 0,{'mae':0.,'max':0,'pct_gt2':0.}
    px=[]
    for r,arr in layers:
        inside=(xx>=r['x'])&(xx<r['x']+r['width'])&(yy>=r['y'])&(yy<r['y']+r['height'])
        p=np.zeros((n,4),np.uint8)
        p[inside]=arr[yy[inside]-r['y'],xx[inside]-r['x']]
        px.append(p)
    P=np.stack(px);alpha=P[:,:,3].astype(float)/255.
    opaque=(P[:,:,3]==255)
    owner=np.max(np.where(opaque,np.arange(len(layers))[:,None],-1),axis=0)
    # Composite overlays above the topmost opaque pixel, solving backwards
    # for that layer's colour. Preserve all existing alpha where possible.
    trans=np.ones(n);over=np.zeros((n,3))
    for k in range(len(layers)):
        sel=k>owner
        al=alpha[k]*sel
        over=over*(1-al[:,None])+P[k,:,:3]*al[:,None];trans*=1-al
    desired=new[yy,xx].astype(float);base=np.round((desired-over)/np.maximum(trans[:,None],1e-6))
    valid=(trans>0)&np.all((base>=0)&(base<=255),axis=1)&(owner>=0)
    for k,(r,arr) in enumerate(layers):
        sel=valid&(owner==k)
        arr[yy[sel]-r['y'],xx[sel]-r['x'],:3]=base[sel].astype(np.uint8)
    # If a reconstructed dot or border pixel lies over a high-alpha graphic,
    # let that existing foremost graphic own the corrected pixel.
    top=np.max(np.where(P[:,:,3]>0,np.arange(len(layers))[:,None],-1),axis=0)
    for k,(r,arr) in enumerate(layers):
        sel=(~valid)&(top==k)
        arr[yy[sel]-r['y'],xx[sel]-r['x'],:3]=desired[sel].astype(np.uint8)
        arr[yy[sel]-r['y'],xx[sel]-r['x'],3]=255
    # Check actual 8-bit compositing. Roundoff is normally zero; keep original
    # transparent graphic detail and only correct visibly nonmatching pixels.
    comp=composite(layers)
    d=np.max(np.abs(comp.astype(np.int16)-new.astype(np.int16)),axis=2)
    bad=d[yy,xx]>1
    for k,(r,arr) in enumerate(layers):
        sel=bad&(top==k)
        arr[yy[sel]-r['y'],xx[sel]-r['x'],:3]=desired[sel].astype(np.uint8)
        arr[yy[sel]-r['y'],xx[sel]-r['x'],3]=255
    comp=composite(layers);diff=np.abs(comp.astype(np.int16)-new.astype(np.int16))
    for r,arr in layers:
        p=ROOT/r['path']
        # Preserve already lossless image files if untouched.
        old_arr=np.array(Image.open(p).convert('RGBA'))
        if not np.array_equal(old_arr,arr):
            mode='RGB' if r['role']=='background' else 'RGBA'
            Image.fromarray(arr,'RGBA').convert(mode).save(p,format='WEBP',lossless=True,quality=100,method=4)
    Image.fromarray(new).save(folder/'cleaned.webp',format='WEBP',lossless=True,quality=100,method=4)
    return n,{'mae':float(diff.mean()),'max':int(diff.max()),'pct_gt2':float((diff.max(2)>2).mean()*100)}

def main():
    ap=argparse.ArgumentParser();ap.add_argument('--refs',type=Path,required=True);ap.add_argument('--work',type=Path,required=True);ap.add_argument('--only',type=int,nargs='*');args=ap.parse_args()
    path=ROOT/'assets/manifest.js';manifest=json.loads(path.read_text().split('window.CAL_MANIFEST=',1)[1].rstrip(';\n'))
    audit=json.loads((ROOT/'docs/asset-audit.json').read_text())
    for m in (args.only if args.only is not None else range(13)):
        print('retouch',m,flush=True)
        entry=manifest[m];folder=ROOT/'assets'/entry['folder']
        a=read_rgb(args.refs/'zh'/f'{m}.jpg');b=read_rgb(args.refs/'en'/f'{m}.jpg')
        im=read_rgb(args.work/f'clean-{m}.png')
        ma=np.array(Image.open(args.work/f'mask-zh-{m}.png'))>0;mb=np.array(Image.open(args.work/f'mask-en-{m}.png'))>0
        new=polish(im,a,b,ma,mb,m)
        n,err=apply_retouch(folder,new,entry['layers'])
        entry['layerError']=err;audit[m]['layers']=err;audit[m]['retouch_pixels']=n
        data={r['id']:'data:image/webp;base64,'+base64.b64encode((ROOT/r['path']).read_bytes()).decode() for r in entry['layers']}
        (folder/'bundle.js').write_text(f'window.CAL_ASSET_DATA[{m}]='+json.dumps(data,separators=(',',':'))+';\n')
        p=folder/'layers.json';meta=json.loads(p.read_text());meta['layerError']=err;p.write_text(json.dumps(meta,ensure_ascii=False,indent=2))
        print('updated',m,n,err,flush=True)
    path.write_text('window.CAL_ASSET_DATA=Object.create(null);\nwindow.CAL_MANIFEST='+json.dumps(manifest,ensure_ascii=False,separators=(',',':'))+';\n')
    (ROOT/'docs/asset-audit.json').write_text(json.dumps(audit,ensure_ascii=False,indent=2))
if __name__=='__main__':main()
