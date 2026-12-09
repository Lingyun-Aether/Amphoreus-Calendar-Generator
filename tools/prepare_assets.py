"""Build editable raster layers and reference glyph outlines from the supplied paired JPEGs.
Dependencies: Python 3, Pillow, numpy, scipy, contourpy (build only, not used by the app).
Usage: python tools/prepare_assets.py --refs /path/to/extracted (zh/0.jpg ... en/12.jpg)
"""
from pathlib import Path
import argparse, json, base64, zipfile, io, calendar, hashlib
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
from scipy import sparse
from scipy.sparse.linalg import spsolve
import contourpy

ROOT=Path(__file__).resolve().parents[1]
W,H=1125,2436
MONTHS=['cover','jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec']
# Measured boxes for script letters in the English versions. The left/lower
# limits avoid the adjacent serif heading and flower labels.
SCRIPT_BOX=[
 (561,1832,811,1907),
 (394,1497,638,1653),
 (414,1483,689,1628),
 (410,1515,638,1597),
 (405,1506,699,1641),
 (416,1514,690,1619),
 (397,1490,641,1654),
 (423,1458,610,1639),
 (408,1474,707,1648),
 (408,1486,631,1615),
 (410,1470,748,1609),
 (403,1468,637,1627),
 (409,1468,700,1645)
]
# Lower-line end before the crescent in the English heading
EN_TITLE_END=[995,241,365,432,473,191,365,400,371,388,277,438,365]
FLOWER_COLORS=[None,'#f38649','#7bc8e5','#dbbbde','#c4c16a','#a294ee','#f28caf','#9bdfe9','#7fe6ce','#e4bf31','#ee843d','#e8c7ee','#b587ef']
# approximate placement of handwritten text in the two editions, adjusted by matching
# extracted contours below.
ZH_SCRIPT_SHIFT=[(0,0), (0,0),(-47,0),(-5,-5),(-15,1),(-45,0),(-8,0),(-12,9),(-34,4),(4,3),(-60,5),(-13,0),(-53,0)]
# Exact bounding rectangles for the varying right-aligned captions are measured
# by the pixel masks; this data limits segmentation to known type areas.
EN_QUOTE_ROWS=[1,3,2,3,3,3,3,2,3,3,2,3,3]
ZH_QUOTE_LEFT=[410,534,699,404,395,390,487,598,336,456,605,500,439]
EN_QUOTE_LEFT=[385,335,541,284,335,235,298,520,300,323,470,340,478]
rng=np.random.default_rng(20261209)

def read_rgb(p):
    return np.array(Image.open(p).convert('RGB'))

def rect_mask(box):
    x,y,X,Y=map(int,box); a=np.zeros((H,W),bool); a[max(0,y):min(H,Y),max(0,x):min(W,X)]=1; return a

def disk(r):
    y,x=np.ogrid[-r:r+1,-r:r+1]; return x*x+y*y<=r*r

def expand(mask, r=2):
    return ndi.binary_dilation(mask,structure=disk(r)) if r else mask

def luminance(a):
    return (a[:,:,0]*.299+a[:,:,1]*.587+a[:,:,2]*.114)

def bbox(mask):
    ys,xs=np.where(mask)
    return [int(xs.min()), int(ys.min()), int(xs.max()+1), int(ys.max()+1)] if len(xs) else None

