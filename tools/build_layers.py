"""Decompose repaired originals, measure typography, and pack offline resources.
Run after prepare_assets.py. Dependencies are identical plus fonttools.
"""
from pathlib import Path
import json, base64, argparse, calendar, math
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage as ndi
from scipy.signal import fftconvolve
from prepare_assets import (W,H,MONTHS,ROOT,bbox,rect_mask,expand,outline,harmonic,read_rgb,
    luminance,remove_small_components,grid_boxes,FLOWER_COLORS,EN_TITLE_END,EN_QUOTE_ROWS)
rng=np.random.default_rng(11252436)
TEXT=json.loads((ROOT/'tools/reference_texts.json').read_text())
Y,X=np.mgrid[0:H,0:W]

def get_core(work,lang,m,key):
    p=work/f'core-{lang}-{m}-{key}.npz'
    return np.load(p)['mask'].astype(bool) if p.exists() else np.zeros((H,W),bool)

def main_portrait_mask(m):
    # The reference artwork is bounded by a semicircle, two verticals and a
    # bottom-left quarter-circle; measured from all twelve image pairs.
    cx=563.; left=93.7; right=1033.
    r=469.3; ytop=199.8; yc=ytop+r
    yb=1770.0 if m==0 else 1615.0
    cbot=yb-r
    xx=(X-cx)/r
    top=yc-r*np.sqrt(np.clip(1-xx*xx,0,1))
    bottom=cbot+r*np.sqrt(np.clip(1-xx*xx,0,1))
    bottom=np.where(X>=cx,yb,bottom)
    return (X>=left)&(X<=right)&(Y>=top)&(Y<=bottom)

def emblem_mask(m):
    # A circular emblem plus small adjacent authored stars/runes. The part of
    # the disk superimposed on the portrait is a composite image patch.
    cx,cy,rad=(195.8,1656.4,115.0) if m==0 else (177.8,1511.5,112.0)
    a=(X-cx)**2+(Y-cy)**2 <= rad**2
    if m==0:extra=(X>=295)&(X<=316)&(Y>=1582)&(Y<=1735)
    else:extra=(X>=269)&(X<=302)&(Y>=1441)&(Y<=1560)
    return a|extra

def portrait_bottom(m):
    r=469.3
    return np.where(X>=563.,1770 if m==0 else 1615,
                    (1770 if m==0 else 1615)-r+r*np.sqrt(np.clip(1-((X-563.)/r)**2,0,1)))

def fill_local(out,src,target,valid,crop,sigma=18,grain=1.0,forced=None):
    """Low-frequency reconstruction from known source pixels with matched
    sampled grain. Entire smooth title zones are treated together, preventing
    a stroke-shaped boundary from leaving the imprint of a removed glyph."""
    F=src[crop].astype(np.float32); V=valid[crop].astype(np.float32)
    if not V.any():return out
    weights=ndi.gaussian_filter(V,sigma)
    smooth=np.stack([ndi.gaussian_filter(F[:,:,c]*V,sigma)/np.maximum(weights,.000001) for c in range(3)],2)
    where=target[crop];ys,xs=np.where(where)
    if not len(xs):return out
    ids=ndi.distance_transform_edt(~valid[crop],return_distances=False,return_indices=True)
    y0=ids[0,ys,xs];x0=ids[1,ys,xs]
    v=F[ys,xs];values=smooth[ys,xs]
    zero=weights[ys,xs]<.0005;values[zero]=smooth[y0[zero],x0[zero]]
    residual=F-ndi.gaussian_filter(F,(1.45,1.45,0))
    for _ in range(3):
        yy=np.clip(y0+rng.integers(-16,17,len(ys)),0,F.shape[0]-1)
        xx=np.clip(x0+rng.integers(-16,17,len(ys)),0,F.shape[1]-1)
        ok=V[yy,xx]>0;y0[ok]=yy[ok];x0[ok]=xx[ok]
    values=np.clip(values+np.clip(residual[y0,x0],-18,18)*grain,0,255)
    # Feather only untouched perimeter, never a previously covered stroke.
    dist=ndi.distance_transform_edt(where)
    amount=np.clip(dist[ys,xs]/12.,0,1)
    if forced is not None:amount=np.where(forced[crop][ys,xs],1.,amount)
    base=out[crop].copy();base[ys,xs]=np.clip(base[ys,xs]*(1-amount[:,None])+values*amount[:,None],0,255).astype(np.uint8)
    out[crop]=base;return out

