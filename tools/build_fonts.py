"""Prepare the three supplied typefaces for standalone use and measured type layout.
Usage: python tools/build_fonts.py --fonts-dir /path/to/font/files
"""
from pathlib import Path
import argparse, json, base64, shutil, re, math
from fontTools.ttLib import TTFont
from fontTools import subset
from PIL import Image, ImageFont, ImageDraw
import numpy as np

ROOT=Path(__file__).resolve().parents[1]
TEXT=json.loads((ROOT/'tools/reference_texts.json').read_text())
DATA=ROOT/'assets/fonts'
NAMES=[('Noto Serif SC','NOTOSERIFSC-VF.TTF','noto-serif','200 900'),('HarmonyOS Sans SC','HarmonyOS_Sans_SC_Light.ttf','harmony-light',300),
       ('HarmonyOS Sans SC','HarmonyOS_Sans_SC_Regular.ttf','harmony-regular',400)]
CHARS=''.join(v for a in TEXT.values() for item in a for v in item.values())
CHARS+=''.join(chr(i) for i in range(32,127))+'©∞·—–…“”‘’「」『』ⅠⅡⅢ一二三四五六七八九十日月年星期周首页本月幸运花角色姓名自定义标题日期备注假期生日新'
CHARS+='星期日星期一星期二星期三星期四星期五星期六周日周一周二周三周四周五周六'
CHARS+='十二月一月二月三月四月五月六月七月八月九月十月十一月'
CHARS=''.join(sorted(set(CHARS)))
def woff(src,dest,chars=None):
    ft=TTFont(src)
    if chars:
        o=subset.Options();o.flavor='woff';o.layout_features=['*'];o.name_IDs=['*']
        s=subset.Subsetter(options=o);s.populate(text=chars);s.subset(ft)
    ft.flavor='woff';ft.save(dest)
    return dict(cmap=ft.getBestCmap(),family=ft['name'].getDebugName(1),license=ft['name'].getDebugName(13) or '',licenseURL=ft['name'].getDebugName(14) or '')
def b64(p):return 'data:font/woff;base64,'+base64.b64encode(p.read_bytes()).decode()
def generate(folder):
    DATA.mkdir(exist_ok=True)
    small=[];coverage=set(ord(c) for c in CHARS);licenses=[]
    for fam,fn,base,weight in NAMES:
        src=folder/fn
        p=DATA/(base+'.woff')
        print('subset',fn,flush=True);meta=woff(src,p,CHARS)
        coverage.intersection_update(meta['cmap'].keys())
        rec={'family':fam,'weight':weight,'style':'normal','faceId':base}
        small.append({**rec,'path':str(p.relative_to(ROOT)),'data':b64(p)})
        licenses.append({'file':fn,'family':meta['family'],'license':meta['license'],'licenseURL':meta['licenseURL']})
    # Distinct handwritten/numeral fallback faces already produced by
    # build_layers.py, or make them if rebuilding from scratch.
    fallback=[('Calendar Italic','/usr/share/fonts/truetype/noto/NotoSerif-Italic.ttf','italic'),
              ('Calendar Numerals','/usr/share/fonts/truetype/noto/NotoSerifDisplay-Regular.ttf','numerals')]
    for fam,src,base in fallback:
        p=DATA/(base+'.woff')
        if not p.exists():woff(Path(src),p,CHARS)
        small.append({'family':fam,'weight':400,'style':'normal','faceId':base,'path':str(p.relative_to(ROOT)),'data':b64(p)})
    for p in ['bold.woff','regular.woff','sans.woff','sans-bold.woff','bold.woff2']:
        if (DATA/p).exists():(DATA/p).unlink()
    (DATA/'fonts.js').write_text('window.CAL_FONTS='+json.dumps(small,ensure_ascii=False,separators=(',',':'))+';\nwindow.CAL_FONT_COVERAGE='+json.dumps(''.join(chr(i) for i in sorted(coverage)),ensure_ascii=False)+';\n')
    (DATA/'supplied-font-metadata.json').write_text(json.dumps(licenses,ensure_ascii=False,indent=2))

def metrics(font_path,text,size,weight=None,scale=3):
    sz=max(5,int(round(size*scale)));f=ImageFont.truetype(str(font_path),sz)
    if weight is not None:
        f.set_variation_by_axes([weight])
    # Baseline origin sufficiently far from the image edge.
    adv=f.getlength(text);ww=int(adv+sz*2+40);hh=sz*3+20
    im=Image.new('L',(ww,hh));x=sz;y=sz*2;d=ImageDraw.Draw(im)
    d.text((x,y),text,font=f,fill=255,anchor='ls')
    bb=im.point(lambda v:255 if v>100 else 0).getbbox()
    if not bb:return {'adv':adv/scale,'left':0,'top':0,'right':0,'bottom':0}
    return {'adv':float(adv/scale),'left':(bb[0]-x)/scale,'top':(bb[1]-y)/scale,'right':(bb[2]-x)/scale,'bottom':(bb[3]-y)/scale}

def update_manifest(folder):
    p=ROOT/'assets/manifest.js';s=p.read_text();data=json.loads(s.split('window.CAL_MANIFEST=',1)[1].rstrip(';\n'))
    serif=folder/'NOTOSERIFSC-VF.TTF';sans=folder/'HarmonyOS_Sans_SC_Regular.ttf';light=folder/'HarmonyOS_Sans_SC_Light.ttf'
    for entry in data:
        m=entry['month']
        for l,g in entry['locales'].items():
            shapes=g['titleShapes'];weight=900 if m==0 else 700
            typ=[]
            # Same nominal font size across an English title's two lines;
            # exact observed widths determine the horizontal fit.
            ref=shapes[0];mm=metrics(serif,ref['text'],100,weight)
            size=100*ref['h']/max(1,mm['bottom']-mm['top'])
            size=round(size,2)
            for sh in shapes:
                k=metrics(serif,sh['text'],size,weight)
                inkW=max(1,k['right']-k['left'])
                sx=sh['w']/inkW; advance=k['adv']*sx
                start=sh['x']-k['left']*sx
                baseline=sh['y']-k['top']
                typ.append({'x':round(start,2),'baseline':round(baseline,2),'advance':round(advance,2),
                            'fontSize':size,'fontWeight':weight})
            g['titleTypography']=typ
            # Correct the serif quotation line sizing with the new font.
            # Width from the paired source remains a measured visual target.
            for line,t in zip(g['quote']['lines'],g['text']['quote'].split('\n')):
                k=metrics(serif,t,g['quote']['size'],600)
                ink=k['right']-k['left']
                line['advance']=round(line['width']*k['adv']/max(ink,1),2)
            if m:
                # Original dates and weekday labels have 26-28 / 24 px ink
                # heights. The supplied sans faces are calibrated to those heights.
                d=metrics(light,'28',100);wk=metrics(sans,'SUN',100)
                g['dateFontSize']=round(27*100/max(1,d['bottom']-d['top']),2)
                g['weekFontSize']=round(24*100/max(1,wk['bottom']-wk['top']),2)
            # Original flower labels are individually scalable with the actual font.
    p.write_text('window.CAL_ASSET_DATA=Object.create(null);\nwindow.CAL_MANIFEST='+json.dumps(data,ensure_ascii=False,separators=(',',':'))+';\n')

if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('--fonts-dir',type=Path,required=True);ap.add_argument('--metrics-only',action='store_true');a=ap.parse_args()
    if not a.metrics_only:generate(a.fonts_dir)
    update_manifest(a.fonts_dir)
