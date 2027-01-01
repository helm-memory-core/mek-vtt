"""Parse the Weapons & Equipment tables (pdftotext -layout output) into src-data/mech-weapons.json."""
import re, json, sys
pages = open(sys.argv[1], errors='ignore').read().split('\f')
SECT = {'Direct-Fire Ballistic Weapons':'ballistic','Direct-Fire Energy Weapons':'energy','Pulse Weapons':'pulse',
        'Missile WeaponsM':'missile','Missile Weapons':'missile','Artillery Weapons':'artillery','Physical Attack Weapons':'physical','Special':'special'}
out=[]; bad=[]
def num(x):
    x=x.replace('*','').replace('\u2014','').strip()
    if x in ('','OS'): return None
    return float(x) if '.' in x else int(x)
def upper(x):
    x=x.replace('\u2014','').replace('*','').strip()
    return None if not x else int(re.split('[\u2013-]',x)[-1])
for tech,rng in (('IS',(249,250,251)),('Clan',(252,253))):
    sect=None; parent=None
    for pg in rng:
        for line in pages[pg-1].split('\n'):
            s=line.strip()
            if s in SECT: sect=SECT[s]; continue
            f=[c for c in re.split(r' {2,}',s) if c]
            if sect in (None,'physical'): continue
            if len(f)==12:
                name,types,heat,dmg,mn,sh,md,lg,tons,slots,shots,ref=f
            elif len(f)==6 and f[0].startswith('MML'): parent=dict(name=f[0],types=f[1],tons=f[3] if len(f)>5 else f[2],raw=f); continue
            elif len(f)==5 and f[0].startswith('MML'): parent=dict(name=f[0],types=f[1],tons=f[2],slots=f[3]); continue
            elif len(f)==9 and f[0].endswith('ammo') and parent:
                k,_,heat,dmg,mn,sh,md,lg,shots=f
                w=next((o for o in out if o['name']==parent['name']),None)
                if not w:
                    w=dict(name=parent['name'],tech=tech,category='missile',types=['C','M','S'],heat=num(heat),tonnage=num(parent['tons']),slots=num(parent['slots']),modes=[]); out.append(w)
                w['modes'].append(dict(label=k.split()[0],damage=dmg,min=num(mn),short=upper(sh),medium=upper(md),long=upper(lg),shots=num(shots))); continue
            else:
                if len(f)>7: bad.append((pg,f))
                continue
            if name.endswith('Ammo') : bad.append((pg,f)); continue
            w=dict(name=name,tech=tech,category=sect,types=[t.strip() for t in types.replace('*','').split(',') if t.strip() and t.strip()!='\u2014'],
                   heatRaw=heat,damageRaw=dmg,min=num(mn) or 0,short=upper(sh),medium=upper(md),long=upper(lg),tonnage=num(tons),slots=num(slots),shots=num(shots))
            out.append(w)
json.dump(out,open('tools/raw-weapons.json','w'),indent=1,ensure_ascii=False)
print(len(out)); print('unparsed:',*bad,sep='\n ')