def restore_disc(out,src,ma,mb,m):
    """Fit the medallion's smooth tinted field separately from its exposed
    symbol, and inpaint only overlaps of the two different title masks."""
    rad=(X-177.8)**2+(Y-1511.5)**2
    disc=(rad<103.2**2)&~expand(main_portrait_mask(m),2)
    if not disc.any():return out
    changed=ma|mb;both=ma&mb
    known=disc&~expand(ma,6)&(Y>=1440)
    # Robust regression excludes the narrow bright etched symbol and title edges.
    x0,y0=65,1400;x1,y1=292,1626
    sl=(slice(y0,y1),slice(x0,x1));F=src[sl].astype(np.float32)
    xx=(X[sl]-177.8)/103.2;yy=(Y[sl]-1511.5)/103.2
    basis=np.stack([np.ones_like(xx),xx,yy,xx*xx,xx*yy,yy*yy],2)
    valid=known[sl]
    sm=ndi.gaussian_filter(F,(1.5,1.5,0))
    hi=np.max(abs(F-sm),axis=2)
    sample=valid&(hi<23)&((X[sl]%2)==0)&((Y[sl]%2)==0)
    if sample.sum()<35:return out
    A=basis[sample];B=F[sample];weight=np.ones(len(B))
    coeff=np.linalg.lstsq(A,B,rcond=None)[0]
    for _ in range(5):
        err=np.sqrt(((A@coeff-B)**2).mean(1))
        threshold=max(8.,float(np.median(err))*1.8)
        weight=np.minimum(1.,threshold/np.maximum(err,1))
        coeff=np.linalg.lstsq(A*weight[:,None],B*weight[:,None],rcond=None)[0]
    model=np.clip(basis@coeff,np.maximum(0,np.percentile(B,2,axis=0)-12),np.minimum(255,np.percentile(B,98,axis=0)+12))
    old=out[sl].astype(np.float32)
    error=np.max(abs(old-model),axis=2)
    bad=disc[sl]&(Y[sl]>1524)&(expand(both,3)[sl]|(expand(changed,3)[sl]&(error>31)))
    if not bad.any():return out
    # Feather through intact neighboring paint, not a rectangular band.
    alpha=ndi.gaussian_filter(expand(bad,5).astype(np.float32),3.5)
    alpha=np.clip(alpha*1.35,0,1);alpha[bad]=1
    alpha*=disc[sl]
    residual=(F-sm)[sample]
    iy,ix=np.where(alpha>.001)
    grain=np.clip(residual[rng.integers(0,len(residual),len(iy))],-13,13)*.8
    pred=model[iy,ix]+grain
    old[iy,ix]=old[iy,ix]*(1-alpha[iy,ix,None])+pred*alpha[iy,ix,None]
    out[sl]=np.clip(old,0,255).astype(np.uint8)
    return out

