import sys,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from pochi import *
# 3D pieces for the look image: island, paw-coin moon, icons, meadow
what=ARGV[0]; OL=(INK,.02)
T=lambda c,sh='#8fa6c8',**k:toon('t'+c+str(random.random()),c,shade=sh,**{**dict(edge=.3,soft=.06,rim=.18),**k})
random.seed(5)
def pine(x,y,z,s,c='#3f9a78',ol=True):
    o=(INK,.02*1) if ol else None
    cyl('tr',T('#8a5a3c','#b98a9a'),(x,y,z+.12*s),.07*s,.3*s,outline=o)
    for i,(r,h) in enumerate(((.42,.55),(.34,.5),(.24,.45))): 
        zz=z+(.42+i*.30)*s
        sdf_obj('pn',lambda P:smax(np.linalg.norm(P[...,:2]-V((x,y)),axis=-1)*.78-(zz+h*.62*s-P[...,2])*.48,(zz-h*.3*s)-P[...,2],.09*s),(x-.55*s,y-.55*s,zz-.4*s),(x+.55*s,y+.55*s,zz+.5*s),.03*s,T(c),None,o)
def tuft(x,y,z,s=1,m=None):
    m=m or T('#8fdc9c')
    for a in (-24,4,30): sph('tf',m,(x+math.sin(math.radians(a))*.05*s,y,z+.05*s),(.02*s,.02*s,.075*s),(0,a,0),outline=(INK,.009))
def flower(x,y,z,c='#ffe08a'):
    for i in range(5): a=i*2*math.pi/5; sph('pt',T(c,'#d8a0a0',rim=0),(x+math.cos(a)*.045,y-.02,z+.03+math.sin(a)*.045),(.032,.016,.032))
    sph('pc',T('#fff6dc',rim=0),(x,y-.04,z+.03),.022)
if what=='island':
    reset(100,100); sun((44,0,-26),3.3)
    r=lambda P:np.linalg.norm(P[...,:2]*V((1,1.25)),axis=-1)
    wob=lambda P:.05*np.sin(np.arctan2(P[...,1],P[...,0])*5+1)+.03*np.sin(np.arctan2(P[...,1],P[...,0])*9)
    lo,hi=(-1.9,-1.6,-1.35),(1.9,1.6,.35)
    sdf_obj('rock',lambda P:smax(r(P)-(1.36+wob(P)+.55*P[...,2]-1.25*P[...,2]**2-.06*np.sin(P[...,2]*11+P[...,0]*5)),P[...,2]+.02,.08),lo,hi,.028,T('#9a6443','#b58aa0'),None,OL)
    sdf_obj('grass',lambda P:smax(smax(r(P)-1.55-wob(P),P[...,2]-.12,.14),-(P[...,2]+.17+.07*np.sin(np.arctan2(P[...,1],P[...,0])*14)),.05),lo,hi,.024,T('#5cc08c'),None,OL)
    for x,y in ((-1.2,-.35),(1.12,-.5),(.75,.35),(-.75,-.85),(1.3,.1)): tuft(x,y,.1)
    for x,y,c in ((-1.0,-.62,'#ffe08a'),(.95,-.75,'#ffb3a7'),(1.25,-.25,'#ffe08a')): flower(x,y,.12,c)
    with Track() as t: gold_coin((0,0,0),.2,(78,0,0))
    [o for o in t.obs if o.type=='EMPTY'][0].location=(-1.12,-.1,.28)
    cam((0,-13,3.4),(0,0,-.34),lens=93); out('w-island',1280,720,1)
elif what=='moon':
    reset(100,100); sun((44,0,-26),3.3)
    a=T('#f0c878','#d9a08a',spec=.5); b=T('#fff0c4','#e8c49a',rim=0); p=T('#f1cf86','#e0b0a0',rim=0)
    cyl('a',a,(0,0,0),1,.3,(90,0,0),bevel=.09,outline=(INK,.03)); cyl('b',b,(0,-.03,0),.82,.3,(90,0,0),bevel=.04)
    sph('pad',p,(0,-.17,-.2),(.33,.07,.26)); [sph('toe',p,(x,-.17,z),(.125,.07,.155)) for x,z in ((-.44,.1),(-.17,.36),(.17,.36),(.44,.1))]
    for o in list(bpy.data.objects):
        if o.type=='MESH': o.rotation_euler.rotate_axis('Z',0)
    cam((2.6,-13,1.6),(0,0,0),lens=140); out('w-moon',512,512,1)
elif what=='clouds':
    for i,ps in enumerate(([((-.9,0,0),.42),((-.35,-.1,.22),.58),((.35,0,.12),.5),((.95,0,-.04),.36)],[((-.6,0,0),.4),((0,-.1,.18),.5),((.6,0,0),.38)])):
        reset(100,100); sun((40,0,-30),3.3)
        cloud('c',T('#7fc3ae','#7f9bd0',rim=.3),(0,0,0),ps,.035,-.22); cam((0,-13,.6),(0,0,.1),lens=100); out('w-cloud%d'%i,768,432,1)
