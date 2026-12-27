import torch,sys
from model import *
n=Net();n.load_state_dict(torch.load('net.pt'));n.eval()
torch.onnx.export(n,torch.zeros(1,1,512,1024),'omr.onnx',input_names=['x'],output_names=['y'],dynamic_axes={'x':{2:'h',3:'w'},'y':{2:'h',3:'w'}},opset_version=17,dynamo=False)
import onnxruntime as o,numpy as np
x=np.random.rand(1,1,512,1408).astype('f');print(abs(o.InferenceSession('omr.onnx').run(None,{'x':x})[0]-n(torch.tensor(x)).detach().numpy()).max())