def polish(img,a,b,ma,mb,m):
    """Eliminate residual ringing, retain the authentic ornaments and continue
    the smooth, non-illustrated parts of the underlying plate."""
    out=img.copy()
    changed=ma|mb;both=ma&mb
    med=ndi.median_filter(out,size=(3,3,1))
    select=both&(Y<1710)&(Y>(1540 if m==0 else 1320))
    jump=np.max(np.abs(out.astype(np.int16)-med.astype(np.int16)),axis=2)>18
    out[select&jump]=med[select&jump]
    if not m:
        # The cover's handwritten subtitle sits in a deliberate gap in the
        # horizontal gold rule. Its fully shared shadow must be removed without
        # borrowing noisy pixels from the line endpoints.
        gap=rect_mask((533,1815,838,1915))
        core=rect_mask((562,1832,807,1907))
        valid=~expand(ma,10)&~expand(gap,3)&rect_mask((465,1778,911,1942))
        out=fill_local(out,a,gap,valid,(slice(1778,1942),slice(465,911)),sigma=19,grain=.20,forced=core)
        # Restore the existing line/dot pixels with a feathered stroke mask,
        # instead of leaving a sharp rectangular patch at either line tip.
        rule=rect_mask((500,1864,563,1896))|rect_mask((807,1864,871,1896))
        q=a.astype(np.float32);L=luminance(q);R,G,B=q.transpose(2,0,1)
        coreline=rule&(R>115)&(G>92)&(B>54)&((L-ndi.gaussian_filter(L,3))>9)
        if coreline.any():
            distance=ndi.distance_transform_edt(~coreline)
            blend=np.clip(1-(distance-1.4)/5.,0,1)*rule
            out=np.clip(out.astype(float)*(1-blend[:,:,None])+a*blend[:,:,None],0,255).astype(np.uint8)
        return out
    # Original fine ring/dot ornament is not text; restore its intact source.
    r=rect_mask((658,1547,717,1583));out[r]=a[r]
    portrait=expand(main_portrait_mask(m),2)
    em=((X-177.8)**2+(Y-1511.5)**2<=114**2)|((X>=269)&(X<=302)&(Y<1536)&(Y>=1441))
    outside=(~portrait)&(~em)
    # The whole label zone below the portrait is smooth colour wash. Use known
    # pixels of the original background outside this zone to clean it as one
    # continuous region. Only small margins overlap unmodified ground.
    region=outside&(((X>=49)&(X<=548)&(Y>=1518)&(Y<=1697))|
                     ((X>=514)&(X<=1017)&(Y>=1619)&(Y<=1693)))
    valid=outside&~expand(region,4)&~expand(ma,9)&(Y>1385)&(Y<1748)
    forced=expand(changed,13)
    out=fill_local(out,a,region,valid,(slice(1383,1755),slice(0,W)),sigma=25,grain=.95,forced=forced)
    out=restore_disc(out,a,ma,mb,m)
    return out

def frame_region(m):
    if m:
        boxes=[(0,1736,110,1834),(1015,1736,W,1834),
          (47,1811,69,2035),(1056,1811,1079,2035),
          (0,2031,119,2102),(1006,2031,W,2102),
          (47,2091,70,2302),(1055,2091,1080,2302),
          (46,2274,1082,2302),(470,2236,656,2310)]
    else:
        boxes=[(0,1868,565,1887),(800,1868,W,1887),(0,2045,W,2082),
               (526,2038,600,2100),(1004,2033,1118,2108)]
    out=np.zeros((H,W),bool)
    for b in boxes:out|=rect_mask(b)
    return out

def decorative_ink(im,region,mode='gold'):
    a=im.astype(np.float32);L=luminance(a)
    smooth=ndi.gaussian_filter(L,5.0);hi=L-smooth;R,G,B=a.transpose(2,0,1)
    if mode=='gold':
        ink=region&(R>115)&(G>85)&(B>50)&(R-G<100)&(G-B<105)&(hi>6)
    else:
        # Low-contrast zodiac icon and fine gold astronomy lines.
        ink=region&(R>26)&(G>18)&(R-B>3)&(G-B>1)&(R-G<65)&(hi>2.8)
    ink=remove_small_components(ink,2)
    ink=expand(ink,3)&expand(region,2)
    # Include the original soft lower-right edging around fine gold lines.
    ink|=ndi.shift(ink,[3,2],order=0,mode='constant',cval=0)
    return expand(ink,1)&expand(region,4)

def alpha_extract(im,mask,noise=0):
    # Reconstruct a plate under each isolated graphic then solve C=A*F+(1-A)*B.
    # The original composite can be recovered to within a rounding unit.
    plate=harmonic(im,mask,noise=noise)
    ys,xs=np.where(mask)
    if not len(xs):return plate,Image.new('RGBA',(1,1)),[0,0,1,1]
    C=im[ys,xs].astype(np.float32); B=plate[ys,xs].astype(np.float32); diff=C-B
    low=np.max(np.where(diff>=0,diff/np.maximum(255-B,1),-diff/np.maximum(B,1)),axis=1)
    alpha=np.minimum(1,np.maximum(low*1.08,np.max(abs(diff),axis=1)/100))
    ai=np.clip(np.ceil(alpha*255),0,255).astype(np.uint8)
    aa=ai[:,None].astype(np.float32)/255.
    fg=np.clip(np.round(B+diff/np.maximum(aa,1/255)),0,255).astype(np.uint8)
    out=np.zeros((H,W,4),np.uint8);out[ys,xs,:3]=fg;out[ys,xs,3]=ai
    box=bbox(out[:,:,3]>0); x,y,X1,Y1=box
    return plate,Image.fromarray(out[y:Y1,x:X1],'RGBA'),box

