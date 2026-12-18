"""Public bibliography only. No account data or database access."""
import re, json, time, subprocess, concurrent.futures, threading, unicodedata, hashlib
from pathlib import Path
from lxml import html
from PIL import Image
from urllib.parse import urljoin
from collections import defaultdict, Counter

UM='https://fichas.universomarvel.com/esp/'
TB='https://www.tebeosfera.com/numeros/'
# Publisher, local heading, source, source number template, printed series, volume, year.
RULES=[
 ('forum','X-Man Vol. II','um','xmanf2{:03}.html','X-Man',2,1996),
 ('forum','MK Daredevil Vol 1','um','mkddf1{:02}.html','Marvel Knights: Daredevil',1,1999),
 ('Panini','Marvel Knights: Daredevil, Vol. 2','um','ddevilp2{:02}.html','Marvel Knights: Daredevil',2,2006),
 ('Panini','New X-Men Academia X','um','nxmaxp1{:03}.html','New X-Men: Academia-X',1,2005),
 ('forum','X-Men','um','xmf1{:02}.html','X-Men',1,1992),
 ('forum','Conan el Barbaro - Nueva Edición','tb','conan_1998_planeta-deagostini_-el_barbaro_nueva_edicion-_{}.html','Conan',2,1998),
 ('Panini','El Invencible Iron Man Vol. 2','um','invironmp2{:03}.html','El Invencible Iron Man',2,2011),
 ('forum','X-Factor Vol. II','um','fxf2{:02}.html','X-Factor',2,1996),
 ('Panini','Capitán América, Vol. 7','um','capamp2{:03}.html','Capitán América',7,2005),
 ('Panini','Los 4 Fantásticos Vol. 7','um','n4fp1{:03}.html','Los 4 Fantásticos',7,2008),
 ('forum','Patrulla-X, Vol. 2','um','pxf2{:03}.html','Patrulla-X',2,1996),
 ('forum','La Patrulla X','um','pxf1{:03}.html','La Patrulla-X',1,1985),
 ('forum','Los 4 Fantásticos Vol I','um','4ff1{:03}.html','Los 4 Fantásticos',1,1983),
 ('Planeta DeAgostini','Spawn Vol 1','tb','spawn_1994_planeta-deagostini_{}.html','Spawn',1,1994),
 ('forum','Marvel Héroes','um','mhf1{:03}.html','Marvel Héroes',1,1987),
 ('forum','Conan el Barbaro','um','conanebf1{:03}.html','Conan El Bárbaro',1,1983),
]
def norm(s):
 return re.sub('[^a-z0-9]','',unicodedata.normalize('NFD',str(s or '').lower()))
def publisher(s):
 return 'planetadeagostini' if norm(s) in ('forum','comicsforum','planetadeagostini') else norm(s)
def cache(root,url):
 return Path(root)/hashlib.sha256(url.encode()).hexdigest()
def download(root,urls,workers=4):
 stopped=threading.Event()
 def worker(url):
  if stopped.is_set(): return
  dest=cache(root,url)
  if dest.exists():return
  time.sleep(.35)
  tmp=dest.with_suffix('.tmp')
  run=subprocess.run(['curl','-sS','--max-time','17','--max-filesize','4500000','-w','%{http_code}',url,'-o',str(tmp)],capture_output=True)
  if run.stdout in (b'429',b'403'): stopped.set()
  if run.returncode==0 and run.stdout==b'200' and tmp.stat().st_size>1000:tmp.replace(dest)
  else:tmp.unlink(missing_ok=True)
 Path(root).mkdir(parents=True,exist_ok=True)
 with concurrent.futures.ThreadPoolExecutor(workers) as pool:list(pool.map(worker,dict.fromkeys(urls)))
def split_series(value):
 m=re.search(r'(?i)\bvol(?:umen)?\.?\s*(\d+|[ivx]+)\s*$',value or '')
 if not m:return norm(value),''
 vol=m[1].upper()
 if vol in ROMAN:vol=str(ROMAN.index(vol)+1)
 return norm(value[:m.start()]),vol

def matches(group,rule):
 pub,h,v,stage,year=group
 rp,rh,src,pattern,printed,vol,start=rule
 if stage or publisher(pub)!=publisher(rp) or (year and str(year)!=str(start)):return False
 base,suffix=split_series(h)
 expected,expected_suffix=split_series(rh)
 if base!=expected:
  alias=rule[1]=='Conan el Barbaro - Nueva Edición' and base=='conanelbarbaro' and str(year)=='1998'
  if not alias:return False
 if any(str(i)!=str(vol) for i in (v,suffix) if i):return False
 if expected_suffix and not (v or suffix or year):return False
 return True

