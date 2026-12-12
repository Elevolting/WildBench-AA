from pathlib import Path
import collections, contextlib, hashlib, json, os, re, statistics, struct, subprocess, tempfile, time, zipfile
from playwright.sync_api import sync_playwright
root=Path.cwd()
project=Path(__file__).resolve().parents[1]
zip_path=Path(os.environ['WA_RELEASE_ZIP'])
candidate=os.environ.get('WA_CANDIDATE')
label='candidate' if candidate else 'baseline'
baseline=Path(os.environ.get('WA_SOURCE',project))
archive_sha=hashlib.file_digest(zip_path.open('rb'),'sha256').hexdigest()
assert archive_sha=='58ad815b62557e7ed5ecb6c762e529dbeafaf0dc5adbbdc0d9e7ec63d8b1e841'
out={'sha256':archive_sha, 'zip_bytes':zip_path.stat().st_size}
paths=[p for p in baseline.rglob('*') if p.is_file() and not p.is_symlink() and not {'.git','node_modules','.next','out','build','__pycache__','generated'}.intersection(p.relative_to(baseline).parts) and p.name!='next-env.d.ts' and not p.name.endswith(('.tsbuildinfo','.pyc'))]
out['source_tree']={'files':len(paths),'bytes':sum(p.stat().st_size for p in paths),'public_img_bytes':sum(p.stat().st_size for p in paths if p.relative_to(baseline).parts[:2]==('public','img'))}
with (contextlib.nullcontext(candidate) if candidate else tempfile.TemporaryDirectory(prefix='wa-baseline-')) as temp,zipfile.ZipFile(zip_path) as z:
 counters=collections.Counter()
 for i in z.infolist():
  if i.is_dir(): continue
  n=i.filename
  key='node-runtime' if n.startswith('runtime/') else 'woff2' if n.endswith('.woff2') else 'woff' if n.endswith('.woff') else 'web-img' if n.startswith('web/img/') else 'other'
  counters[key]+=i.compress_size
 out['zip_compressed_entry_bytes']=dict(counters)
 if not candidate: z.extractall(temp,[n for n in z.namelist() if not n.startswith('runtime/')])
 else:
  out['reference_release_sha256']=out.pop('sha256')
  out['reference_release_zip_bytes']=out.pop('zip_bytes')
  out['reference_release_compressed_bytes']=out.pop('zip_compressed_entry_bytes')
  out['candidate_web_file_bytes']=sum(f.stat().st_size for f in (Path(temp)/'web').rglob('*') if f.is_file())
 proc=subprocess.Popen(['node','server.js'],cwd=temp,env={**os.environ,'PORT':'0','WILDBENCH_SAMPLE_DIR':''},stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
 start=time.monotonic()
 try:
  all_lines=[]
  for line in proc.stdout:
   all_lines.append(line.rstrip())
   if match:=re.search(r'port: (\d+)',line): break
  else: raise RuntimeError(all_lines)
  out['server_start_ms_to_bind']=round((time.monotonic()-start)*1000,1)
  out['server_start_receipt']=all_lines
  url='http://127.0.0.1:'+match[1]
  with sync_playwright() as pw, pw.chromium.launch(executable_path=os.getenv('QA_CHROMIUM')) as browser:
   out['browser']=browser.version
   c=browser.new_context(viewport={'width':1500,'height':950},accept_downloads=True)
   blocked=[]; fonts=set(); errs=[]
   def router(route):
    if route.request.url.startswith(url+'/'):
     if route.request.resource_type=='font': fonts.add(route.request.url.split('/')[-1])
     route.continue_()
    elif route.request.url.startswith(('data:','blob:')): route.continue_()
    else: blocked.append(route.request.url.split('/')[2]); route.abort()
   c.route('**/*',router)
   page=c.new_page()
   page.on('pageerror',lambda e: errs.append(str(e)))
   assert page.goto(url+'/builder/studio').ok
   png=page.locator('#studio-export-png'); png.wait_for()
   with page.expect_download(timeout=40000) as d: png.click()
   data=Path(d.value.path()).read_bytes()
   assert data[:8]==b'\x89PNG\r\n\x1a\n'
   out['isolated_offline_png']={'size':len(data),'dimensions':struct.unpack('>II',data[16:24]),'sha256':hashlib.sha256(data).hexdigest()}
   (root/(label+'-offline-export.png')).write_bytes(data)
   mark=time.monotonic()
   assert page.goto(url+'/builder/models',wait_until='domcontentloaded').ok
   page.locator('[data-catalog-card]').first.wait_for()
   out['models_navigation_to_first_card_ms']=round((time.monotonic()-mark)*1000,1)
   inp=page.get_by_role('searchbox',name='搜索模型名称、厂商、版本或用途')
   inp.wait_for()
   page.get_by_role('combobox',name='浏览方式').select_option('publisher')
   page.get_by_role('combobox',name='模型收录范围').select_option('all')
   page.get_by_role('combobox',name='筛选厂商或发布方').wait_for()
   count=page.locator('p[id$="-counts"]').first
   count.wait_for()
   inventory=count.inner_text()
   peaks=[]; frames=[]; first_visible=[]
   for _ in range(5):
    inp.fill('zz-no-match-qa')
    page.wait_for_function("document.querySelectorAll('[data-catalog-card]').length === 0")
    page.evaluate("""() => { window.__qaSearch=null; window.__qaFirst=null; document.addEventListener('input',e=>{const s=performance.now();const isReady=()=>{ const c=document.querySelector('[data-catalog-card]');const box=c?.getBoundingClientRect();if (box && box.width>0 && box.height>0 && box.top<innerHeight && box.bottom>0){ window.__qaFirst=performance.now()-s; }else requestAnimationFrame(isReady); };requestAnimationFrame(isReady);requestAnimationFrame(()=>requestAnimationFrame(()=>window.__qaSearch=performance.now()-s))},{capture:true,once:true}); }""")
    inp.fill('')
    page.wait_for_function("window.__qaSearch !== null")
    page.wait_for_function("window.__qaFirst !== null")
    first_visible.append(round(page.evaluate("window.__qaFirst"),2))
    frames.append(round(page.evaluate("window.__qaSearch"),2))
    page.locator('[data-catalog-card]').first.wait_for()
    peaks.append(page.locator('[data-catalog-card]').count())
   page.evaluate('''() => {
    window.__qaPeak = 0;
    window.__qaObserver=new MutationObserver(()=>window.__qaPeak=Math.max(window.__qaPeak,document.querySelectorAll('[data-catalog-card]').length));
    window.__qaObserver.observe(document.body,{subtree:true,childList:true});
   }''')
   scroll_counts=[]
   for position in range(21):
    scroll_counts.append(page.evaluate('''async fraction => {
     window.scrollTo(0,(document.documentElement.scrollHeight-innerHeight)*fraction);
     for(let i=0;i<4;i++) await new Promise(requestAnimationFrame);
     return [scrollY, document.querySelectorAll('[data-catalog-card]').length];
    }''', position/20))
   out['models_publisher_all']={'inventory':inventory,'search_clear_second_raf_ms':frames,
     'median_ms':statistics.median(frames),'clear_to_first_visible_ms':first_visible,'clear_to_first_visible_median_ms':statistics.median(first_visible),'mounted_counts_after_clear':peaks,
     'peak_sampled_mounted':max(n for _,n in scroll_counts),'scroll_samples':scroll_counts,
     'observed_peak_mounted':page.evaluate('window.__qaPeak'),'note':'21 scroll positions; mutation-batch peak, not transient in-batch nodes'}
   out['fonts_requested_from_local']=len(fonts);out['blocked_external_hosts']=sorted(set(blocked));out['page_errors']=len(errs)
   out['server_rss_kib']=next((x.strip() for x in Path(f'/proc/{proc.pid}/status').read_text().splitlines() if x.startswith('VmRSS:')),None)
 finally:
  proc.terminate(); proc.wait(timeout=10)
(root/(label+'-publisher-group.json')).write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(out,ensure_ascii=False,indent=2))