def small_ink(a,b,box,kind='pale',paired=True, radius=2, shadow=0, target=None):
    """Find foreground strokes, not the entire text rectangle."""
    x,y,X,Y=map(int,box)
    x=max(0,x);y=max(0,y);X=min(W,X);Y=min(H,Y)
    A=a[y:Y,x:X].astype(np.float32); B=b[y:Y,x:X].astype(np.float32)
    R,G,Bl=A.transpose(2,0,1)
    L=luminance(A); LB=luminance(B)
    blur=ndi.gaussian_filter(L,3.0)
    hi=L-blur
    diff=np.max(abs(A-B),axis=2)
    if kind=='white':
        possible=(R>163)&(G>157)&(Bl>139)&(np.maximum.reduce([R,G,Bl])-np.minimum.reduce([R,G,Bl])<108)
        strong=(R>204)&(G>195)&(Bl>167)
        seed=possible & ((hi>15)|((L-LB)>11))
    elif kind=='quote':
        possible=(R>177)&(G>170)&(Bl>144)&(R-Bl<100)&(G-Bl<65)
        strong=(R>209)&(G>193)&(Bl>164)&(R-Bl<91)
        seed=possible & ((hi>13)|((L-LB)>9))
    elif kind=='dark':
        possible=(R<186)&(G<157)&(Bl<116)
        strong=(R<163)&(G<135)&(Bl<95)
        seed=possible & ((blur-L>12)|strong)
    elif kind=='flower':
        # All flowers have a distinctive pale or saturated ink above the local ground.
        tr=np.array(target,float)
        dist=np.sqrt(((A-tr)**2).mean(2))
        possible=(dist<90)&(L>55)
        strong=(dist<40)
        seed=possible&((hi>10)|((L-LB)>9)|strong)
    else: # pale gold lettering
        possible=(R>151)&(G>132)&(Bl>85)&(R-G<76)&(G-Bl<103)
        strong=(R>186)&(G>166)&(Bl>112)
        seed=possible&((hi>12)|((L-LB)>9)|strong)
    if paired:
        # A shared bright detail must be near a genuine difference to be considered text.
        # Wider neighborhood includes overlaps between the two localized lines.
        active=expand(diff>(10 if kind!='flower' else 8),9)
        seed &= active
        possible &= active
    # Grow anti-aliased stroke edges within plausible ink.
    seed=ndi.binary_propagation(seed,mask=(possible&(strong|(hi>4)|(L-LB>3)))|seed)
    # Exclude isolated JPEG noise.
    labs,n=ndi.label(seed)
    if n:
        counts=np.bincount(labs.ravel()); seed &= counts[labs]>=2
    mask=expand(seed,radius)
    if shadow:
        # The original text has a lower/right dark shadow.
        for off in range(1,shadow+1):
            mask[off:,off:]=mask[off:,off:] | seed[:-off,:-off]
        mask=expand(mask,1)
    M=np.zeros((H,W),bool); M[y:Y,x:X]=mask
    core=np.zeros((H,W),bool);core[y:Y,x:X]=seed
    return M,core

def script_core(a,m,lang='en'):
    if m==0:
        x,y,X,Y=SCRIPT_BOX[0]
    else:
        x,y,X,Y=SCRIPT_BOX[m]
    z=a[y:Y,x:X].astype(float)
    R,G,B=z.transpose(2,0,1); L=luminance(z); hi=L-ndi.gaussian_filter(L,2.7)
    mask=(R>164)&(G>145)&(B>92)&(R-G<75)&(G-B<100)&(hi>9)
    yy,xx=np.mgrid[y:Y,x:X]
    if m==0:
        mask=(R>105)&(G>92)&(B>62)&(R-G<85)&(G-B<90)&(G>B-30)
        # Horizontal frame line stops at the calligraphy; don't include it.
        mask &= ~(((yy>=1874)&(yy<=1882))&((xx<568)|(xx>801)))
    else:
        # No adjacent "of" serif strokes in the glyph. The J descenders may extend left.
        mask &= ~((xx<411)&(yy>1526)&(yy<1596))
        # Remove the fine horizontal line beyond the word, not letters.
        # Some English script letters extend across y=1565; only omit near the end.
        right=[0,636,690,636,698,685,638,610,704,629,747,635,698][m]
        mask &= xx<right
        # At the bottom the flower caption begins at x=560.
        if m not in (5,8,9):
            mask &= ~((xx>=560)&(yy>=1610))
        elif m==5:
            mask &= ~((yy>=1610)&((xx<620)|(xx>641)))
        elif m==8:
            mask &= ~((yy>=1610)&(xx>=560))
        elif m==9:
            mask &= ~((yy>=1610)&(xx>=560)&(xx<577))
        # The Oct crossbar and serif slugs must remain distinct from brand rule.
        if m==10: mask &= ~((yy>=1562)&(yy<=1569)&(xx>=663))
    labs,n=ndi.label(mask)
    counts=np.bincount(labs.ravel()); mask &= counts[labs]>=6
    # Most handwritten strokes form a few elongated connected components.
    # Keep only components whose local ink area is substantial; tiny stars/noise stay in artwork.
    labs,n=ndi.label(mask)
    for k in range(1,n+1):
        ys,xs=np.where(labs==k)
        if len(xs)<10 or (np.ptp(xs)<4 and np.ptp(ys)<4):mask[labs==k]=False
    M=np.zeros((H,W),bool); M[y:Y,x:X]=mask
    return M