def candidates(groups):
 for group,nums in groups:
  pub,h,v,stage,year=group
  for rule in RULES:
   rp,rh,src,pattern,printed,vol,start=rule
   if not matches(group,rule):continue
   for nr in (nums or '').split('|'):
    if not re.fullmatch('[1-9][0-9]{0,3}',nr):continue
    url=(UM if src=='um' else TB)+pattern.format(int(nr))
    yield group,nr,rule,url

def txt(el):
 return ' '.join(el.text_content().split())
def document(root,url):
 data=cache(root,url).read_bytes()
 try: data=data.decode('utf8')
 except UnicodeDecodeError:data=data.decode('cp1252','replace')
 return html.fromstring(data)
# Number, imprint and edition visually checked for the legacy, non-semantic filename.
REVIEWED={('Conan',1998,'55'):('https://www.tebeosfera.com/T3content/img/T3_numeros/0/a/217958067_tcimg_4d7dc60a.jpg','46ed0724ff8590fd12f6e17634aa89d3d7f614fa9223758823ddb869de3bfa10')}
def check(root,nr,rule,url):
 doc=document(root,url)
 _,_,src,_,printed,vol,start=rule
 title=' '.join(doc.xpath('string(//title)').split())
 if src=='um':
  m=re.fullmatch(r'(.+?)\s+vol\.?\s*(\d+)\s+n[º°o.]\s*0*(\d+)\s*[-–]\s*(Forum|Fórum|Panini)',title,re.I)
  if not m or (norm(m[1]),int(m[2]),m[3],publisher(m[4]))!=(norm(printed),vol,nr,publisher(rule[0])):return
  pics=[urljoin(url,v) for v in doc.xpath('//img/@src') if v.lower().startswith('portadas/')]
  image=next((v for v in pics if v.startswith(UM+'portadas/') and Path(v).stem.lower()==Path(url).stem.lower()),None)
 elif src=='tb':
  suffix=' -EL BARBARO NUEVA EDICION-' if printed=='Conan' else ''
  if not title.startswith(f'{printed.upper()} ({start}, PLANETA-DEAGOSTINI){suffix} {nr} - Ficha de número'):return
  stem='conan_el_barbaro' if printed=='Conan' else norm(printed)
  path=doc.xpath('string(//meta[@property="og:image"]/@content)')
  image=path if path.startswith('https://www.tebeosfera.com/T3content/img/T3_numeros/') and re.search(fr'/{stem}_(?:planeta-deagostini_{start}|{start}_planeta-deagostini)_{nr}(?:-s[0-9]+)?[.]jpg$',path.lower()) else None
  if REVIEWED.get((printed,start,nr),(None,))[0]==path:image=path
 else:return
 return doc,image

MV='https://marvex.es/public/comic/es/'
MV_SLUGS={('xman',2):'xman',('xmen',1):'xmen',('lapatrullax',1):'patrullax',('los4fantasticos',1):'los4fantasticos',('patrullax',2):'patrullax',('marvelheroes',1):'marvelheroes'}
def secondary(rule,nr):
 slug=MV_SLUGS.get((norm(rule[4]),rule[5]))
 if slug and rule[0]=='forum':return f'{MV}{slug}/{rule[5]}/{int(nr):03}'

MONTHS='enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split()
ROMAN='I II III IV V VI VII VIII IX X XI XII'.split()
ROLES={'guion':'writer','guionista':'writer','dibujo':'artist','dibujante':'artist',
       'tinta':'inker','entintador':'inker','color':'colorist','colorista':'colorist',
       'rotulacion':'letterer','rotulista':'letterer','traduccion':'translator',
       'traductor':'translator','portada':'cover_artist','portadista':'cover_artist','autor':'unspecified'}
def add(roles,key,value):
 value=' '.join(value.split()).strip(' ,;')
 if not key or not 1<len(value)<180 or re.search(r'[?<>]|https?:|desconocid|sin acreditar|^varios|^anónimo|^sin datos',value,re.I):return
 if value not in roles[key]:roles[key].append(value)
def date(m,y):
 if m in ROMAN:idx=ROMAN.index(m)
 elif m.lower() in MONTHS:idx=MONTHS.index(m.lower())
 else:return ''
 return '%s-%02d'%(y,idx+1)
