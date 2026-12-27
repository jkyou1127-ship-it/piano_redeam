import torch,torch.nn as nn,torch.nn.functional as F,json
CL=json.load(open('classes.json'));NC=len(CL)
def cb(i,o,k=3,s=1,d=1): return nn.Sequential(nn.Conv2d(i,o,k,s,k//2*d,dilation=d,bias=False),nn.BatchNorm2d(o),nn.ReLU(True))
class Res(nn.Module):
    def __init__(s,c,d=1): super().__init__();s.f=nn.Sequential(cb(c,c,3,1,d),nn.Conv2d(c,c,3,1,1,bias=False),nn.BatchNorm2d(c))
    def forward(s,x): return F.relu(x+s.f(x))
class Net(nn.Module):
    def __init__(s,a=16,b=32,c=64,d=96):
        super().__init__()
        s.s1=nn.Sequential(cb(1,a,5,2),cb(a,a)); s.s2=nn.Sequential(cb(a,b,3,2),Res(b)); s.s3=nn.Sequential(cb(b,c,3,2),Res(c),Res(c)); s.s4=nn.Sequential(cb(c,d,3,2),Res(d),Res(d,2))
        s.u3=nn.Conv2d(d,c,1);s.r3=Res(c);s.u2=nn.Conv2d(c,b,1);s.r2=Res(b);s.u1=nn.Conv2d(b,a*2,1);s.p1=nn.Conv2d(a,a*2,1);s.r1=cb(a*2,a*2);s.o=nn.Conv2d(a*2,NC+3,1)
        s.o.bias.data[:NC]=-4.6
    def forward(s,x):
        up=lambda t:F.interpolate(t,scale_factor=2.0,mode='nearest')
        x1=s.s1(x);x2=s.s2(x1);x3=s.s3(x2);x4=s.s4(x3)
        y=s.r3(x3+up(s.u3(x4)));y=s.r2(x2+up(s.u2(y)));y=s.r1(s.p1(x1)+up(s.u1(y)));return s.o(y)