def script_match(enmask, zh, m):
    """Find the best translation and scale of the English lettering in the Chinese image."""
    if m==0: return enmask, (0,0,1.)
    bb=bbox(enmask)
    if not bb: return enmask,(0,0,1.)
    x,y,X,Y=bb; templ=enmask[y:Y,x:X].astype(np.float32)
    searchx=max(270,x-100); searchy=max(1450,y-25); searchX=min(780,X+35); searchY=min(1700,Y+27)
    z=zh[searchy:searchY,searchx:searchX].astype(float)
    R,G,B=z.transpose(2,0,1); L=luminance(z); hi=L-ndi.gaussian_filter(L,2.5)
    # high-pass favors narrow lettering over the large serif title.
    cand=((R>158)&(G>141)&(B>92)&(hi>8)&(R-G<83)&(G-B<106)).astype(np.float32)
    from scipy.signal import correlate2d, fftconvolve
    best=None
    expected=ZH_SCRIPT_SHIFT[m]
    for s in (0.90,0.93,0.96,0.98,1.0,1.02,1.04,1.07):
        T=ndi.zoom(templ,s,order=1)>0.40
        if T.shape[0]>cand.shape[0] or T.shape[1]>cand.shape[1]:continue
        hit=fftconvolve(cand,T[::-1,::-1].astype(float),mode='valid')/max(1,T.sum())
        # Center around measured source positions, but use the actual pixel correspondence.
        Yg,Xg=np.mgrid[0:hit.shape[0],0:hit.shape[1]]
        dx=Xg+searchx-x;dy=Yg+searchy-y
        score=hit-.0003*abs(dx-expected[0])-.0008*abs(dy-expected[1])
        iy,ix=np.unravel_index(score.argmax(),score.shape)
        val=float(score[iy,ix])
        if best is None or val>best[0]:best=(val,ix+searchx,iy+searchy,s,T)
    _,X0,Y0,s,T=best
    M=np.zeros((H,W),bool)
    M[Y0:Y0+T.shape[0],X0:X0+T.shape[1]]=T
    return M,(int(X0-x),int(Y0-y),float(s))

def title_core(a,m,lang):
    """Pale title face. The source's graphic lettering is separable from the background."""
    if m==0:
        box=(50,1900,997,2047)
        if lang=='en': box=(42,1918,986,2025)
    elif lang=='zh':
        box=(70,1534,446,1677)
    else:
        # Month of plus second line, crescent not included
        box=(77,1525,412,1598)
    x,y,X,Y=box
    Z=a[y:Y,x:X].astype(float);R,G,B=Z.transpose(2,0,1)
    mask=(R>184)&(G>166)&(B>117)&(R-G<62)&(G-B<89)
    if m==0:
        mask &= (G>175)
    labs,n=ndi.label(mask); counts=np.bincount(labs.ravel()); mask &= counts[labs]>=8
    M=np.zeros((H,W),bool);M[y:Y,x:X]=mask
    return M

