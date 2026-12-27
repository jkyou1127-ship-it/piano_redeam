import torch,torch.nn.functional as F,numpy as np,json,glob,random,time,sys,math,os
from model import *
torch.set_num_threads(3); T0=time.time(); LIM=float(sys.argv[1]); N=192; D0=20
P=[]
for f in sorted(glob.glob('data/*.json')):
    j=json.load(open(f)); P.append((f[:-4]+'raw',j['h'],j['w'],np.array(j['labels'],np.float32)))
bycl={}
for i,p in enumerate(P):
    for k,l in enumerate(p[3]): bycl.setdefault(int(l[0]),[]).append((i,k))
keys=list(bycl); R=random.Random(int(sys.argv[2]) if len(sys.argv)>2 else 0)
yy,xx=np.mgrid[0:N//2,0:N//2].astype(np.float32)
def sample():
    if R.random()<.55: c=R.choice(keys);i,k=R.choice(bycl[c])
    else: i=R.randrange(len(P));k=R.randrange(len(P[i][3]))
    f,h,w,L=P[i]; mm=np.memmap(f,np.uint8,'r',shape=(4,h,w)); cx,cy=L[k,1]+R.uniform(-60,60),L[k,2]+R.uniform(-60,60)
    d=R.uniform(10.8,13.2);s=D0/d;r=math.radians(R.gauss(0,.6));M=int(N*s*.5+20)
    x0,y0=int(cx)-M,int(cy)-M; crop=np.zeros((4,2*M,2*M),np.float32);crop[0]=255
    a,b,c_,e=max(0,y0),min(h,y0+2*M),max(0,x0),min(w,x0+2*M); crop[:,a-y0:b-y0,c_-x0:e-x0]=mm[:,a:b,c_:e]
    t=torch.from_numpy(crop)[None]/255; t[:,0]=1-t[:,0]
    q=R.random()
    if q<.18: t[:,:1]=F.max_pool2d(t[:,:1],3,1,1)*R.uniform(.5,1)+t[:,:1]*0
    elif q<.3: t[:,:1]=.5*t[:,:1]-.5*F.max_pool2d(-t[:,:1],3,1,1)
    t[:,1:]=F.max_pool2d(t[:,1:],3,1,1)
    ca,sa=math.cos(r),math.sin(r); k_=N*s/2/M; th=torch.tensor([[[ca*k_,-sa*k_,0],[sa*k_,ca*k_,0]]],dtype=torch.float32)
    sm=F.avg_pool2d(F.pad(t,(0,1,0,1)),2,1)
    o=F.grid_sample(sm,F.affine_grid(th,(1,4,N,N),align_corners=False),align_corners=False)[0]
    im=o[0].numpy(); seg=F.max_pool2d(o[1:][None],2)[0]
    g=np.random.default_rng(R.randrange(1<<30))
    if R.random()<.45:
        z=torch.from_numpy(im)[None,None]; sg=R.uniform(.4,1.1); kk=torch.exp(-torch.arange(-2,3.)**2/2/sg/sg);kk/=kk.sum(); z=F.conv2d(F.conv2d(z,kk.view(1,1,1,5),padding=(0,2)),kk.view(1,1,5,1),padding=(2,0)); im=z[0,0].numpy()
        im=im*R.uniform(.6,1.15)+R.uniform(0,.12)+(xx.repeat(2,0).repeat(2,1)/N)*R.uniform(-.1,.1)*2+g.normal(0,R.uniform(0,.08),im.shape).astype(np.float32)
        if R.random()<.35: th_=R.uniform(.3,.55); im=np.clip((im-th_)*R.choice([3,8,50])+.5,0,1)
        if R.random()<.3: 
            for _ in range(R.randrange(12)): a1,b1=R.randrange(N-3),R.randrange(N-3); im[a1:a1+R.randint(1,3),b1:b1+R.randint(1,3)]=R.choice([0,1])
    im=np.clip(im,0,1).astype(np.float32)
    dx,dy=L[:,1]-(x0+M),L[:,2]-(y0+M); X=((ca*dx+sa*dy)/s+N/2)/2-.5; Y=((-sa*dx+ca*dy)/s+N/2)/2-.5
    hm=np.zeros((NC,N//2,N//2),np.float32)
    for c,x,y in zip(L[:,0].astype(int),X,Y):
        if -2<x<N/2+2 and -2<y<N/2+2:
            xi,yi=int(round(x)),int(round(y));a,b,c1,d1=max(0,yi-4),yi+5,max(0,xi-4),xi+5
            G=np.exp(-((xx[a:b,c1:d1]-x)**2+(yy[a:b,c1:d1]-y)**2)/(2*1.1**2))
            if 0<=xi<N//2 and 0<=yi<N//2: G=G.copy();G[yi-a,xi-c1]=1
            hm[c,a:b,c1:d1]=np.maximum(hm[c,a:b,c1:d1],G)
    return torch.from_numpy(im)[None],torch.from_numpy(hm),seg
class DS(torch.utils.data.IterableDataset):
    def __iter__(s):
        global R; w=torch.utils.data.get_worker_info(); torch.set_num_threads(1); R=random.Random(time.time_ns()+w.id*99991)
        while True: yield sample()
if __name__=='__main__':
    net=Net(); 
    if os.path.exists('net.pt') and '-r' in sys.argv: net.load_state_dict(torch.load('net.pt'))
    print('params',sum(p.numel() for p in net.parameters()),flush=True)
    dl=iter(torch.utils.data.DataLoader(DS(),12,num_workers=2)); lr=2.5e-3 if '-r' not in sys.argv else 1.2e-3
    op=torch.optim.AdamW(net.parameters(),lr,weight_decay=1e-4); it=0;acc=[]
    while True:
        f=(time.time()-T0)/LIM
        if f>=1: break
        for g in op.param_groups: g['lr']=lr*min(1,it/200+.05)*(.5+.5*math.cos(math.pi*f))+1e-5
        im,hm,seg=next(dl); o=net(im); p=o[:,:NC].float(); s=torch.sigmoid(p); pos=hm>=.999; n=pos.sum().clamp(min=1)
        l=-(torch.where(pos,(1-s)**2*F.logsigmoid(p),(1-hm)**4*s**2*F.logsigmoid(-p))).sum()/n
        ls=F.binary_cross_entropy_with_logits(o[:,NC:],seg,pos_weight=torch.tensor(2.)); (l+ls).backward(); torch.nn.utils.clip_grad_norm_(net.parameters(),5); op.step();op.zero_grad();it+=1;acc.append((l.item(),ls.item()))
        if it%100==0: print(it,int(time.time()-T0),np.mean(acc[-100:],0).round(3),flush=True); torch.save(net.state_dict(),'net.pt')
    torch.save(net.state_dict(),'net.pt');print('done',it)
