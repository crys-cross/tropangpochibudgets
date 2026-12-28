import sys,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from pochi import *
# make.py <job,job|all> [final]   job = pose-face[@turn]
JOBS=['mascot-idle','mascot-blink','mascot-happy','mascot-worried','sit-idle','sit-blink','avatar-idle','avatar-blink','avatar-happy','avatar-worried']
FACE=dict(idle='smile',blink='blink',happy='joy',worried='worried')
for j in (JOBS if ARGV[0]=='all' else ARGV[0].split(',')):
    j,_,turn=j.partition('@'); r=float(turn or -10); pose,face=j.split('-')
    reset(100,100); sun((44,0,-26),3.3)
    P=pochi(FACE[face],hat='pochi',bag=True,sit=pose=='sit',pose=dict(LH=(-.52,-.27,.60),RH=(.54,-.22,.62)),view=Matrix.Rotation(math.radians(-r),3,'Z')@Vector((0,-13,0)))
    P.rotation_euler[2]=math.radians(r)
    if pose=='avatar': cam((0,-13,1.95),(0,0,1.62),lens=170); px=512
    else: cam((0,-13,2.1),(0,0,1.18),lens=122); px=1024
    out('pochi-'+pose+('' if face=='idle' else '-'+face)+('_t'+turn if turn else ''),px,px,1)