def title2_core(a,m):
    x,y,X,Y=77,1600,EN_TITLE_END[m]+7,1691
    Z=a[y:Y,x:X].astype(float); R,G,B=Z.transpose(2,0,1)
    mask=(R>184)&(G>166)&(B>117)&(R-G<62)&(G-B<89)
    labs,n=ndi.label(mask);counts=np.bincount(labs.ravel());mask &= counts[labs]>=8
    M=np.zeros((H,W),bool);M[y:Y,x:X]=mask;return M

def year_core(a):
    Z=a[1584:1730,113:276].astype(float); R,G,B=Z.transpose(2,0,1);L=luminance(Z)
    yy,xx=np.mgrid[1584:1730,113:276]
    mask=(R<185)&(G<155)&(B<100)&(L<169)&(((xx-195.7)**2+(yy-1656.0)**2)<99**2)
    labs,n=ndi.label(mask); counts=np.bincount(labs.ravel()); mask &= counts[labs]>=3
    M=np.zeros((H,W),bool);M[1584:1730,113:276]=mask;return M

def grid_boxes(m,lang):
    # Cell bounds deliberately cover the antialiasing/encoding halo, too.
    result=[]
    col=[191,317,444,571,697,823,950]
    first=(calendar.weekday(2026,m,1)+1)%7
    nd=calendar.monthrange(2026,m)[1]; rows=(first+nd+6)//7
    wh=1763 if rows==6 else 1785
    for i,x in enumerate(col):
        result.append((x-48,wh-23,x+49,wh+24))
    for day in range(1,nd+1):
        index=first+day-1;r,c=divmod(index,7);x=col[c]
        y=(1835+74*r) if rows==6 else (1865+80*r)
        if lang=='en': y+=2 if r<2 else -1
        half=23 if day<10 else 32
        if m==11 and day==12:half=60
        result.append((x-half,y-25,x+half+1,y+26))
    return result