def opaque_extract(im,mask,fill):
    ys,xs=np.where(mask);x,y,X1,Y1=bbox(mask)
    out=np.zeros((Y1-y,X1-x,4),np.uint8)
    local=mask[y:Y1,x:X1];out[:,:,:3]=np.where(local[:,:,None],im[y:Y1,x:X1],0)
    out[:,:,3]=local.astype(np.uint8)*255
    base=im.copy();base[mask]=fill[mask]
    return base,Image.fromarray(out,'RGBA'),[x,y,X1,Y1]

def smooth_under(im,mask,kind):
    # For large occluded regions there is no hidden original artwork in the
    # source JPEGs. Derive a simple continuous backdrop from their clean rim.
    # All original pixels inside the region are stored in the extracted layer.
    if kind=='emblem':
        return harmonic(im,mask,noise=.2)
    if kind=='panel':
        x,y,X1,Y1=bbox(mask)
        f=im.astype(np.float32);a=f[y:Y1,max(0,x-25):max(1,x-3)].mean(1)
        b=f[y:Y1,min(W-1,X1+3):min(W,X1+25)].mean(1)
        a=ndi.gaussian_filter1d(a,15,axis=0);b=ndi.gaussian_filter1d(b,15,axis=0)
        t=np.linspace(0,1,X1-x)[None,:,None]
        field=a[:,None,:]*(1-t)+b[:,None,:]*t
        plate=im.copy();plate[y:Y1,x:X1]=np.clip(field+ rng.normal(0,3,field.shape),0,255).astype(np.uint8)
        return plate
    # Interpolate the outer color wash on each scanline of the portrait.
    xsL=np.argmax(mask,axis=1);xsR=W-np.argmax(mask[:,::-1],axis=1)
    rows=np.flatnonzero(mask.any(1))
    result=im.copy();L=[];R=[]
    for y in rows:
        l,r=xsL[y],xsR[y]
        L.append(im[y,max(0,l-29):max(1,l-5)].mean(0))
        R.append(im[y,min(W-1,r+5):min(W,r+29)].mean(0))
    L=ndi.gaussian_filter1d(np.array(L),22,axis=0);R=ndi.gaussian_filter1d(np.array(R),22,axis=0)
    for i,y in enumerate(rows):
        l,r=xsL[y],xsR[y];t=np.linspace(0,1,r-l)[:,None]
        field=L[i]*(1-t)+R[i]*t
        result[y,l:r]=np.clip(field,0,255).astype(np.uint8)
    return result

def save_layer(folder,id,img,box,role,label,layers):
    path=folder/f'{id}.webp'
    img.save(path,format='WEBP',lossless=True,quality=100,method=4)
    x,y,x2,y2=map(int,box)
    layers.append({'id':id,'role':role,'name':label,'path':str(path.relative_to(ROOT)).replace('\\','/'),'x':x,'y':y,'width':x2-x,'height':y2-y})
    return path

