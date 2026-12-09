"""Generate all 26 pair-comparison thumbnails and numerical validation data."""
import argparse,csv,json,calendar
from pathlib import Path
import numpy as np
from PIL import Image,ImageDraw,ImageFont
ROOT=Path(__file__).resolve().parents[1]
MONTHS=['cover','jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec']
def main():
    p=argparse.ArgumentParser();p.add_argument('--refs',type=Path,required=True);p.add_argument('--generated',type=Path,required=True);a=p.parse_args()
    docs=ROOT/'docs';res=[]
    font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',12)
    for l in ('zh','en'):
        ww,hh=178,386;cols=4;cw=2*ww+25;ch=hh+35
        sheet=Image.new('RGB',(cols*cw,4*ch+15),'#202631');draw=ImageDraw.Draw(sheet)
        for m in range(13):
            ref=Image.open(a.refs/l/f'{m}.jpg').convert('RGB');out=Image.open(a.generated/f'{l}-{m:02d}.png').convert('RGB')
            assert ref.size==out.size==(1125,2436)
            orig=np.array(ref,np.int16);pred=np.array(out,np.int16);diff=np.abs(orig-pred)
            d=0 if m==0 else calendar.monthrange(2026,m)[1]
            rows=0 if not m else ((calendar.weekday(2026,m,1)+1)%7+d+6)//7
            record={'language':l,'month':m,'reference_px':'1125x2436','generated_px':'1125x2436',
                    'days':d,'rows':rows,'mean_abs_rgb_error':round(float(diff.mean()),4),
                    'upper_art_y0_1300_mae':round(float(diff[:1300].mean()),4),
                    'calendar_y1708_2249_mae':None if not m else round(float(diff[1708:2249].mean()),4),
                    'percent_pixels_max_channel_diff_gt20':round(float((diff.max(2)>20).mean()*100),4)}
            res.append(record)
            x=m%cols*cw+7;y=m//cols*ch+22
            draw.text((x,y-18),f'{m:02d}  REFERENCE',font=font,fill='#eed6a1')
            draw.text((x+ww+7,y-18),'GENERATED',font=font,fill='#eed6a1')
            ref.thumbnail((ww,hh));out.thumbnail((ww,hh));sheet.paste(ref,(x,y));sheet.paste(out,(x+ww+7,y))
        sheet.save(docs/f'comparison-{l}.jpg',quality=94)
    sheet=Image.new('RGB',(7*213,2*461),'#202631');draw=ImageDraw.Draw(sheet)
    for m,name in enumerate(MONTHS):
        im=Image.open(ROOT/'assets'/f'{m:02d}-{name}'/'cleaned.webp');im.thumbnail((199,431))
        x=m%7*213+7;y=m//7*461+18
        draw.text((x,y-15),f'{m:02d} {name}',font=font,fill='#eed6a1');sheet.paste(im,(x,y))
    sheet.save(docs/'cleaned-contact.jpg',quality=94)
    with (docs/'validation-data.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(res[0]));w.writeheader();w.writerows(res)
    audit=json.loads((docs/'asset-audit.json').read_text())
    summary={'pages':len(res),'all_dimensions_correct':True,'mean_mae_both_languages':float(np.mean([r['mean_abs_rgb_error'] for r in res])),
             'max_mae':max(r['mean_abs_rgb_error'] for r in res),'highest_layer_recomposite_error':max(r['layers']['max'] for r in audit),
             'per_page':res}
    (docs/'validation-summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2))
    print('summary', {k:v for k,v in summary.items() if k!='per_page'})
if __name__=='__main__':main()