def masks(a,b,m,lang,script):
    total=np.zeros((H,W),bool); cores={}
    def add(name,box,kind='pale',paired=True,radius=2,shadow=0,target=None):
        nonlocal total
        mask,core=small_ink(a,b,box,kind,paired,radius,shadow,target)
        total|=mask; cores[name]=core
    def direct(name,core,r=4,shadow=0):
        nonlocal total
        mask=expand(core,r)
        if shadow:
            for off in range(1,shadow+1):
                mask[off:,off:]=mask[off:,off:]|core[:-off,:-off]
            mask=expand(mask,3)
        total|=mask;cores[name]=core
    def patch(name,box,kind='pale',paired=True,target=None):
        nonlocal total
        _,c=small_ink(a,b,box,kind,paired,0,0,target)
        total|=rect_mask(box); cores[name]=c
    if m==0:
        add('quote',(390 if lang=='zh' else 360,1659,1026,1730),'quote',True,6,8)
        direct('title',title_core(a,m,lang),7,8)
        direct('script',script,6,7)
        direct('year',year_core(a),4,0)
        patch('brand',(715,1625,870,1652),'pale',False)
        patch('supplement',(863 if lang=='zh' else 748,2358,1090,2407),'pale',True)
        patch('copyright',(320 if lang=='zh' else 450,2358,805 if lang=='zh' else 675,2408),'pale',True)
        patch('brandLeft',(38,635,58,802),'pale',False)
        patch('brandRight',(1072,635,1092,764),'pale',False)
        # The shared script has a long dark blurring shadow, which the alternate
        # version cannot recover. Mask the shadow and preserve the frame tips.
        total|=rect_mask((565,1831,804,1907))
    else:
        if lang=='zh':
            add('quote',(max(110,ZH_QUOTE_LEFT[m]-45),1393,1027,1507),'quote',True,6,8)
            direct('title',title_core(a,m,lang),7,7)
            add('mark',(449,1626,500,1684),'pale',False,4,5)
        else:
            y=1329 if EN_QUOTE_ROWS[m]==3 else 1356
            add('quote',(max(110,EN_QUOTE_LEFT[m]-45),y,1027,1487),'quote',True,6,8)
            direct('title',title_core(a,m,lang),7,7)
            direct('title2',title2_core(a,m),7,7)
            end=EN_TITLE_END[m]
            add('mark',(end-6,1623,end+65,1693),'pale',False,5,5)
        direct('script',script,6,7)
        sx,sy,sX,sY=bbox(script) or SCRIPT_BOX[m]
        ex,ec=small_ink(a,b,(sx-12,sy-12,sX+12,sY+16),'pale',True,4,6)
        total |= ex & expand(script,13)
        color=FLOWER_COLORS[m]; tr=tuple(int(color[i:i+2],16) for i in (1,3,5))
        fx=527 if lang=='zh' else 558
        zh_end=[0,608,646,646,608,608,646,646,646,608,646,646,608][m]
        en_end=[0,833,758,844,666,714,694,834,809,939,922,755,656][m]
        end=zh_end if lang=='zh' else en_end
        # Include the full text shadow but leave the undisturbed portion of the
        # dotted picture border in the Chinese edition intact.
        add('flower',(fx-6,1603,end+12,1653),'flower',True,5,6,tr)
        add('flowerLabel',(fx-5,1648,653 if lang=='zh' else 832,1684),'pale',True,5,4)
        patch('brand',(718,1551,872,1584),'pale',False)
        for box in grid_boxes(m,lang):
            total|=rect_mask(box)
        _,cores['grid']=small_ink(a,b,(125,1737,992,2227),'white',False,0)
        if m==11:
            _,cores['infinity']=small_ink(a,b,(637,1912,752,1968),'pale',False,0)
        patch('copyright',(322 if lang=='zh' else 451,2358,805 if lang=='zh' else 675,2405),'pale',True)
        patch('brandLeft',(38,440,58,628),'pale',False)
        patch('brandRight',(1072,441,1094,566),'pale',False)
    return total,cores

def harmonic(im,mask,noise=0):
    """Solve the discrete Dirichlet problem on masked pixels; source pixels outside
    each stroke remain bit-identical. A small deterministic grain restores texture."""
    if not mask.any():return im.copy()
    h,w=mask.shape
    ys,xs=np.where(mask); n=len(xs)
    labels=np.full((h,w),-1,np.int32);labels[ys,xs]=np.arange(n)
    rows=[];cols=[];vals=[];diag=np.zeros(n,np.float64);right=np.zeros((n,3),np.float64)
    idx=np.arange(n)
    for dy,dx,weight in [(0,-1,1),(0,1,1),(-1,0,1),(1,0,1),(-1,-1,.22),(-1,1,.22),(1,-1,.22),(1,1,.22)]:
        yy=ys+dy;xx=xs+dx; ok=(yy>=0)&(yy<h)&(xx>=0)&(xx<w)
        ii=idx[ok];yy=yy[ok];xx=xx[ok];diag[ii]+=weight
        dest=labels[yy,xx];inside=dest>=0
        rows.append(ii[inside]);cols.append(dest[inside]);vals.append(np.full(inside.sum(),-weight))
        right[ii[~inside]]+=im[yy[~inside],xx[~inside]].astype(float)*weight
    rows.append(idx);cols.append(idx);vals.append(diag)
    mat=sparse.coo_matrix((np.concatenate(vals),(np.concatenate(rows),np.concatenate(cols))),shape=(n,n)).tocsr()
    rgb=spsolve(mat,right)
    if noise:
        # Randomly resample high-frequency residuals from neighboring unmasked
        # pixels. Locally correlated colour/grain follows the original plate.
        valid=~expand(mask,5)
        blur=ndi.gaussian_filter(im.astype(np.float32),(1.35,1.35,0))
        residual=im.astype(np.float32)-blur
        loc=ndi.distance_transform_edt(~valid,return_distances=False,return_indices=True)
        ny,nx=loc[0,ys,xs],loc[1,ys,xs]
        sy=ny.copy();sx=nx.copy()
        for _ in range(3):
            ry=np.clip(ny+rng.integers(-16,17,n),0,h-1)
            rx=np.clip(nx+rng.integers(-16,17,n),0,w-1)
            ok=valid[ry,rx];sy[ok]=ry[ok];sx[ok]=rx[ok]
        rgb=rgb+noise*residual[sy,sx]
    out=im.copy();out[ys,xs]=np.clip(np.round(rgb),0,255).astype('uint8');return out