def decompose(im,m,folder):
    layers=[];plate=im.copy();p_mask=expand(main_portrait_mask(m),4)
    # Peel from foremost graphic to back; compose in reverse order.
    footer=rect_mask((45,2359,169,2406))
    if m:footer|=rect_mask((954,2360,1082,2407))
    else:footer|=rect_mask((997,1909,1076,2041))
    mask=decorative_ink(plate,footer,'gold')
    plate,img,box=alpha_extract(plate,mask,noise=.25)
    save_layer(folder,'graphic-marks',img,box,'decoration','细节纹饰与页脚图形',layers)
    mask=decorative_ink(plate,frame_region(m),'gold')
    plate,img,box=alpha_extract(plate,mask,noise=.35)
    save_layer(folder,'calendar-frame' if m else 'cover-frame',img,box,'frame','日历金色边框' if m else '首页分隔线与边框',layers)
    # Layer isolating the round badge: original composite pixels are kept.
    em=emblem_mask(m)
    fill=smooth_under(plate,em,'emblem')
    plate,img,box=opaque_extract(plate,em,fill)
    save_layer(folder,'emblem',img,box,'decoration','月份徽记' if m else '年份金色徽章',layers)
    # Isolate the thin illustration edge, including the star details on the
    # right. The rest of its blended light and shadow stays in the portrait.
    edge=(expand(p_mask,5)&~ndi.binary_erosion(p_mask,structure=np.ones((9,9),bool)))&~em
    edge|=rect_mask((1009,1134 if m else 1330,1057,1332 if m else 1512))
    # Pendant overlaps the arch; separately retain it in the celestial frame.
    outer=((~expand(main_portrait_mask(m),3))&(Y<1370 if m else Y<1570))
    outer|=rect_mask((500,125,626,268))
    # Avoid consuming parts of the central picture outside pendant itself.
    pend=rect_mask((500,125,626,268))
    pendant_region=(((X-563.)**2+(Y-197.)**2<66**2)|(abs(X-563.)<16))
    outer=(outer&~pend)|(pend&pendant_region)
    outer&=~em
    # Top constellations, side rule/star and tiny ring; preserve originals.
    mask=decorative_ink(plate,outer,'astral')
    plate,img,box=alpha_extract(plate,mask,noise=.2)
    save_layer(folder,'celestial-ornaments',img,box,'decoration','天球纹饰、星环与侧线',layers)
    mask=decorative_ink(plate,edge,'gold')
    plate,img,box=alpha_extract(plate,mask,noise=.12)
    save_layer(folder,'portrait-frame',img,box,'frame','插画描边与星形饰件',layers)
    if m:
        panel=rect_mask((95,1708,1031,2249))
        fill=smooth_under(plate,panel,'panel')
        plate,img,box=opaque_extract(plate,panel,fill)
        save_layer(folder,'calendar-panel',img,box,'panel','日历区域渐变底纹',layers)
    # Character art is independent of the backing and ready for replacement.
    fill=smooth_under(plate,p_mask,'portrait')
    plate,img,box=opaque_extract(plate,p_mask,fill)
    save_layer(folder,'portrait',img,box,'portrait','角色插画（含融合光影）',layers)
    save_layer(folder,'background',Image.fromarray(plate,'RGB'),[0,0,W,H],'background','原背景与色彩光影',layers)
    # The reconstructed full plate is supplied separately (not used by app).
    Image.fromarray(im).save(folder/'cleaned.webp',format='WEBP',lossless=True,quality=100,method=4)
    # Audit pixel error of the explicit decomposed layers.
    comp=Image.new('RGBA',(W,H),(0,0,0,0))
    for rec in reversed(layers):
        im_layer=Image.open(ROOT/rec['path']).convert('RGBA')
        comp.alpha_composite(im_layer,(rec['x'],rec['y']))
    pred=np.array(comp.convert('RGB'),np.int16)
    diff=np.abs(pred-im.astype(np.int16))
    # Create an original arch clip for custom portrait uploads; the replacement
    # itself is a separate image layer, not a baked-in design.
    portrait_clip=outline(p_mask,1.2)
    return list(reversed(layers)),portrait_clip,{'mae':float(diff.mean()),'max':int(diff.max()),'pct_gt2':float((diff.max(2)>2).mean()*100)}

def clean_script(a,m):
    a=a.copy()
    if m==4:a[(Y>1623)&(X<488)]=False
    if m==6:a[(Y>1625)&(X<406)]=False
    if m==7:a[(Y<1469)&(X<570)]=False
    if m==8:a[(Y>1622)&(X<482)]=False
    if m==10:a[(Y>1536)&(X>650)]=False
    # Remove small foreign specks; month lettering has long connected strokes.
    return remove_small_components(a,19 if m!=0 else 10)