def universo(doc):
 fields={};roles=defaultdict(list);titles=[]
 for row in doc.xpath('//tr[th]'):
  heads=list(map(txt,row.xpath('./th')))
  if 'Color' in heads and not row.xpath('following-sibling::tr[1]/td'):fields.setdefault('color','Color')
  cells=row.xpath('following-sibling::tr[1]/td')
  if len(heads)==1:
   label=heads[0]
   m=re.fullmatch(r'(\w+) (\d{4})',label)
   if m and date(*m.groups()):fields.setdefault('publicationDate',date(*m.groups()))
   p=re.fullmatch(r'(\d+) [Pp]áginas(?: \+ [Cc]ubiertas)?',label)
   if p:fields.setdefault('pages',p[1])
   if label in ('Grapa','Color'):fields['format' if label=='Grapa' else 'color']=label
   if re.fullmatch(r'"[^"]+"',label) and 'sin título' not in label.lower():titles.append(label[1:-1].strip())
  if len(heads)!=len(cells) or any(norm(k) not in ROLES for k in heads):continue
  for k,cell in zip(heads,cells):
   links=cell.xpath('.//a[contains(@href,"autores/")]')
   names=[txt(x) for x in links] if links and not re.search(r'\w',re.sub('|'.join(re.escape(txt(x)) for x in links),'',txt(cell))) else [txt(cell)]
   for value in names:add(roles,ROLES[norm(k)],value)
 title=' / '.join(dict.fromkeys(titles))
 if 1<len(title)<=350:fields['title']=title
 return fields,roles

def tebeo(doc):
 fields={};roles=defaultdict(list)
 body=txt(doc.xpath('//*[@id="cuerpo2_ficha"]')[0])
 m=re.search(r'·\s*([IVX]+)-(\d{4})\s*·',body)
 if m and date(*m.groups()):fields['publicationDate']=date(*m.groups())
 p=re.search(r'Paginación:\s*(\d+) págs',body)
 if p:fields['pages']=p[1]
 if 'CUADERNO · GRAPA' in body:fields['format']='Grapa'
 if 'COLOR (interior)' in body:fields['color']='Color'
 for span in doc.xpath('//span[@class="tab_subtitulo"]'):
  label=norm(span.text)
  role=next((v for k,v in ROLES.items() if label in (k,k+'s',k+'es')),None)
  for a in span.getparent().xpath('./a[contains(@href,"/autores/")]'):
   full=re.search(r' -([^-].*)-$',a.get('title',''))
   name=full[1] if full else txt(a)
   if name.isupper():name=name.title()
   add(roles,role,name)
 return fields,roles

def supplement(doc,rule,n,fields,roles):
 title=doc.xpath('string(//title)').strip()
 m=re.fullmatch(r'(.+) nº(\d+) \(vol\.(\d+) Series (\d+)\) \((\w+) (\d{4})\) Fórum \(Planeta\), España',title)
 if not m or (norm(m[1]),m[2],int(m[3]),int(m[4]))!=(norm(rule[4]).removeprefix('la'),n,rule[5],rule[6]):return False
 dt=date(m[5],m[6])
 if not dt or dt!=fields.get('publicationDate'):return False
 added=False
 for sec in doc.xpath('//section[contains(@class,"mix cd")]'):
  if sec.xpath('string(.//span[@class="contenido-tipo"])').strip()!='Historia':continue
  for e in sec.xpath('.//li[starts-with(@class,"oficioes-")]'):
   role={'gui':'writer','dib':'artist','lap':'artist','tin':'inker','col':'colorist'}.get(e.get('class').split('-')[-1])
   if role:
    for author in e.xpath('.//a[contains(@href,"/autor/")]'):
     add(roles,role,txt(author));added=True
 return added

def verified_image(root,url):
 if not url:return
 try:
  path=cache(root,url)
  with Image.open(path) as im:
   if im.format not in ('JPEG','WEBP','PNG') or not (220<=im.width<=3500 and 330<=im.height<=5000 and .48<im.width/im.height<.87):return
   im.load()
   return hashlib.sha256(path.read_bytes()).hexdigest()
 except (OSError,ValueError):return

def series_evidence(pending):
 # Adjacency supports a series mapping only. Never extrapolate a cover or credit.
 sequences=defaultdict(set)
 for g,n,_,_,_,url,digest,rule in pending:sequences[tuple(g),rule].add(int(n))
 return {key for key,nums in sequences.items() if any({n+1,n+2}<=nums for n in nums)}