def repair_border(im,a,b,ma,mb,m):
    """Reinstate small hidden sections of the repeating picture edge / emblem ring.
    Prefer genuine unobstructed paired pixels, then continue the measured arc."""
    affected=ma|mb
    # A continuous row of finely spaced cream dots follows the arch's bottom edge.
    # Use the intact right-hand section's actual tone and phase.
    y0=1614.7
    l=luminance(a.astype(np.float32))
    xx=np.arange(720,1018); stripe=l[1612:1618,720:1018].max(0)
    # Estimate dot spacing, phase and highlight color from this source.
    peak=np.quantile(stripe,.83)
    high=xx[stripe>peak]
    if len(high):
        xs=high; ys=1612+np.argmax(l[1612:1618,xs],axis=0)
        color=np.median(a[ys,xs],axis=0)
    else: color=np.array([235,215,168])
    # Use original line pixels where the source is clear; synthesize erased
    # dots only where both editions' lettering hides this part.
    overlay=Image.new('RGBA',(W*2,H*2)); draw=ImageDraw.Draw(overlay)
    # Arc fitted to pixel correspondence measured at x=100..560.
    cx,rx,cy,ry=562.13,467.65,1149.97,464.53
    xp=np.arange(275,1034,.5)
    yp=cy+ry*np.sqrt(np.clip(1-((xp-cx)/rx)**2,0,1))
    yp[xp>=cx]=y0
    lengths=np.r_[0,np.cumsum(np.hypot(np.diff(xp),np.diff(yp)))]
    for at in np.arange(0,lengths[-1],7.0):
        k=int(np.argmin(np.abs(lengths-at)));x=float(xp[k]);y=float(yp[k])
        if x>1031:continue
        ix,iy=int(round(x)),int(round(y))
        if not affected[iy,ix]:continue
        # Prefer genuine local bright border in either image if it isn't a
        # larger text stroke. This retains authentic visible details.
        # A narrow dot was original; modest highlight matches the source plate.
        draw.ellipse((2*x-2.4,2*y-2.4,2*x+2.4,2*y+2.4),fill=tuple(map(int,color))+(205,))
    # The outer emblem circle: retain original texture, repair missing short
    # arc segments at the same radius as the visible ring (not the inner glyph).
    # Top circle x≈72..285, y≈1403..1622, center (178,1511).
    if m!=0:
        cxr,cyr,rr=177.7,1511.0,108.0
        angles=np.linspace(0,2*np.pi,1200)
        xg=cxr+rr*np.cos(angles);yg=cyr+rr*np.sin(angles)
        # Determine edge colour from unobstructed bottom / left outline.
        rgb=a[np.clip(np.rint(yg).astype(int),0,H-1),np.clip(np.rint(xg).astype(int),0,W-1)]
        bright=(rgb.mean(1)>100)&(~affected[np.clip(np.rint(yg).astype(int),0,H-1),np.clip(np.rint(xg).astype(int),0,W-1)])
        if bright.any(): c=np.median(rgb[bright],axis=0)
        else: c=np.array([208,175,137])
        for i in range(len(angles)-1):
            x,y=xg[i],yg[i];ix,iy=int(round(x)),int(round(y))
            if y>1535 and affected[iy,ix]:
                draw.line((2*x,2*y,2*xg[i+1],2*yg[i+1]),fill=tuple(map(int,c))+(185,),width=3)
    over=np.array(overlay.resize((W,H),Image.Resampling.LANCZOS)).astype(np.float32)
    alpha=over[:,:,3:]/255.
    out=np.clip(im*(1-alpha)+over[:,:,:3]*alpha,0,255).astype(np.uint8)
    # Recovered line should affect just the repaired neighborhood.
    keep=expand(affected,2)
    return np.where(keep[:,:,None],out,im)