def clean_title_mask(a,lang,m,common_month=None):
    x=a.copy()
    if m==0:
        # No stray calligraphy fragments above the cover heading.
        x[(Y<1910) if lang=='zh' else (Y<1921)]=False
    elif lang=='zh':
        # Replace only the third character by a median of the twelve exact
        # "月" forms, so no handwriting is baked into the large headline.
        x[X>=326]=common_month[X>=326]
    x=ndi.binary_opening(x,structure=np.array([[0,1,0],[1,1,1],[0,1,0]],bool))
    return remove_small_components(x,26)

def sample_color(a,mask,default='#f5e3b4'):
    sel=ndi.binary_erosion(mask,iterations=1)
    if not sel.any():sel=mask
    if not sel.any():return default
    vals=a[sel]
    v=np.median(vals,axis=0).astype(int)
    return '#'+''.join(f'{x:02x}' for x in v)

def shape(mask,a,text,eps=.5):
    out=outline(mask,eps)
    if not out:return None
    out['text']=text;out['color']=sample_color(a,mask)
    return out

def robust_quote_layout(a,b,lang,m,t):
    n=len(t.split('\n'));right=1017
    # Known baselines from the common typography; exact lines have small
    # local positional differences captured by row projection.
    if m==0: rows=[1699 if lang=='zh' else 1706]; sz=32 if lang=='zh' else 31
    elif lang=='zh':rows=[1436,1487];sz=31
    elif n==2:rows=[1401,1446];sz=30
    else:rows=[1374,1419,1464];sz=30
    font=ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc',sz,index=2)
    # Measure line widths by matching each text's expected width and the actual
    # pale glyph edges. Avoid dragging wide underlying highlights into bounds.
    metrics=[]
    im=a.astype(np.float32)
    for idx,(line,base) in enumerate(zip(t.split('\n'),rows)):
        est=font.getlength(line)
        y0=int(base-37);y1=int(base+8)
        x0=max(80,int(right-est*1.25-14));x1=1024
        z=im[y0:y1,x0:x1];zz=b[y0:y1,x0:x1].astype(np.float32)
        L=luminance(z);d=np.max(abs(z-zz),2)
        R,G,Bl=z.transpose(2,0,1)
        p=(R>196)&(G>183)&(Bl>147)&(R-Bl<105)&(d>12)&((L-ndi.gaussian_filter(L,2.0))>8)
        # Find the baseline from high density of letter pixels within ±4 px.
        yy,xx=np.where(p)
        left=max(x0,int(right-est))
        if len(xx):
            # The right edge is stable; choose reasonable x bounds close to estimate.
            hist=p.sum(0)
            q=np.flatnonzero(hist>=2)
            if len(q):
                q0=x0+int(q[0]);q1=x0+int(q[-1])+1
                if abs(q0-(right-est))<max(22,.18*est):left=q0
                if 1004<q1<=1024:right=q1
        width=right-left
        # Original Latin lines use the same typeface and a slightly condensed
        # width. Clamp any spurious estimate to a narrow band.
        width=max(est*.84,min(est*1.10,width))
        metrics.append({'width':round(float(width),1),'baseline':float(base),'right':right})
    return {'size':sz,'lines':metrics}