def identify(groups,root,imgs):
 pending=[];counts=Counter();seen=defaultdict(set)
 for g,n,rule,url in candidates(groups):
  try:
   rec=check(root,n,rule,url)
   if not rec:continue
   doc,image=rec
   fields,roles=(universo if rule[2]=='um' else tebeo)(doc)
  except (OSError,IndexError,ValueError):continue
  if int(fields.get('publicationDate','9999')[:4])<rule[6]:continue
  other=secondary(rule,n)
  if other and cache(root,other).exists() and supplement(document(root,other),rule,n,fields,roles):fields['creditSource']=other
  if roles:fields.setdefault('creditSource',url)
  digest=verified_image(imgs,image)
  review=REVIEWED.get((rule[4],rule[6],n))
  if review and review[0]==image and review[1]!=digest:digest=None
  if digest:seen[digest].add(url)
  counts[(tuple(g),n)]+=1
  pending.append((g,n,fields,{k:'; '.join(v) for k,v in roles.items()},image,url,digest,rule))
 confirmed=series_evidence(pending)
 for g,n,f,a,im,url,digest,rule in pending:
  if not (g[2] or g[4] or split_series(g[1])[1]) and (tuple(g),rule) not in confirmed:continue
  if counts[tuple(g),n]!=1:continue
  if rule[1]=='X-Men' and not(g[2] or g[4] or split_series(g[1])[1]):
   numbers={int(row[1]) for row in pending if row[0]==g and row[-1]==rule}
   if numbers!=set(range(1,41)):continue
  # The 1998 series reuses numbers 1–98. Do not assign those by sequence.
  if rule[1]=='Conan el Barbaro' and not(g[2] or g[4] or split_series(g[1])[1]) and int(n)<=98:continue
  if not digest or len(seen[digest])!=1:im=None
  if f or a or im:yield [g,n,f,a,im,url]

def group_for(row):
 return [str(value or '') for value in (row.get('publisher'),row.get('catalogHeader') or row.get('series'),
                                         row.get('volume'),row.get('stage'),row.get('startYear'))]

def group_rows(rows):
 groups=defaultdict(list)
 for row in rows:
  g=tuple(group_for(row))
  if any(matches(g,rule) for rule in RULES):
   groups[g].append(str(row.get('issueNr',row.get('issue',''))))
 return [[list(g),'|'.join(nums)] for g,nums in groups.items()]

def blank(value):
 return value is None or (isinstance(value,str) and not value.strip())

def master_plan(rows,found):
 """Propose bibliographic deltas. Keep all personal fields out of both input keys and output."""
 index=defaultdict(list)
 for row in rows:
  key=tuple(group_for(row)),str(row.get('issueNr',row.get('issue','')))
  index[key].append(row)
 for group,n,fields,roles,image,source in found:
  candidates=index[tuple(group),n]
  if len(candidates)!=1:continue
  row=candidates[0]
  if not row.get('id') or row.get('variant') or row.get('variantOf') or row.get('edition'):continue
  if row.get('publicationDate') not in ('-1','',None) and fields.get('publicationDate'):
   if str(row['publicationDate'])[:7]!=fields['publicationDate']:continue
  if row.get('title') and norm(row['title']) not in {norm(group[1]),norm(fields.get('title'))}:continue
  patch={k:v for k,v in fields.items() if k in ('title','pages','color','format','publicationDate') and blank(row.get(k))}
  if row.get('publicationDate')=='-1' and fields.get('publicationDate'):patch['publicationDate']=fields['publicationDate']
  authors=row.get('authors') or {}
  if not isinstance(authors,dict):continue
  extra={k:v for k,v in roles.items() if k in ROLES.values() and blank(authors.get(k)) and blank(row.get(k))}
  if extra:patch['authors']=extra
  if image and not any(row.get(k) for k in ('coverUrl','coverKey','coverUrls','coverSourceUrl','coverRejectedAt','coverLocked')):patch['coverUrl']=image
  if patch:yield dict(edition=row['id'],source=source,credits=fields.get('creditSource'),missing=patch)

def fetch(groups,root,imgs):
 jobs=list(candidates(groups))
 for src in ('um','tb'):
  urls=[url for g,n,rule,url in jobs if rule[2]==src]
  download(root,urls)
  images=[]
  for g,n,rule,url in jobs:
   if rule[2]!=src or not cache(root,url).exists():continue
   hit=check(root,n,rule,url)
   if hit and hit[1]:images.append(hit[1])
  download(imgs,images)
 download(root,[secondary(rule,n) for g,n,rule,url in jobs if secondary(rule,n)])

if __name__=='__main__':
 import argparse
 cli=argparse.ArgumentParser(description='Preparar datos de ediciones sin escribir en la base de datos')
 cli.add_argument('mode',choices=('private','master-preview'))
 cli.add_argument('input',type=Path)
 cli.add_argument('--cache',type=Path,required=True)
 cli.add_argument('--fetch',action='store_true')
 args=cli.parse_args()
 rows=json.loads(args.input.read_text(encoding='utf8'))
 groups=group_rows(rows) if args.mode=='master-preview' else rows
 root=args.cache/'html';imgs=args.cache/'img'
 if args.fetch:fetch(groups,root,imgs)
 found=identify(groups,root,imgs)
 if args.mode=='master-preview':found=master_plan(rows,found)
 print(json.dumps(list(found),ensure_ascii=False,separators=(',',':')))
