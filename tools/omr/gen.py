import random,sys,os
TYPES={'whole':96,'half':48,'quarter':24,'eighth':12,'16th':6,'32nd':3}
STEP='CDEFGAB'
PAT1=[[('quarter',0)],[('eighth',0)]*2,[('16th',0)]*4,[('eighth',1),('16th',0)],[('16th',0),('eighth',1)],[('eighth',0),('16th',0),('16th',0)],[('16th',0),('16th',0),('eighth',0)],[('16th',0),('eighth',0),('16th',0)],[('32nd',0)]*8,[('eighth',0),('32nd',0),('32nd',0),('32nd',0),('32nd',0)],['T8'],['T8'],['T16']]
def fill(q,R):
    out=[];left=q
    while left>0:
        r=R.random()
        if left>=4 and r<.10: out.append([('whole',0)]);left-=4
        elif left>=3 and r<.15: out.append([('half',1)]);left-=3
        elif left>=2 and r<.30: out.append([('half',0)]);left-=2
        elif left>=2 and r<.36: out+= [[('quarter',1),('eighth',0)]];left-=2
        else: out.append(R.choice(PAT1));left-=1
    return out
def dia(o,s): return o*7+s
def score(R,big=False):
    fif=R.randint(-6,6);beats=R.choice([(4,4),(3,4),(2,4),(4,4),(6,8),(3,8),(2,2),(12,8),(9,8),(5,4)])
    nm=R.randint(10,26);acc=R.choice([.03,.1,.25]);dens=R.choice([0,.3,.6]);v2=R.choice([0,.3,.6]);two=R.random()<.85
    beamit=R.random()<.8
    x=['<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><work><work-title>%s</work-title></work><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">'%R.choice(['Etude No. 3','Allegro','사랑의 노래','Waltz in A','Study 88'])]
    clefs=[R.choice('GGGGF'),R.choice('FFFFG')] if two else [R.choice('GGF')]
    q=beats[0]*4/beats[1]; comp=beats[1]==8
    for m in range(1,nm+1):
        x.append(f'<measure number="{m}">')
        if R.random()<.06 and m>1: x.append('<print new-system="yes"/>')
        a=''
        if m>1 and R.random()<.05: fif=R.randint(-6,6);a+=f'<key><fifths>{fif}</fifths></key>'
        if m>1 and R.random()<.03:
            beats=R.choice([(4,4),(3,4),(2,4)]);comp=False;q=beats[0]*4/beats[1];a+=f'<time><beats>{beats[0]}</beats><beat-type>{beats[1]}</beat-type></time>'
        sy=' symbol="%s"'%('common' if beats==(4,4) else 'cut') if beats in((4,4),(2,2)) and R.random()<.5 else ''
        if m==1: a='<divisions>24</divisions><key><fifths>%d</fifths></key><time%s><beats>%d</beats><beat-type>%d</beat-type></time>'%(fif,sy,*beats)+(f'<staves>2</staves>' if two else '')
        for i in range(len(clefs)):
            if m==1 or R.random()<.04:
                if m>1: clefs[i]='G' if clefs[i]=='F' else 'F'
                a+=f'<clef number="{i+1}"><sign>{clefs[i]}</sign><line>{2 if clefs[i]=="G" else 4}</line></clef>'
        if a: x.append('<attributes>'+a+'</attributes>')
        first=True
        for st in range(len(clefs)):
            vs=[1,2] if R.random()<v2 else [1]
            for v in vs:
                if not first: x.append(f'<backup><duration>{int(q*24)}</duration></backup>')
                first=False
                if R.random()<.06:
                    x.append(f'<note><rest measure="yes"/><duration>{int(q*24)}</duration><voice>{st*4+v}</voice><type>whole</type><staff>{st+1}</staff></note>');continue
                base=dia(4,6) if clefs[st]=='G' else dia(3,1)
                cur=base+R.randint(-3,3)+(3 if v==1 and len(vs)>1 else -3 if len(vs)>1 else 0)
                stem=('up' if v==1 else 'down') if len(vs)>1 else None
                if comp:
                    groups=[]
                    for _ in range(int(beats[0]//3)): groups.append(R.choice([[('eighth',0)]*3,[('quarter',1)],[('quarter',0),('eighth',0)],[('16th',0)]*6,[('eighth',1),('16th',0),('eighth',0)],[('eighth',0),('16th',0),('16th',0),('eighth',0)]]))
                else: groups=fill(int(q),R)
                for g in groups:
                    tup=None
                    if g==['T8']: g=[('eighth',0)]*3;tup=(3,2)
                    elif g==['T16']: g=[('16th',0)]*6;tup=(6,4)
                    rests=[R.random()<.13 for _ in g]
                    lv=[{'eighth':1,'16th':2,'32nd':3}.get(t,0) if not r else 0 for (t,d),r in zip(g,rests)]
                    for i,(t,d) in enumerate(g):
                        dur=TYPES[t]*(1.5 if d else 1)
                        if tup: dur=dur*tup[1]/tup[0]
                        tm=f'<time-modification><actual-notes>{tup[0]}</actual-notes><normal-notes>{tup[1]}</normal-notes></time-modification>' if tup else ''
                        nt=''
                        if tup and i==0: nt+='<tuplet type="start" bracket="%s"/>'%R.choice(['yes','no'])
                        if tup and i==len(g)-1: nt+='<tuplet type="stop"/>'
                        tail=f'<voice>{st*4+v}</voice><type>{t}</type>'+'<dot/>'*d
                        if rests[i]:
                            x.append(f'<note><rest/><duration>{int(dur)}</duration>{tail}{tm}<staff>{st+1}</staff>'+(f'<notations>{nt}</notations>' if nt else '')+'</note>');continue
                        cur+=R.choice([-3,-2,-1,-1,0,1,1,2,3]);cur=max(base-12,min(base+12,cur))
                        if abs(cur-base)>9: cur=base
                        ps=[cur]
                        if R.random()<dens:
                            for _ in range(R.randint(1,3)): ps.append(max(base-13,min(base+13,cur+R.choice([1,2,2,3,4,5,7,-2,-4]))))
                        ps=sorted(set(ps))
                        if R.random()<.03: x.append(f'<note><grace slash="yes"/><pitch><step>{STEP[cur%7]}</step><octave>{cur//7}</octave></pitch><voice>{st*4+v}</voice><type>eighth</type><staff>{st+1}</staff></note>')
                        bm=''
                        if beamit and lv[i]:
                            for k in range(1,lv[i]+1):
                                p=i>0 and lv[i-1]>=k; n=i<len(g)-1 and lv[i+1]>=k
                                p1=i>0 and lv[i-1]>=1; n1=i<len(g)-1 and lv[i+1]>=1
                                if not(p1 or n1): break
                                w='continue' if p and n else 'end' if p else 'begin' if n else 'backward hook' if p1 else 'forward hook'
                                bm+=f'<beam number="{k}">{w}</beam>'
                        if R.random()<.12: nt+='<articulations><%s/></articulations>'%R.choice(['staccato','accent','tenuto','staccato'])
                        if R.random()<.04: nt+='<fermata/>'
                        for j,p in enumerate(ps):
                            al='';ac=''
                            if R.random()<acc:
                                k=R.choice([1,1,-1,-1,0,0,0,2,-2]);al=f'<alter>{k}</alter>' if k else '';ac='<accidental>%s</accidental>'%{1:'sharp',-1:'flat',0:'natural',2:'double-sharp',-2:'flat-flat'}[k]
                            n2=nt if j==0 else ''
                            if R.random()<.05: n2+='<tied type="start"/>';ti='<tie type="start"/>'
                            x.append('<note>'+('<chord/>' if j else '')+f'<pitch><step>{STEP[p%7]}</step>{al}<octave>{p//7}</octave></pitch><duration>{int(dur)}</duration>{tail}{ac}{tm}'+(f'<stem>{stem}</stem>' if stem else '')+f'<staff>{st+1}</staff>'+(bm if j==0 else '')+(f'<notations>{n2}</notations>' if n2 else '')+'</note>')
        if R.random()<.15: x.append('<direction placement="below"><direction-type>%s</direction-type><staff>1</staff></direction>'%R.choice(['<dynamics><f/></dynamics>','<dynamics><mp/></dynamics>','<words>cresc.</words>','<words>a tempo</words>','<wedge type="crescendo"/>','<pedal type="start" sign="yes"/>']))
        if R.random()<.05: x.append('<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>')
        x.append('</measure>')
    x.append('</part></score-partwise>');return ''.join(x)
if __name__=='__main__':
    os.makedirs('xml',exist_ok=True)
    for i in range(int(sys.argv[1])): open(f'xml/r{i:04d}.musicxml','w').write(score(random.Random(i)))