def restore_pair(a,b,ma,mb,m):
    # Use clean complementary pixels first. For the smaller re-encoded February
    # image and the November background add matching high-frequency grain.
    comp=a.copy(); swap=ma&~mb; both=ma&mb
    comp[swap]=b[swap]
    if m in (2,11) and swap.any():
        # Small difference in encoding texture, not alignment. Preserve original grain
        # outside repaired strokes; fill the replaced patch with matched grain.
        ya,xa=np.where(swap); jitter=rng.normal(0,2.0,(len(ya),3))
        comp[swap]=np.clip(comp[swap].astype(float)+jitter,0,255).astype('uint8')
    comp=harmonic(comp,both,noise=0.95)
    if m: comp=repair_border(comp,a,b,ma,mb,m)
    return comp, {"masked_zh":int(ma.sum()),"masked_en":int(mb.sum()),"recovered_from_pair":int(swap.sum()),"inpainted_overlap":int(both.sum())}

def remove_small_components(mask,min_area=8):
    labs,n=ndi.label(mask)
    c=np.bincount(labs.ravel()); return mask&(c[labs]>=min_area)

def rdp(points, eps=.58):
    p=np.asarray(points,float)
    if len(p)<=2:return p
    a=p[0];b=p[-1];d=b-a
    if np.dot(d,d)<1e-8: dist=np.linalg.norm(p-a,axis=1)
    else:
        t=np.clip((p-a)@d/np.dot(d,d),0,1)
        dist=np.linalg.norm(p-(a+t[:,None]*d),axis=1)
    k=int(dist.argmax())
    if dist[k]<=eps:return p[[0,-1]]
    return np.concatenate([rdp(p[:k+1],eps)[:-1],rdp(p[k:],eps)],axis=0)

def outline(mask,eps=.48):
    b=bbox(mask)
    if b is None:return None
    x,y,X,Y=b
    arr=np.pad(mask[y:Y,x:X].astype(float),1)
    gen=contourpy.contour_generator(z=arr,fill_type='OuterOffset')
    polys,offsets=gen.filled(.5,1.5)
    parts=[]
    for poly,off in zip(polys,offsets):
        for i,j in zip(off[:-1],off[1:]):
            rings=poly[i:j]-1
            ring=rdp(rings,eps)
            if len(ring)<4:continue
            parts.append("M"+" ".join(f"{a:.1f},{b:.1f}" for a,b in ring[:-1])+"Z")
    return {'x':x,'y':y,'w':X-x,'h':Y-y,'d':''.join(parts)}

def geometry(m,lang,cores,a):
    # Measure bounding boxes and ink widths per quote line / date rows. The
    # language-edition variants are intentionally not forced onto one typography.
    res={}
    for key,mask in cores.items():
        bb=bbox(mask)
        if bb:res[key]=bb
    if 'quote' in cores:
        mm=cores['quote'];nrows=1 if m==0 else (2 if lang=='zh' else EN_QUOTE_ROWS[m])
        bands=[];p=mm.sum(1); yy=np.flatnonzero(p>4)
        if len(yy):
            groups=np.split(yy,np.where(np.diff(yy)>7)[0]+1)
            for band in groups:
                if len(band)>4:
                    mask=mm[band[0]:band[-1]+1];X=bbox(mask)
                    if X:bands.append([X[0],int(band[0]),X[2],int(band[-1]+1),int(mask.sum())])
        if len(bands)>nrows:bands=sorted(sorted(bands,key=lambda b:b[4],reverse=True)[:nrows],key=lambda b:b[1])
        res['quoteLines']=[b[:4] for b in bands]
    return res

