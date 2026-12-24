from pathlib import Path
import hashlib, json, os, re, subprocess, zipfile
from collections import defaultdict
from PIL import Image, ImageChops
root=Path.cwd()
project=Path(__file__).resolve().parents[1]
cand=Path(os.environ.get('WA_CANDIDATE',project/'.next/standalone'))
source=Path(os.environ.get('WA_SOURCE',project))
media=cand/'web/_next/static/media'
archive=Path(os.environ['WA_RELEASE_ZIP'])
assert hashlib.file_digest(archive.open('rb'),'sha256').hexdigest()=='58ad815b62557e7ed5ecb6c762e529dbeafaf0dc5adbbdc0d9e7ec63d8b1e841'
with zipfile.ZipFile(archive) as z:
 base={n.rsplit('/',1)[-1]:hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist() if n.endswith(('.woff','.woff2'))}
actual={p.name:hashlib.file_digest(p.open('rb'),'sha256').hexdigest() for p in media.iterdir() if p.suffix in ('.woff','.woff2')}
schools=re.findall(r'id:\s*"[^"]+",\s*name:\s*"([^"]+)"',(source/'src/shared/catalog/university-data.ts').read_text())
wanted=set(''.join(schools)+'校名建设类别双一流')
specimens=set('清华大学西南大学厦门大学新疆大学吴越图表费用〇零𠮷𰻞𝛼🐉')|wanted
targets={ord(c):c for c in specimens}
found=defaultdict(set)
def ranges(s):
 for t in s.split():
  a,_,b=t.partition('-')
  if re.fullmatch(r'[0-9a-f]{1,6}',a) and (not b or re.fullmatch(r'[0-9a-f]{1,6}',b)):
   yield int(a,16),int(b or a,16)
for p in sorted(media.iterdir()):
 if p.suffix not in ('.woff','.woff2'): continue
 stem=p.name.split('.')[0]
 if stem.startswith('noto-sans-sc-'):
  m=re.search(r'-(400|500|600|700)-',stem)
  family='NotoSansSC-'+m[1]+p.suffix if m else None
 elif stem.startswith('noto-serif-sc-'): family='NotoSerifSC-variable'+p.suffix
 else: family=None
 if not family: continue
 chars=subprocess.check_output(['fc-query','--format=%{charset}\n',str(p)],text=True).splitlines()[0]
 for a,b in ranges(chars): found[family].update(n for n in targets if a<=n<=b)
fonts={k:{'university_name_and_caption_glyphs':sum(ord(c) in v for c in wanted),'missing_from_names_and_captions':''.join(sorted(c for c in wanted if ord(c) not in v)),'missing_from_expanded_sample':''.join(sorted(c for c in specimens if ord(c) not in v))} for k,v in sorted(found.items())}
a=Image.open(root/'baseline-offline-export.png').convert('RGBA');b=Image.open(root/'candidate-offline-export.png').convert('RGBA')
counts=None
if a.size==b.size:
 diff=ImageChops.difference(a,b)
 counts=sum(px!=(0,0,0,0) for px in (diff.get_flattened_data() if hasattr(diff,'get_flattened_data') else diff.getdata()))
out={'build_id':(cand/'.next/BUILD_ID').read_text().strip(),'font_count_base':len(base),'font_count_candidate':len(actual),'identical_font_assets':sum(actual.get(k)==v for k,v in base.items()),'added_fonts':len(actual.keys()-base.keys()),'removed_fonts':len(base.keys()-actual.keys()),'school_count':len(schools),'name_and_caption_character_count':len(wanted),'coverage_by_family':fonts,'png_baseline_size':a.size,'png_candidate_size':b.size,'different_rgba_pixels':counts,'note':'Fontconfig/FreeType file cmap inventory, not browser/font fallback for arbitrary user text; PNG same default sample and one renderer, not cross-OS guarantee.'}
(root/'font-pixel-evidence.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(out,ensure_ascii=False,indent=2))
