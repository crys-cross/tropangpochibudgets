from lib import *
from mathutils.bvhtree import BVHTree
FUR='#dc9a60'; PAW='#93603f'; MUZ='#9d6845'; LIGHT='#f3c795'; INK='#41202f'
E=lambda c,r,col,rot=None,soft=.02,amt=1:dict(k='ell',c=c,r=r,col=col,rot=rot,soft=soft,amt=amt)
def gold_coin(loc,r,rot):
    a=toon('gr','#e3a436','#c98a6a',spec=.9); b=toon('gf','#fccf5e','#dca072',spec=.6); p=toon('gp','#9a5f1e','#b98a7a',rim=0)
    with Track() as t:
        cyl('ga',a,(0,0,0),r,r*.3,bevel=r*.06,outline=(INK,.009)); cyl('gb',b,(0,0,0),r*.82,r*.34,bevel=r*.03)
        z=r*.17; sph('pad',p,(0,-r*.18,z),(r*.33,r*.26,r*.07))
        for x,y in ((-.45,.1),(-.17,.38),(.17,.38),(.45,.1)): sph('toe',p,(x*r,y*r,z),(r*.13,r*.16,r*.06))
    return group('gcoin',t.obs,loc,rot)
def pochi(face='happy',pose=None,outfit=None,view=(0,-1,0),shade='#ddaeb0',ol=.011,hat='auto',sit=False,bag=None):
    """Capybara after reference/: egg head flowing into the snout, pear body, stubby limbs. Faces -Y, feet on z=0."""
    face=face.replace('face_','').replace('.png','')
    p=dict(LH=(-.50,-.27,.60),RH=(.50,-.27,.60),head=(0,0,0)); p.update(pose or {})
    hat=outfit if hat=='auto' else hat
    OL=(INK,ol); K=dict(shade=shade,edge=.32,soft=.05,rim=.22,rimcol='#ffe9cf'); ink=flat('ink',INK); white=flat('wht','#ffffff')
    with Track() as TH:
        def headf(P):
            d=smin(ell(P,(0,.10,1.45),(.50,.47,.47)),ell(P,(0,.02,1.22),(.555,.47,.335)),.2)     # dome + full cheeks
            d=smin(d,ell(P,(0,-.36,1.27),(.335,.36,.30),(-8,0,0)),.24)                             # snout grows out of the face
            for a,b in () if hat else (((-.04,.06,1.86),(-.10,-.02,1.985)),((.03,.08,1.87),(.03,.02,2.02)),((.09,.12,1.85),(.15,.08,1.965))): d=smin(d,cap(P,a,b,.05,.008),.02)   # crown tuft
            return d
        hm=toon('head',FUR,pat=[E((0,-.66,1.275),(.285,.37,.262),MUZ,(-8,0,0),.016),E((-.385,-.32,1.26),(.085,.2,.05),'#ff8478',soft=.45,amt=.75),E((.385,-.32,1.26),(.085,.2,.05),'#ff8478',soft=.45,amt=.75),E((-.2,-.2,1.80),(.085,.16,.036),'#f8d3a6',(0,-20,0),.06)],**{**K,'edge':.17})
        H=sdf_obj('head',headf,(-.85,-.95,.75),(.85,.75,2.12),.013,hm,None,OL)
        me=H.data; tree=BVHTree.FromPolygons([v.co.copy() for v in me.vertices],[tuple(q.vertices) for q in me.polygons])
        def hit(x,z,off=0):
            h,n,_,_=tree.ray_cast(Vector((x,-3,z)),Vector((0,1,0))); return h+n*off,n
        def line(pts,r,m=ink): 
            q=[]
            for (x0,z0),(x1,z1) in zip(pts,pts[1:]): q+=[tuple(hit(x0+(x1-x0)*t/4,z0+(z1-z0)*t/4,r*.25)[0]) for t in range(4)]
            q.append(tuple(hit(*pts[-1],r*.25)[0])); o=tube('ln',m,q,r)
            for e in (q[0],q[-1]): sph('cap',m,e,r,n=12)
        def bead(x,z,r,m,off=0,tilt=0,depth=.35,front=0):
            h,n=hit(x,z,off); n=(n*(1-front)+Vector((0,-1,0))*front).normalized(); R=n.to_track_quat('-Y','Z').to_euler(); o=sph('bead',m,h,(r[0],min(r)*depth,r[1])); o.rotation_euler=R; o.rotation_euler.rotate_axis('Y',math.radians(tilt)); return o
        def decal(pts,m,off):
            cx=sum(a for a,_ in pts)/len(pts); cz=sum(b for _,b in pts)/len(pts); vs=[tuple(hit(cx,cz,off)[0])]; n=len(pts); fs=[]
            for k in range(1,5):
                for x,z in pts: vs.append(tuple(hit(cx+(x-cx)*k/4,cz+(z-cz)*k/4,off)[0]))
            for i in range(n):
                j=(i+1)%n; fs.append((0,1+i,1+j))
                for k in range(3): a=1+k*n; fs.append((a+i,a+n+i,a+n+j,a+j))
            me=bpy.data.meshes.new('dec'); me.from_pydata(vs,[],fs); me.materials.append(m); o=bpy.data.objects.new('dec',me); bpy.context.scene.collection.objects.link(o)
        # small, round, wide-set eyes
        for s in (-1,1):
            x,z=s*.318,1.475
            if face=='blink': line([(x-.078*math.cos(math.pi*i/12),z+.012-.05*math.sin(math.pi*i/12)) for i in range(13)],.0155)
            elif face=='joy' or (face=='wink' and s==1): line([(x-.082*math.cos(math.pi*i/12),z-.03+.075*math.sin(math.pi*i/12)) for i in range(13)],.016)
            else:
                h,n=hit(x,z); vw=Vector(view).normalized(); d=(vw*.82+n*.18).normalized(); d.z=max(d.z,.05); d.normalize(); seen=n.dot(vw)>.22; R=d.to_track_quat('-Y','Z').to_matrix()
                def disc(cx,cz,rx,rz,m,off,bulge=0):
                    vs=[];fs=[];n_=40;K_=6
                    for k in range(K_+1):
                        for i in range(n_):
                            t=2*math.pi*i/n_; u=k/K_; q=h+R@Vector((cx+rx*u*math.cos(t),0,cz+rz*u*math.sin(t))); g=tree.ray_cast(q+d*.5,-d)[0] or q; vs.append(tuple(g+d*(off+bulge*(1-u*u))))
                    for k in range(K_):
                        for i in range(n_): j=(i+1)%n_; fs.append((k*n_+i,k*n_+j,(k+1)*n_+j,(k+1)*n_+i))
                    me=bpy.data.meshes.new('eye'); me.from_pydata(vs,[],fs); me.materials.append(m); o=bpy.data.objects.new('eye',me); bpy.context.scene.collection.objects.link(o)
                if not seen: continue
                disc(0,0,.084,.092,ink,.005,.012); disc(-.024,.034,.033,.035,white,.022); disc(.030,-.036,.0155,.0165,white,.022)
        if face=='worried':
            for s in (-1,1): line([(s*(.235+.13*t),1.648-.062*t-.02*t*t) for t in (0,.33,.66,1)],.015)
        for s in (-1,1):   # nostrils
            bead(s*.088,1.385,(.036,.0205),ink,tilt=s*24)
        line([(-.052,1.338),(0,1.318),(.052,1.338)],.0115); line([(0,1.318),(0,1.225)],.0115)
        if face in ('open','joy'):
            m=[(-.086,1.222),(-.052,1.206),(0,1.226),(.052,1.206)]+[(.086*math.cos(math.pi*i/14),1.222-.105*math.sin(math.pi*i/14)) for i in range(14)]
            decal(m,flat('mth','#7a2338'),.005); decal([(.046*math.cos(2*math.pi*i/20),1.143+.021*math.sin(2*math.pi*i/20)) for i in range(20)],flat('tng','#ff8a92'),.009); [line([(s*(.052-.052*math.cos(math.pi*i/10)),1.228-.022*math.sin(math.pi*i/10)) for i in range(11)],.0115) for s in (-1,1)]; line([(.086*math.cos(math.pi*i/14),1.222-.105*math.sin(math.pi*i/14)) for i in range(15)],.0095)
        elif face=='worried': line([(-.072+.144*i/12,1.196+.026*math.sin(math.pi*i/12)) for i in range(13)],.0115)
        else:
            for s in (-1,1): line([(s*(.05-.05*math.cos(math.pi*i/10)),1.226-.036*math.sin(math.pi*i/10)) for i in range(11)],.0115)
        for s in (-1,1):
            c=(s*.37,.17,1.835)
            sdf_obj('ear',lambda P:smax(ell(P,c,(.135,.085,.145),(0,s*20,0)),-ell(P,(c[0]+s*.004,c[1]-.095,c[2]+.008),(.086,.07,.094),(0,s*20,0)),.015),(c[0]-.2,-.02,1.62),(c[0]+.2,.32,2.04),.008,toon('ear',FUR,pat=[E((c[0]+s*.004,c[1]-.095,c[2]+.008),(.094,.082,.102),PAW,(0,s*20,0),.03)],**K),None,OL)
        if hat:
            top=tree.ray_cast(Vector((0,-.05,3)),Vector((0,0,-1)))[0]
            rad=lambda P:np.linalg.norm(P[...,:2],axis=-1)
            def ring(P,r0,z0,r1,z1,t):   # surface of revolution of a thick line: brims and bands
                q=np.stack([rad(P)-r0,P[...,2]-z0],-1); d=V((r1-r0,z1-z0),dtype=np.float32); u=np.clip((q@d)/(d@d),0,1); return np.linalg.norm(q-u[...,None]*d,axis=-1)-t
            def drum(P,r0,r1,h,k):       # rounded, tapered crown
                z=P[...,2]; rr=r0+(r1-r0)*np.clip(z/h,0,1); return smax(smax(rad(P)-rr,z-h,k),-.2-z,.01)
            mk=lambda n,f,m:sdf_obj(n,f,(-.45,-.5,-.25),(.45,.45,.36),.0085,m,None,OL)
            T=lambda c,sh,pat=():toon('hat'+c,c,shade=sh,edge=.3,soft=.05,rim=.2,pat=pat)
            with Track() as tf:
                if hat=='tambay':
                    mk('crown',lambda P:drum(P,.262,.212,.215,.055),T('#4b97f5','#8f8fe6'))
                    mk('band',lambda P:smax(np.abs(rad(P)-.262)-.013,np.abs(P[...,2]-.035)-.03,.01),T('#ff5f6d','#c4509c'))
                    mk('brim',lambda P:ring(P,.255,-.012,.352,-.082,.017),T('#4b97f5','#8f8fe6')); mk('edge',lambda P:ring(P,.345,-.078,.356,-.086,.0205),T('#ffffff','#a9b3ec'))
                    c=(0,-.272,.078); tl=(80,0,0)
                if hat=='sailor':
                    mk('crown',lambda P:ell(P,(0,0,.075),(.225,.225,.135)),T('#ffffff','#a9b0ea'))
                    mk('cuff',lambda P:ring(P,.252,-.055,.282,.088,.024),T('#ffffff','#a9b0ea')); mk('stripe',lambda P:ring(P,.2745,.045,.2785,.064,.0265),T('#3f7bee','#7a5ad0'))
                    rb=T('#ff5d5d','#c874b0')
                    for x1,z1 in ((.33,-.20),(.40,-.13)): mk('rib',lambda P:smax(cap(P,(.22,.19,-.0),(x1,.27,z1),.028,.034),np.abs((P[...,1]-.19)-(P[...,0]-.22)*.6)-.012,.008),rb)
                    c=(0,-.296,.03); tl=(97,0,0)
                if hat=='driver':
                    mk('puff',lambda P:smin(ell(P,(0,.03,.075),(.31,.30,.115),(6,0,0)),drum(P,.25,.25,.05,.02),.03),T('#ff4f8b','#a274dc',[dict(k='dots',scale=7.5,rad=.33,col='#ffe0ee')]))
                    nv=T('#43379c','#8a7ad8'); mk('band',lambda P:smax(np.abs(rad(P)-.258)-.016,np.abs(P[...,2]+.022)-.034,.01),nv)
                    mk('visor',lambda P:smax(smax(ell(P,(0,-.20,-.055),(.235,.225,.5)),np.abs(P[...,2]+.030+(-.22-P[...,1])*.38+P[...,0]**2*.5)-.014,.012),P[...,1]+.19,.01),nv)
                    sph('btn',nv,(0,.03,.19),.03,outline=OL); c=(0,-.292,.062); tl=(84,0,0)
                if hat=='pochi':
                    mk('crown',lambda P:drum(P,.262,.212,.215,.055),T('#4fa886','#8fa6c8'))
                    mk('band',lambda P:smax(np.abs(rad(P)-.262)-.013,np.abs(P[...,2]-.035)-.03,.01),T('#24604d','#8fa6c8'))
                    mk('brim',lambda P:ring(P,.255,-.012,.352,-.082,.017),T('#4fa886','#8fa6c8')); mk('edge',lambda P:ring(P,.345,-.078,.356,-.086,.0205),T('#f6f3df','#c9bfa8'))
                    lf=T('#7cc98f','#8fb6b0'); tube('stem',lf,[(0,0,.20),(.005,0,.25),(0,0,.285)],.014,outline=(INK,.009))
                    for sx,ln in ((-1,.075),(1,.095)): sdf_obj('leaf',lambda P:ell(P,(sx*ln*.92,0,.285+ln*.42),(ln,.03,.043),(0,-sx*27,0)),(-.25,-.1,.2),(.25,.1,.45),.006,lf,None,(INK,.009))
                    gold_coin((0,-.275,.085),.124,(80,0,0))
                else: paw_coin('hatcoin',c,.098,tl,outline=(INK,.009))
            group('hat',tf.obs,(0,-.05,top.z-.018),(9,0,0))
    hd=group('headrig',list(TH.obs)); hd.matrix_world=Matrix.Translation((0,0,1.0))@Euler([math.radians(a) for a in p['head']]).to_matrix().to_4x4()@Matrix.Translation((0,0,-1.0))
    with Track() as TB:
        S_={-1:(-.36,-.02,.80),1:(.36,-.02,.80)}; H_={-1:p['LH'],1:p['RH']}
        torso=lambda P:smin(ell(P,(0,.07,.46),(.535,.47,.43)),ell(P,(0,.05,.82),(.40,.35,.32)),.2)
        def arm(P,s):
            a,h=S_[s],V(H_[s]); u=h-V(a); u=u/np.linalg.norm(u); d=smin(cap(P,a,h,.135,.10),ell(P,h,(.112,.108,.112)),.05)
            side=np.cross(u,(0,-1,0)); side=side/(np.linalg.norm(side)+1e-6)
            for t in (-1,0,1): d=smin(d,ell(P,h+u*(.098-.018*abs(t))+side*t*.062,(.041,.044,.041)),.014)
            return d
        def leg(P,s):
            if sit:
                d=smin(cap(P,(s*.27,-.02,.22),(s*.335,-.40,.17),.19,.14),ell(P,(s*.345,-.47,.185),(.165,.12,.18)),.05)
                for t in (-1,0,1): d=smin(d,ell(P,(s*.345+t*.088,-.505,.325-.035*abs(t)),(.050,.052,.048)),.016)
                return smax(d,-P[...,2],.02)
            d=smin(cap(P,(s*.24,.02,.30),(s*.245,-.06,.12),.185,.14),ell(P,(s*.25,-.17,.095),(.152,.215,.1)),.06)
            for t in (-1,0,1): d=smin(d,ell(P,(s*.25+t*.088,-.37+.028*abs(t),.075),(.047,.056,.052)),.014)
            return smax(d,-P[...,2],.02)
        arms=lambda P:np.minimum(arm(P,-1),arm(P,1)); legs=lambda P:np.minimum(leg(P,-1),leg(P,1))
        full=lambda P:smin(smin(torso(P),arms(P),.05),legs(P),.06)
        lo,hi=(-1.0,-.75,-.05),(1.0,.65,1.45)
        pat=[]
        for s in (-1,1):
            u=V(H_[s])-V(S_[s]); u=u/np.linalg.norm(u); pat+=[E(tuple(V(H_[s])+u*.05),(.165,.165,.165),PAW,soft=.03)]; pat+=[E((s*.345,-.56,.18),(.24,.20,.24),PAW,soft=.04),E((s*.345,-.6,.155),(.088,.09,.07),'#ff9a94',soft=.05)]+[E((s*.345+t*.088,-.57,.305-.035*abs(t)),(.030,.06,.030),'#ff9a94',soft=.08) for t in (-1,0,1)] if sit else [E((s*.25,-.25,.04),(.23,.3,.135),PAW,soft=.04)]
        bo=sdf_obj('body',full,lo,hi,.0125,toon('body',FUR,pat=pat,**K),None,OL)
        if not outfit:      # little fur ticks, as in the second reference
            tk=flat('tick','#9a6240')
            bt=BVHTree.FromPolygons([v.co.copy() for v in bo.data.vertices],[tuple(q.vertices) for q in bo.data.polygons])
            for sg in (-1,1):
                for (y0,z0),(y1,z1) in (((.10,.52),(.135,.475)),((.03,.49),(.065,.445))): tube('tk',tk,[tuple(bt.ray_cast(Vector((sg*3,y,z)),Vector((-sg,0,0)))[0]) for y,z in ((y0,z0),((y0+y1)/2,(z0+z1)/2),(y1,z1))],.012)
        def cloth(name,f,col,sh='#b9a0d8',pat=(),vs=.0105): return sdf_obj(name,f,lo,hi,vs,toon(name,col,shade=sh,edge=.32,soft=.05,rim=.2,pat=pat),None,OL)
        def shirt(P,z0=.36,off=.032,sl=.62):
            d=torso(P)-off
            for s in (-1,1):
                a,h=V(S_[s]),V(H_[s]); e=a+(h-a)*sl; u=(e-a)/np.linalg.norm(e-a); c_=smax(cap(P,tuple(a),tuple(e+u*.2),.165,.165),(P-e.astype(np.float32))@u.astype(np.float32),.015); d=smin(d,c_,.05)
            return smax(d,z0-P[...,2],.02)
        if outfit:
            sc={'tambay':'#33479c','sailor':'#2f6fe4','driver':'#43379c'}[outfit]
            cloth('shorts',lambda P:smax(smax(smin(torso(P),legs(P),.06)-.022,P[...,2]-.44,.02),.2-P[...,2],.02),sc,'#8a7ad8')
        if outfit=='tambay': cloth('tee',shirt,'#ffffff','#a9b3ec',[dict(k='stripe',period=.085,col='#4b97f5')])
        if outfit=='sailor':
            cloth('vest',lambda P:smax(torso(P)-.032,.36-P[...,2],.02),'#ffffff','#a9b0ea')
            def scarf(P):
                d=smax(np.abs(torso(P)-.05)-.02,np.abs(P[...,2]-(.86+.22*np.minimum(0,P[...,1]+.05)))-.06,.02)
                k=smin(ell(P,(0,-.40,.70),(.065,.05,.055)),np.minimum(cap(P,(0,-.41,.69),(-.10,-.46,.53),.03,.055),cap(P,(0,-.41,.69),(.10,-.46,.53),.03,.055)),.03); return smin(d,k,.03)
            cloth('scarf',scarf,'#ff5d5d','#c874b0')
        if outfit=='driver':
            cloth('polo',shirt,'#ff4f8b','#a274dc',[dict(k='dots',scale=7.5,rad=.33,col='#ffe0ee')])
            def towel(P):
                d=smax(np.abs(torso(P)-.055)-.026,np.abs(P[...,2]-(.88+.16*np.minimum(0,P[...,1]+.05)))-.06,.02); d=np.maximum(d,np.where(P[...,1]<.02,.2,-1)); e=None
                for s in (-1,1): b=smax(smax(np.abs(torso(P)-.062)-.024,np.abs(P[...,0]-s*(.19+.16*(P[...,2]-.7)))-.072,.02),np.maximum(.50-P[...,2],P[...,2]-1.03)+np.where(P[...,1]>-.05,1,0),.02); e=b if e is None else np.minimum(e,b)
                return smin(d,e,.03)
            t_=cloth('towel',towel,'#ffffff','#b3a8ee',[E((0,-.4,.575),(9,9,.014),'#ff4f6f',soft=.05),E((0,-.4,.615),(9,9,.007),'#ff4f6f',soft=.1)])
        if outfit in ('tambay','sailor'):
            col,d2=('#ff5f6d','#c4509c') if outfit=='tambay' else ('#3f7bee','#7a5ad0'); n=V((-.652,0,-.758)).astype(np.float32); st=toon('strap',col,d2,rim=.2)
            sdf_obj('strap',lambda P:smax(smax(np.abs(torso(P)-.056)-.016,np.abs(P@n+.612)-.030,.01),np.maximum(P[...,2]-1.05,P[...,0]-.36),.01),lo,hi,.011,st,None,OL)
            with Track() as tp:
                box('pouch',st,(0,0,0),(.27,.13,.21),(0,0,0),.05,OL); box('flap',toon('flap','#ffffff','#b9a0d8',rim=0),(0,-.022,.055),(.28,.13,.11),(0,0,0),.045,OL); sph('snap',toon('snap','#ff5f7a','#c05aa0',spec=.6),(0,-.095,.012),.027,outline=(INK,.006))
            group('pouch',tp.obs,(.345,-.36,.40),(0,0,30))
        if bag:
            n=V((-.652,0,-.758)).astype(np.float32); st=toon('strap','#2f7a62','#8fa6c8',rim=.2)
            skin=lambda P:smin(torso(P),arms(P),.05)
            sdf_obj('strap',lambda P:smax(smax(np.abs(torso(P)-.022)-.016,np.abs(P@n+.612)-.032,.01),np.maximum(P[...,2]-1.05,P[...,0]-.36),.01),lo,hi,.011,st,None,OL)
            with Track() as tp:
                box('pouch',toon('pouch','#35806a','#8fa6c8'),(0,0,0),(.37,.15,.28),(0,0,0),.065,OL); box('flap',toon('flap','#6cbd9c','#8fa6c8',rim=0),(0,-.022,.075),(.38,.15,.14),(0,0,0),.052,OL)
                sph('snap',toon('snap','#fccf5e','#dca072',spec=.6),(0,-.106,.006),.042,outline=(INK,.008))
            group('pouch',tp.obs,(.335,-.375,.43 if not sit else .47),(0,0,28))
    return group('Pochi',[hd,group('bodyrig',list(TB.obs))])