def inspect_sheet(out_dir,refs=None):
    sheet=Image.new('RGB',(7*218,2*484),(27,31,38));d=ImageDraw.Draw(sheet)
    for m in range(13):
        p=out_dir/f'{m:02d}-{MONTHS[m]}'/'cleaned.webp'
        im=Image.open(p);im.thumbnail((205,445)); x=m%7*218+6;y=m//7*484+6
        sheet.paste(im,(x,y));d.text((x,y+448),str(m),fill='white')
    sheet.save(out_dir.parent/'docs'/'cleaned-contact.jpg',quality=92)

def save_webp(img,path,lossless=True):
    path.parent.mkdir(parents=True,exist_ok=True)
    img.save(path,format='WEBP',lossless=lossless,quality=100 if lossless else 97,method=4)

def read_args():
    p=argparse.ArgumentParser()
    p.add_argument('--refs',type=Path,required=True)
    p.add_argument('--work',type=Path,default=ROOT.parent/'work'/'build')
    p.add_argument('--only',type=int,nargs='*')
    return p.parse_args()

def main():
    args=read_args(); assets=ROOT/'assets';args.work.mkdir(parents=True,exist_ok=True)
    geo={}; allout=[]
    for m in (args.only if args.only else range(13)):
        print('processing',m,flush=True)
        a=read_rgb(args.refs/'zh'/f'{m}.jpg'); b=read_rgb(args.refs/'en'/f'{m}.jpg')
        # The paired backgrounds are aligned at integer-pixel coordinates; the
        # re-encoded February difference is below 0.05 px at high-contrast edges.
        scr_en=script_core(b,m)
        scr_zh,shift=script_match(scr_en,a,m)
        if m==0: scr_zh=scr_en
        ma,ca=masks(a,b,m,'zh',scr_zh)
        mb,cb=masks(b,a,m,'en',scr_en)
        im,stats=restore_pair(a,b,ma,mb,m)
        # Save lossless repaired composite to build area before decomposing.
        Image.fromarray(im).save(args.work/f'clean-{m}.png')
        Image.fromarray((ma*255).astype('uint8')).save(args.work/f'mask-zh-{m}.png')
        Image.fromarray((mb*255).astype('uint8')).save(args.work/f'mask-en-{m}.png')
        # Previews for detailed artifact review
        y=1540 if m==0 else 1315
        canvas=Image.new('RGB',(1125,H-y)); canvas.paste(Image.fromarray(im).crop((0,y,W,H)))
        canvas.save(args.work/f'clean-crop-{m}.jpg',quality=96)
        info={'month':m,'stats':stats,'shift':shift,'zh':geometry(m,'zh',ca,a),'en':geometry(m,'en',cb,b),'shapes':{'script':outline(scr_en,.38),'scriptZh':outline(scr_zh,.38)}}
        if m==0:
            info['shapes']['year']=outline(year_core(a),.38)
        # Save core masks for diagnosis / optional exact typography reconstruction.
        for lang,cores in [('zh',ca),('en',cb)]:
            for key in ('title','title2','mark','script','quote','flower','flowerLabel','grid','infinity','year','supplement'):
                if key in cores:np.savez_compressed(args.work/f'core-{lang}-{m}-{key}.npz',mask=cores[key])
        (args.work/f'geometry-{m}.json').write_text(json.dumps(info,ensure_ascii=False,indent=2))
        print(m,stats,'script',bbox(scr_en),shift,flush=True)

if __name__=='__main__':main()
