import json,glob,os
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.boundsPen import BoundsPen
M={}
def add(c,*cp):
    for k in cp: M[k]=c
for c,k in dict(black=0xE0A4,half=0xE0A3,whole=0xE0A2,sharp=0xE262,flat=0xE260,natural=0xE261,dsharp=0xE263,dflat=0xE264,cclef=0xE05C,rest1=0xE4E3,rest2=0xE4E4,rest4=0xE4E5,rest8=0xE4E6,rest16=0xE4E7,rest32=0xE4E8,flag8u=0xE240,flag8d=0xE241,flag16u=0xE242,flag16d=0xE243,tup3=0xE883,tup6=0xE886,tC=0xE08A,tCut=0xE08B).items(): add(c,k)
add('gclef',0xE050,0xE052,0xE053,0xE07A);add('fclef',0xE062,0xE064,0xE065,0xE07C);add('flag32',0xE244,0xE245);add('dot',0xE4A2,0xE4A3,0xE1E7)
for i in range(10): add(f't{i}',0xE080+i)
out={'map':{f'{k:X}':v for k,v in M.items()},'fonts':{}}
extra=[0xE4A0,0xE4A1,0xE4A4,0xE4A5,0xE4C0,0xE4C1,0xE650,0xE655,0xE520,0xE521,0xE522]
for f in glob.glob('node_modules/@vexflow-fonts/*/*.otf'):
    t=TTFont(f);cm=t.getBestCmap();gs=t.getGlyphSet();u=1000/t['head'].unitsPerEm;d={}
    for k in list(M)+extra:
        if k in cm:
            p=SVGPathPen(gs);gs[cm[k]].draw(p);b=BoundsPen(gs);gs[cm[k]].draw(b)
            if b.bounds and p.getCommands(): d[f'{k:X}']={'d':p.getCommands(),'u':u,'b':[v*u for v in b.bounds]}
    n=os.path.basename(f)[:-4]; out['fonts'][n]=d; print(n,len(d),[k for k in ('E0A4','E262','E050','E4E5','E240','E080') if k not in d])
json.dump(out,open('glyphs.json','w'))