def grid_metrics(a,m,lang):
    # Source text is Source Han / Noto Sans CJK-like. Use actual ink centroids
    # to preserve the slight per-cell alignment differences of the 2026 design.
    fontPath='/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'
    weekday_font=ImageFont.truetype(fontPath,32,index=2)
    date_font=ImageFont.truetype(fontPath,37,index=2)
    c0=191;step=126.25;first=(calendar.weekday(2026,m,1)+1)%7
    nd=calendar.monthrange(2026,m)[1];rows=(first+nd+6)//7
    wb=1776 if rows==6 else 1798
    db=1848 if rows==6 else (1879 if lang=='zh' else 1882)
    gap=73.5 if rows==6 else (80.0 if lang=='zh' else 78.6)
    out={'rows':rows,'weekBaseline':wb,'dateBaseline':db,'rowGap':gap,'weekOffsets':[],'cells':{}}
    def bounds(x,y,hw,hh,gold=False):
        l=int(x-hw);r=int(x+hw);t=int(y-hh);b=int(y+hh)
        z=a[t:b,l:r].astype(np.float32);L=luminance(z)
        # The digits stand above smooth blurred art. Their anti-aliased
        # core is stable across the paired references.
        if gold:
            mask=(z[:,:,0]>158)&(z[:,:,1]>138)&(z[:,:,2]>82)&(L-ndi.gaussian_filter(L,3)>8)
        else:
            mask=(z.min(2)>164)&(L-ndi.gaussian_filter(L,3)>11)
        mask=remove_small_components(mask,3);p=bbox(mask)
        if not p:return None
        return [p[0]+l,p[1]+t,p[2]+l,p[3]+t]
    for c,t in enumerate(['SUN','MON','TUE','WED','THU','FRI','SAT']):
        xc=c0+step*c;box=bounds(xc,wb-12,52,21)
        if box:out['weekOffsets'].append([round((box[0]+box[2])/2-xc,2),round(box[3]-wb,2)])
        else:out['weekOffsets'].append([0,0])
    for d in range(1,nd+1):
        idx=first+d-1;r,c=divmod(idx,7);xc=c0+step*c;yb=db+gap*r
        gold=m==11 and d==12
        box=bounds(xc,yb-13,59 if gold else 42,27,gold)
        if box:
            bx=(box[0]+box[2])/2;by=box[3]
            if gold:by=yb
            out['cells'][str(d)]=[round(float(bx-xc),2),round(float(by-yb),2),r,c]
    return out

def best_mark(a,templ,end,m,lang):
    box=bbox(templ);x,y,X1,Y1=box;T=templ[y:Y1,x:X1]
    if lang=='zh':return [x,y]
    sx=max(70,end+1);ex=min(560,end+73);sy=1629;ey=1694
    z=a[sy:ey,sx:ex].astype(float);R,G,B=z.transpose(2,0,1)
    M=(R>176)&(G>151)&(B>98)
    if M.shape[0]<T.shape[0] or M.shape[1]<T.shape[1]:return [end+12,1634]
    score=fftconvolve(M.astype(float),T[::-1,::-1].astype(float),mode='valid')
    iy,ix=np.unravel_index(score.argmax(),score.shape)
    return [int(sx+ix),int(sy+iy)]


