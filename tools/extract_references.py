"""Extract the thirteen original images by month, and check nested duplicates."""
import argparse,zipfile,io,hashlib
from pathlib import Path
from PIL import Image

def extract(zpath,dest,lang):
    dest.mkdir(parents=True,exist_ok=True);found={}
    with zipfile.ZipFile(zpath) as z:
        for name in z.namelist():
            p=Path(name)
            if p.suffix.lower() not in ('.jpg','.jpeg','.png','.webp'):continue
            try:m=int(p.stem)
            except ValueError:continue
            if not 0<=m<=12:continue
            data=z.read(name)
            im=Image.open(io.BytesIO(data))
            if im.size!=(1125,2436):raise ValueError(f'{name}: unexpected size {im.size}')
            (dest/f'{m}.jpg').write_bytes(data);found[m]=hashlib.sha256(data).digest()
        if set(found)!=set(range(13)):raise ValueError(f'{lang}: missing pages {set(range(13))-set(found)}')
        for name in z.namelist():
            if not name.lower().endswith('.zip'):continue
            with zipfile.ZipFile(io.BytesIO(z.read(name))) as nested:
                n=0
                for entry in nested.namelist():
                    p=Path(entry)
                    if p.suffix.lower() not in ('.jpg','.jpeg','.png','.webp'):continue
                    if p.stem.isdigit() and int(p.stem) in found:
                        n+=1
                        if hashlib.sha256(nested.read(entry)).digest()!=found[int(p.stem)]:
                            print('Different nested copy:',entry)
                print(lang,'nested page count',n)
    print(lang,len(found),'pages')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--zh',type=Path,required=True);p.add_argument('--en',type=Path,required=True);p.add_argument('--out',type=Path,required=True);a=p.parse_args()
    extract(a.zh,a.out/'zh','zh');extract(a.en,a.out/'en','en')
