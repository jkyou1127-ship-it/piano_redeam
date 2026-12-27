import os,random
from music21 import corpus
ps=[str(p) for p in corpus.getCorePaths()];random.seed(1);os.makedirs('xml',exist_ok=True)
sel=lambda s:[p for p in ps if f'/corpus/{s}' in p]
L=random.sample(sel('bach'),24)+random.sample(sel('mozart'),8)+random.sample(sel('haydn'),5)+random.sample(sel('beethoven'),8)+sel('schumann_robert')[:7]+random.sample(sel('oneills'),6)+random.sample(sel('ryansM'),12)
n=0
for i,p in enumerate(L):
    try: corpus.parse(p).write('musicxml',f'xml/c{i:03d}.musicxml');n+=1
    except Exception as e: print(p,str(e)[:80])
print(n)