elif what=='coin':
    reset(100,100); sun((44,0,-26),3.3); P=gold_coin((0,0,0),1,(84,0,0))
    for o in P.children:
        for m in o.modifiers:
            if m.type=='SOLIDIFY': m.thickness=.075
    P.rotation_euler[2]=math.radians(-14); cam((0,-13,.4),(0,0,0),lens=136); out('i-coin',256,256,1)
elif what=='slot':
    reset(100,100); sun((44,0,-26),3.3); o=(INK,.055)
    box('b',T('#3b9478'),(0,0,-.42),(1.7,.9,.95),(0,0,0),.2,o); box('l',T('#74cda8',rim=0),(0,-.02,.02),(1.8,1.0,.3),(0,0,0),.13,o); box('s',flat('sl','#1f4136'),(0,-.05,.165),(.95,.2,.05),(0,0,0),.02)
    sph('k',T('#fccf5e','#dca072'),(0,-.5,-.36),.14,outline=(INK,.04))
    P=gold_coin((0,-.05,.58),.52,(88,0,0)); [setattr(m,'thickness',.05) for c in P.children for m in c.modifiers if m.type=='SOLIDIFY']
    cam((2.4,-13,4.2),(0,0,.12),lens=128); out('i-slot',256,256,1)
elif what=='scroll':
    reset(100,100); sun((44,0,-26),3.3); o=(INK,.055); pm=T('#fff8e6','#c9bfd8',rim=0)
    box('p',pm,(0,0,0),(1.35,.14,1.6),(0,0,0),.06,o); cyl('r1',T('#f3e3bd','#c9a0a0'),(0,-.06,.86),.17,1.7,(0,90,0),bevel=.05,outline=o); cyl('r2',T('#f3e3bd','#c9a0a0'),(0,-.06,-.86),.17,1.7,(0,90,0),bevel=.05,outline=o)
    for z,w in ((.42,.8),(.12,.8),(-.18,.42)): box('ln',flat('ln','#3f8a70'),(-.40+w/2,-.09,z),(w,.04,.11),(0,0,0),.02)
    P=gold_coin((.52,-.3,-.52),.42,(88,0,0)); [setattr(m,'thickness',.05) for c in P.children for m in c.modifiers if m.type=='SOLIDIFY']
    cam((2.0,-13,2.2),(0,0,0),lens=128); out('i-scroll',256,256,1)
elif what in('meadowd','meadowp'):
    # rolling hills with rounded pines, transparent sky; asymmetric so page content stays clear
    reset(100,100); LOOK['light']='#ffffff'; sun((52,0,38),3.1)
    d=what=='meadowd'; W=11 if d else 4.2
    def hill(y,base,amp,ph,c,sh,k=.55):
        n=120; me=bpy.data.meshes.new('h'); vs=[];fs=[]; rows=16
        h=lambda x:base+amp*(.6*math.sin(x*k+ph)+.4*math.sin(x*k*2.3+ph*1.7))
        for j in range(rows+1):
            a=j/rows*math.pi/2
            for i in range(n+1):
                x=-W*1.5+3*W*i/n; vs.append((x,y-2.2*math.sin(a),h(x)-2.6*(1-math.cos(a))))
        for j in range(rows):
            for i in range(n): q=j*(n+1)+i; fs.append((q,q+n+1,q+n+2,q+1))
        me.from_pydata(vs,[],fs); finish('h',me,T(c,sh,rim=0,edge=.42,soft=.14)); return h
    h1=hill(9,.9,.55,.4,'#256052','#7c93c4'); h2=hill(5,.15,.42,2.3,'#2f7d66','#7c93c4'); h3=hill(1,-.75,.26,4.4,'#46a27d','#7c93c4')
    X=[-9.4,-8.4,-7.6,7.4,8.5,9.5,5.9] if d else [-3.1,-2.4,2.3,3.1]
    for x in X: pine(x*1.18,8.8,h1(x*1.18)-.1,random.uniform(1.0,1.5),'#2b6e5b',False)
    for x in ([-10.3,-9.1,-7.2,8.1,9.7,10.6] if d else [-2.9,2.75,3.3]): pine(x,4.6,h2(x)-.12,random.uniform(1.15,1.6),'#348a6d',False)
    for i in range(26 if d else 10):
        x=random.uniform(-W,W); tuft(x,.2-random.uniform(0,.5),h3(x)-.12,1.6,T('#7fd39a',rim=0))
    for x in ([-7.7,-4.2,5.1,8.8] if d else [-1.5,1.8]): flower(x,-.35,h3(x)-.18,random.choice(['#ffe08a','#ffb3a7']))
    cam((0,-16,1.6),(0,0,.6),lens=36); w,h=(1440,560) if d else (390,480); bpy.context.scene.camera.data.sensor_fit='HORIZONTAL'; bpy.context.scene.camera.data.sensor_width=36; bpy.context.scene.camera.data.lens=36*20/(2*W*.86); out('w-'+what,w,h,2)