def main():
    arg=argparse.ArgumentParser();arg.add_argument('--refs',type=Path,required=True);arg.add_argument('--work',type=Path,required=True);arg.add_argument('--only',type=int,nargs='*');arg.add_argument('--skip-images',action='store_true');args=arg.parse_args()
    refs=args.refs;work=args.work
    # Median of the fixed 月 outline removes the varying script strokes.
    moons=[get_core(work,'zh',m,'title') for m in range(1,13)]
    common=(np.sum(moons,axis=0)>=7)&(X>=326)&(Y>=1542)&(Y<=1674)
    common=remove_small_components(common,15)
    mark_mask=get_core(work,'zh',1,'mark')&rect_mask((453,1630,494,1674))
    mark_mask=remove_small_components(mark_mask,5)
    a1=read_rgb(refs/'zh'/'1.jpg')
    mark=shape(mark_mask,a1,'✦',.35)
    manifests=[];audit=[]
    for m in range(13):
        folder=ROOT/'assets'/f'{m:02d}-{MONTHS[m]}';folder.mkdir(parents=True,exist_ok=True)
        a=read_rgb(refs/'zh'/f'{m}.jpg');b=read_rgb(refs/'en'/f'{m}.jpg')
        info=json.loads((work/f'geometry-{m}.json').read_text())
        if not args.skip_images and (args.only is None or m in args.only):
            print('decompose',m,flush=True)
            im=read_rgb(work/f'clean-{m}.png')
            ma=np.array(Image.open(work/f'mask-zh-{m}.png'))>0;mb=np.array(Image.open(work/f'mask-en-{m}.png'))>0
            im=polish(im,a,b,ma,mb,m)
            layers,clip,err=decompose(im,m,folder)
            (folder/'layers.json').write_text(json.dumps({'layers':layers,'clip':clip,'layerError':err},ensure_ascii=False,indent=2))
            # One script per month enables direct opening under file:// without
            # fetch/CORS restrictions, while raw WebP assets remain available.
            data={r['id']:'data:image/webp;base64,'+base64.b64encode((ROOT/r['path']).read_bytes()).decode() for r in layers}
            (folder/'bundle.js').write_text(f'window.CAL_ASSET_DATA[{m}]='+json.dumps(data,separators=(',',':'))+';\n')
        rec=json.loads((folder/'layers.json').read_text())
        print('typography',m,flush=True)
        scr=clean_script(get_core(work,'en',m,'script'),m)
        ss=shape(scr,b,'Calendar' if m==0 else MONTHS[m].capitalize(),.36)
        dx,dy,scale=info['shift']
        scrzh={**ss,'x':round(ss['x']+dx,2),'y':round(ss['y']+dy,2),'w':round(ss['w']*scale,2),'h':round(ss['h']*scale,2),'scale':scale}
        if m==0:scrzh=dict(ss)
        lng={}
        for l,src,other,script in [('zh',a,b,scrzh),('en',b,a,ss)]:
            t=TEXT[l][m]
            masks=get_core(work,l,m,'title')
            title=clean_title_mask(masks,l,m,common)
            if m and l=='en':
                # First line source shape is almost invariant, use January's
                # clean letter face and keep the actual reference position.
                can=clean_title_mask(get_core(work,'en',1,'title'),'en',1)
                bb=bbox(title); cb=bbox(can)
                if bb and cb:
                    # Median/reference top line positions are effectively fixed.
                    first=shape(can,src,'Month of',.47)
                else:first=shape(title,src,'Month of',.47)
                sec=clean_title_mask(get_core(work,l,m,'title2'),l,m)
                # For November the tail of the N is above y=1625 and right of
                # the ascender; remove this unrelated component.
                if m==11:sec[(X>430)&(Y<1628)&(Y>=1600)]=False
                if m==3:sec=remove_small_components(ndi.binary_opening(sec,structure=np.ones((2,2),bool)),30)
                s2=shape(sec,src,t['title'].split('\n')[-1],.47)
                titleShapes=[first,s2]
                end=s2['x']+s2['w']
            else:
                titleShapes=[shape(title,src,t['title'],.48)]
                end=titleShapes[0]['x']+titleShapes[0]['w']
            g={'text':t,'titleShapes':titleShapes,'scriptShape':script,
               'quote':robust_quote_layout(src,other,l,m,t['quote']),
               'titleColor':titleShapes[0]['color'],
               'scriptColor':script['color']}
            if m:
                mar=best_mark(src,mark_mask,end,m,l)
                g['mark']={**mark,'x':mar[0],'y':mar[1]}
                g['grid']=grid_metrics(src,m,l)
                # Measured hue is the original flower title, not the body text.
                g['flowerColor']=FLOWER_COLORS[m]
                if m==11:
                    mi=get_core(work,l,m,'infinity')
                    # Remove stray specks and keep exact original loop silhouette.
                    mi=remove_small_components(mi,12)
                    g['infinity']=shape(mi,src,'∞',.38)
            else:
                yr=get_core(work,'zh',0,'year')
                # The glyph face contains the two overlapped numerals.
                yr=remove_small_components(yr,26)
                g['yearShape']=shape(yr,a,'2026',.38)
            lng[l]=g
        stats={'month':m,**info['stats'],'layers':rec['layerError']}
        audit.append(stats)
        manifests.append({'month':m,'folder':folder.name,'assetScript':str((folder/'bundle.js').relative_to(ROOT)),**rec,'locales':lng})
    (ROOT/'assets/manifest.js').write_text('window.CAL_ASSET_DATA=Object.create(null);\nwindow.CAL_MANIFEST='+json.dumps(manifests,ensure_ascii=False,separators=(',',':'))+';\n')
    (ROOT/'docs/asset-audit.json').write_text(json.dumps(audit,ensure_ascii=False,indent=2))
    # Run tools/build_fonts.py with the supplied font files after rebuilding this manifest.
if __name__=='__main__':main()
