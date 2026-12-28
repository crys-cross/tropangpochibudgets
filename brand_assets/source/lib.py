import bpy, bmesh, numpy as np, math, os, random
from mathutils import Vector, Euler, Matrix
import openvdb as vdb
import sys
ARGV=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
FINAL='final' in ARGV
Q=1.0 if FINAL else 1.9
LOOK=dict(light='#ffffff',shade=None,rim=None,rimcol=None)
HERE=os.path.dirname(os.path.abspath(__file__))
def lin(c):
    if isinstance(c,str):
        c=c.lstrip('#'); c=[int(c[i:i+2],16)/255 for i in (0,2,4)]
    return tuple((x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4) for x in c[:3])+(1.0,)
V=np.array
# ---------- SDF ----------
def smin(a,b,k=.1):
    h=np.clip(.5+.5*(b-a)/k,0,1); return b*(1-h)+a*h-k*h*(1-h)
def smax(a,b,k=.03): return -smin(-a,-b,k)
def rotm(e): return np.array(Euler([math.radians(x) for x in e]).to_matrix())
def _q(P,c,rot):
    q=P-V(c,dtype=np.float32)
    return q if rot is None else q@rotm(rot).astype(np.float32)
def ell(P,c,r,rot=None):
    q=_q(P,c,rot); r=V(r,dtype=np.float32)
    k0=np.linalg.norm(q/r,axis=-1); k1=np.linalg.norm(q/(r*r),axis=-1)+1e-6
    return k0*(k0-1)/k1
def rbox(P,c,b,rad,rot=None):
    q=np.abs(_q(P,c,rot))-(V(b,dtype=np.float32)-rad)
    return np.linalg.norm(np.maximum(q,0),axis=-1)+np.minimum(q.max(-1),0)-rad
def cap(P,a,b,r1,r2=None):
    r2=r1 if r2 is None else r2
    a=V(a,dtype=np.float32); b=V(b,dtype=np.float32); d=b-a
    t=np.clip(((P-a)@d)/max(d@d,1e-9),0,1)
    return np.linalg.norm(P-a-t[...,None]*d,axis=-1)-(r1+(r2-r1)*t)
def grid(lo,hi,vs):
    ax=[np.arange(lo[i],hi[i],vs,dtype=np.float32) for i in range(3)]
    return np.stack(np.meshgrid(*ax,indexing='ij'),-1)
def sdf_obj(name,f,lo,hi,vs,mat,col=None,outline=None,uvxz=None):
    vs=vs*Q
    P=grid(lo,hi,vs); D=f(P).astype(np.float32)
    g=vdb.FloatGrid(10.0); g.copyFromArray(D)
    pts,tri,quads=g.convertToPolygons(isovalue=0.0)
    pts=pts*vs+V(lo)
    me=bpy.data.meshes.new(name)
    faces=[tuple(map(int,q)) for q in quads]+[tuple(map(int,t)) for t in tri]
    me.from_pydata(pts.tolist(),[],faces); me.update()
    bm=bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
    for _ in range(2): bmesh.ops.smooth_vert(bm,verts=bm.verts,factor=.5,use_axis_x=True,use_axis_y=True,use_axis_z=True)
    bm.to_mesh(me); bm.free()
    return finish(name,me,mat,col,outline,uvxz)
def finish(name,me,mat,col=None,outline=None,uvxz=None,smooth=True):
    n=len(me.vertices); co=np.empty(n*3,dtype=np.float32); me.vertices.foreach_get('co',co); co=co.reshape(-1,3)
    if col is not None:
        c=np.ones((n,4),dtype=np.float32); c[:,:3]=col(co)
        a=me.color_attributes.new('Col','FLOAT_COLOR','POINT'); a.data.foreach_set('color',c.ravel())
    if uvxz is not None:
        x0,x1,z0,z1=uvxz; li=np.empty(len(me.loops),dtype=np.int32); me.loops.foreach_get('vertex_index',li)
        uv=np.stack([(co[li,0]-x0)/(x1-x0),(co[li,2]-z0)/(z1-z0)],-1).astype(np.float32)
        l=me.uv_layers.new(name='face'); l.data.foreach_set('uv',uv.ravel())
    if smooth: me.polygons.foreach_set('use_smooth',np.ones(len(me.polygons),dtype=bool))
    ob=bpy.data.objects.new(name,me); bpy.context.scene.collection.objects.link(ob)
    me.materials.append(mat)
    if outline: add_outline(ob,*outline)
    return ob
_ol={}
def add_outline(ob,color='#3a2030',t=.012):
    if color not in _ol:
        m=bpy.data.materials.new('ol'+color); m.use_nodes=True; nt=m.node_tree; nt.nodes.clear()
        e=nt.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value=lin(color); o=nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(e.outputs[0],o.inputs[0])
        m.use_backface_culling=True; m.use_backface_culling_shadow=True; _ol[color]=m
    ob.data.materials.append(_ol[color])
    s=ob.modifiers.new('ol','SOLIDIFY'); s.thickness=t; s.offset=1; s.use_flip_normals=True; s.use_rim=False
    s.material_offset=len(ob.data.materials)-1
# ---------- materials ----------
def toon(name,base='#ffffff',shade='#b9a0d8',edge=.35,soft=.06,rim=.25,rimcol='#ffffff',spec=0,vcol=False,face=None,emit=0,grad=None,tex=None,pat=()):
    """base * (shade tint in shadow -> white in light), optional rim, specular blob, vertex colour and face decal"""
    shade=LOOK['shade'] or shade; rimcol=LOOK['rimcol'] or rimcol; rim=(LOOK['rim'] if LOOK['rim'] is not None and rim else rim)
    m=bpy.data.materials.new(name); m.use_nodes=True; nt=m.node_tree; N=nt.nodes; L=nt.links; N.clear()
    out=N.new('ShaderNodeOutputMaterial'); em=N.new('ShaderNodeEmission'); L.new(em.outputs[0],out.inputs[0])
    d=N.new('ShaderNodeBsdfDiffuse'); d.inputs[0].default_value=(1,1,1,1)
    s=N.new('ShaderNodeShaderToRGB'); L.new(d.outputs[0],s.inputs[0])
    bw=N.new('ShaderNodeRGBToBW'); L.new(s.outputs[0],bw.inputs[0])
    mr=N.new('ShaderNodeMapRange'); mr.interpolation_type='SMOOTHSTEP'; mr.inputs[1].default_value=edge-soft; mr.inputs[2].default_value=edge+soft
    L.new(bw.outputs[0],mr.inputs[0]); lit=mr.outputs[0]
    tint=N.new('ShaderNodeMix'); tint.data_type='RGBA'; tint.inputs[6].default_value=lin(shade); tint.inputs[7].default_value=lin(LOOK['light']); L.new(lit,tint.inputs[0])
    if vcol:
        a=N.new('ShaderNodeAttribute'); a.attribute_name='Col'; b=a.outputs[0]
    elif tex:
        a=N.new('ShaderNodeTexImage'); a.image=bpy.data.images.load(os.path.join(HERE,tex),check_existing=True); b=a.outputs[0]
    else:
        a=N.new('ShaderNodeRGB'); a.outputs[0].default_value=lin(base); b=a.outputs[0]
    for p in pat: b=_pattern(nt,b,p)
    mul=N.new('ShaderNodeMix'); mul.data_type='RGBA'; mul.blend_type='MULTIPLY'; mul.inputs[0].default_value=1; L.new(b,mul.inputs[6]); L.new(tint.outputs[2],mul.inputs[7]); c=mul.outputs[2]
    if rim:
        lw=N.new('ShaderNodeLayerWeight'); lw.inputs[0].default_value=.35
        r=N.new('ShaderNodeMapRange'); r.interpolation_type='SMOOTHSTEP'; r.inputs[1].default_value=.55; r.inputs[2].default_value=.75; r.inputs[4].default_value=rim; L.new(lw.outputs[1],r.inputs[0])
        k=N.new('ShaderNodeMath'); k.operation='MULTIPLY'; L.new(r.outputs[0],k.inputs[0]); L.new(lit,k.inputs[1])
        x=N.new('ShaderNodeMix'); x.data_type='RGBA'; L.new(k.outputs[0],x.inputs[0]); L.new(c,x.inputs[6]); x.inputs[7].default_value=lin(rimcol); c=x.outputs[2]
    if spec:
        g=N.new('ShaderNodeBsdfAnisotropic'); g.inputs['Roughness'].default_value=.35; g.inputs[0].default_value=(1,1,1,1)
        s2=N.new('ShaderNodeShaderToRGB'); L.new(g.outputs[0],s2.inputs[0]); b2=N.new('ShaderNodeRGBToBW'); L.new(s2.outputs[0],b2.inputs[0])
        r2=N.new('ShaderNodeMapRange'); r2.interpolation_type='SMOOTHSTEP'; r2.inputs[1].default_value=.8; r2.inputs[2].default_value=1.0; r2.inputs[4].default_value=spec; L.new(b2.outputs[0],r2.inputs[0])
        x=N.new('ShaderNodeMix'); x.data_type='RGBA'; L.new(r2.outputs[0],x.inputs[0]); L.new(c,x.inputs[6]); x.inputs[7].default_value=(1,1,1,1); c=x.outputs[2]
    if face:
        t=N.new('ShaderNodeTexImage'); t.image=bpy.data.images.load(os.path.join(HERE,face),check_existing=True); t.extension='CLIP'
        u=N.new('ShaderNodeUVMap'); u.uv_map='face'; L.new(u.outputs[0],t.inputs[0])
        ge=N.new('ShaderNodeTexCoord'); sp=N.new('ShaderNodeSeparateXYZ'); L.new(ge.outputs['Normal'],sp.inputs[0])
        lt=N.new('ShaderNodeMath'); lt.operation='LESS_THAN'; lt.inputs[1].default_value=-.05; L.new(sp.outputs[1],lt.inputs[0])
        k=N.new('ShaderNodeMath'); k.operation='MULTIPLY'; L.new(t.outputs[1],k.inputs[0]); L.new(lt.outputs[0],k.inputs[1])
        x=N.new('ShaderNodeMix'); x.data_type='RGBA'; L.new(k.outputs[0],x.inputs[0]); L.new(c,x.inputs[6]); L.new(t.outputs[0],x.inputs[7]); c=x.outputs[2]
    L.new(c,em.inputs[0]); em.inputs[1].default_value=1+emit
    return m
def _pattern(nt,b,p):
    """crisp per-pixel markings in object space: ellipsoid patch, z stripes or dots"""
    N,L=nt.nodes,nt.links; tc=N.new('ShaderNodeTexCoord'); k=p['k']; mr=N.new('ShaderNodeMapRange'); mr.interpolation_type='SMOOTHSTEP'; amt=p.get('amt',1)
    if k=='ell':
        a=N.new('ShaderNodeVectorMath'); a.operation='SUBTRACT'; a.inputs[1].default_value=p['c']; L.new(tc.outputs['Object'],a.inputs[0]); v=a.outputs[0]
        if p.get('rot'):
            r=N.new('ShaderNodeVectorRotate'); r.rotation_type='EULER_XYZ'; r.invert=True; r.inputs['Rotation'].default_value=[math.radians(x) for x in p['rot']]; L.new(v,r.inputs['Vector']); v=r.outputs[0]
        d=N.new('ShaderNodeVectorMath'); d.operation='DIVIDE'; d.inputs[1].default_value=p['r']; L.new(v,d.inputs[0]); l=N.new('ShaderNodeVectorMath'); l.operation='LENGTH'; L.new(d.outputs[0],l.inputs[0]); val=l.outputs['Value']; s=p.get('soft',.02); lo,hi=1-s,1+s; o0,o1=amt,0
    elif k=='stripe':
        sp=N.new('ShaderNodeSeparateXYZ'); L.new(tc.outputs['Object'],sp.inputs[0]); m=N.new('ShaderNodeMath'); m.operation='PINGPONG'; m.inputs[1].default_value=p['period']; L.new(sp.outputs[2],m.inputs[0]); val=m.outputs[0]; lo,hi=p['period']/2-.002,p['period']/2+.002; o0,o1=0,amt
    else:
        v=N.new('ShaderNodeTexVoronoi'); v.inputs['Scale'].default_value=p['scale']; v.inputs['Randomness'].default_value=.35; L.new(tc.outputs['Object'],v.inputs['Vector']); val=v.outputs['Distance']; lo,hi=p['rad']-.015,p['rad']+.015; o0,o1=amt,0
    mr.inputs[1].default_value=lo; mr.inputs[2].default_value=hi; mr.inputs[3].default_value=o0; mr.inputs[4].default_value=o1; L.new(val,mr.inputs[0])
    x=N.new('ShaderNodeMix'); x.data_type='RGBA'; L.new(mr.outputs[0],x.inputs[0]); L.new(b,x.inputs[6]); x.inputs[7].default_value=lin(p['col']); return x.outputs[2]
def flat(name,color,strength=1,alpha=1):
    m=bpy.data.materials.new(name); m.use_nodes=True; nt=m.node_tree; nt.nodes.clear(); N=nt.nodes
    e=N.new('ShaderNodeEmission'); e.inputs[0].default_value=lin(color); e.inputs[1].default_value=strength; o=N.new('ShaderNodeOutputMaterial')
    if alpha<1:
        t=N.new('ShaderNodeBsdfTransparent'); x=N.new('ShaderNodeMixShader'); x.inputs[0].default_value=alpha; nt.links.new(t.outputs[0],x.inputs[1]); nt.links.new(e.outputs[0],x.inputs[2]); nt.links.new(x.outputs[0],o.inputs[0]); m.surface_render_method='BLENDED'
    else: nt.links.new(e.outputs[0],o.inputs[0])
    return m
def texflat(name,img,alpha=True):
    m=bpy.data.materials.new(name); m.use_nodes=True; nt=m.node_tree; nt.nodes.clear(); N=nt.nodes
    t=N.new('ShaderNodeTexImage'); t.image=bpy.data.images.load(os.path.join(HERE,img),check_existing=True); t.extension='CLIP'
    e=N.new('ShaderNodeEmission'); nt.links.new(t.outputs[0],e.inputs[0]); o=N.new('ShaderNodeOutputMaterial')
    if alpha:
        tr=N.new('ShaderNodeBsdfTransparent'); x=N.new('ShaderNodeMixShader'); nt.links.new(t.outputs[1],x.inputs[0]); nt.links.new(tr.outputs[0],x.inputs[1]); nt.links.new(e.outputs[0],x.inputs[2]); nt.links.new(x.outputs[0],o.inputs[0])
    else: nt.links.new(e.outputs[0],o.inputs[0])
    return m
# ---------- primitives ----------
def _bm(name,fn,mat,loc=(0,0,0),rot=(0,0,0),scale=(1,1,1),bevel=0,outline=None,smooth=False,seg=3):
    me=bpy.data.meshes.new(name); bm=bmesh.new(); fn(bm)
    bmesh.ops.scale(bm,vec=scale,verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(me); bm.free()
    ob=bpy.data.objects.new(name,me); bpy.context.scene.collection.objects.link(ob); me.materials.append(mat)
    ob.location=loc; ob.rotation_euler=[math.radians(r) for r in rot]
    if smooth or bevel: me.polygons.foreach_set('use_smooth',np.ones(len(me.polygons),dtype=bool))
    if bevel:
        b=ob.modifiers.new('b','BEVEL'); b.width=bevel; b.segments=seg; b.limit_method='ANGLE'; b.harden_normals=True
    if outline: add_outline(ob,*outline)
    return ob
def box(name,mat,loc,size,rot=(0,0,0),bevel=.02,outline=None,seg=3):
    return _bm(name,lambda bm:bmesh.ops.create_cube(bm,size=1),mat,loc,rot,size,bevel,outline,seg=seg)
def cyl(name,mat,loc,r,h,rot=(0,0,0),r2=None,bevel=.01,outline=None,n=40):
    return _bm(name,lambda bm:bmesh.ops.create_cone(bm,cap_ends=True,segments=n,radius1=r,radius2=r if r2 is None else r2,depth=h),mat,loc,rot,(1,1,1),bevel,outline)
def sph(name,mat,loc,r,rot=(0,0,0),outline=None,n=40):
    r=(r,)*3 if not hasattr(r,'__len__') else r
    return _bm(name,lambda bm:bmesh.ops.create_uvsphere(bm,u_segments=n,v_segments=n//2,radius=1),mat,loc,rot,r,0,outline,True)
def tor(name,mat,loc,R,r,rot=(0,0,0),scale=(1,1,1),outline=None,n=56,m=14):
    def f(bm):
        rows=[]
        for i in range(n):
            a=2*math.pi*i/n; rows.append([bm.verts.new(((R+r*math.cos(2*math.pi*j/m))*math.cos(a),(R+r*math.cos(2*math.pi*j/m))*math.sin(a),r*math.sin(2*math.pi*j/m))) for j in range(m)])
        for i in range(n):
            for j in range(m): bm.faces.new((rows[i][j],rows[(i+1)%n][j],rows[(i+1)%n][(j+1)%m],rows[i][(j+1)%m]))
    return _bm(name,f,mat,loc,rot,scale,0,outline,True)
def tube(name,mat,pts,r,outline=None,cyclic=False,res=12):
    cu=bpy.data.curves.new(name,'CURVE'); cu.dimensions='3D'; cu.bevel_depth=r; cu.bevel_resolution=4; cu.resolution_u=res
    s=cu.splines.new('NURBS'); s.points.add(len(pts)-1); s.use_endpoint_u=True; s.order_u=min(4,len(pts)); s.use_cyclic_u=cyclic
    for p,q in zip(s.points,pts): p.co=(*q,1)
    o=bpy.data.objects.new(name,cu); bpy.context.scene.collection.objects.link(o)
    dg=bpy.context.evaluated_depsgraph_get(); me=bpy.data.meshes.new_from_object(o.evaluated_get(dg)); bpy.data.objects.remove(o)
    ob=bpy.data.objects.new(name,me); bpy.context.scene.collection.objects.link(ob); me.materials.clear(); me.materials.append(mat)
    me.polygons.foreach_set('use_smooth',np.ones(len(me.polygons),dtype=bool))
    if outline: add_outline(ob,*outline)
    return ob
def quad(name,mat,loc,w,h,rot=(90,0,0)):
    me=bpy.data.meshes.new(name); me.from_pydata([(-w/2,-h/2,0),(w/2,-h/2,0),(w/2,h/2,0),(-w/2,h/2,0)],[],[(0,1,2,3)])
    uv=me.uv_layers.new(name='uv')
    for i,c in enumerate([(0,0),(1,0),(1,1),(0,1)]): uv.data[i].uv=c
    me.materials.append(mat); ob=bpy.data.objects.new(name,me); bpy.context.scene.collection.objects.link(ob); ob.location=loc; ob.rotation_euler=[math.radians(r) for r in rot]; return ob
def group(name,obs,loc=(0,0,0),rot=(0,0,0),scale=1):
    e=bpy.data.objects.new(name,None); bpy.context.scene.collection.objects.link(e)
    for o in obs:
        if o.parent is None: o.parent=e
    e.location=loc; e.rotation_euler=[math.radians(r) for r in rot]; e.scale=(scale,)*3 if not hasattr(scale,'__len__') else scale
    return e
class Track:
    """collects every object made inside the block"""
    def __enter__(s): s.b=set(bpy.data.objects); return s
    def __exit__(s,*a): s.obs=[o for o in bpy.data.objects if o not in s.b]
def cloud(name,mat,loc,puffs,vs=.12,flat_z=None):
    lo=[min(p[0][i]-p[1] for p in puffs)-.4 for i in range(3)]; hi=[max(p[0][i]+p[1] for p in puffs)+.4 for i in range(3)]
    def f(P):
        d=None
        for c,r in puffs:
            e=ell(P,c,(r,r*.9,r)); d=e if d is None else smin(d,e,.12)
        if flat_z is not None: d=smax(d,flat_z-P[...,2],.25)
        return d
    o=sdf_obj(name,f,lo,hi,vs,mat); o.location=loc; return o
def paw_coin(name,loc,r,rot,rimc='#c9d3ee',facec='#eef3ff',paw='#ff5f7a',outline=('#39305e',.012)):
    a=toon(name+'r',rimc,'#8f95cf',spec=.9); b=toon(name+'f',facec,'#b4b8e6',spec=.7); p=toon(name+'p',paw,'#c05aa0',spec=.4)
    with Track() as t:
        cyl(name+'a',a,(0,0,0),r,r*.3,bevel=r*.06,outline=outline); cyl(name+'b',b,(0,0,0),r*.82,r*.34,bevel=r*.03)
        for s in (1,-1):
            z=s*r*.17
            sph('pad',p,(0,-r*.16,z),(r*.3,r*.24,r*.07))
            for x,y in ((-.42,.1),(-.16,.36),(.16,.36),(.42,.1)): sph('toe',p,(x*r,y*r,z),(r*.12,r*.15,r*.06))
    return group(name,t.obs,loc,rot)
# ---------- scene ----------
def reset(w,h,samples=None):
    samples=samples or (64 if FINAL else 10)
    bpy.ops.wm.read_factory_settings(use_empty=True); _ol.clear()
    s=bpy.context.scene; s.render.engine='BLENDER_EEVEE'; s.render.resolution_x=w; s.render.resolution_y=h; s.render.resolution_percentage=100
    s.view_settings.view_transform='Standard'; s.eevee.taa_render_samples=samples; s.render.film_transparent=True
    s.render.image_settings.file_format='PNG'; s.render.image_settings.color_mode='RGBA'
    w=bpy.data.worlds.new('w'); s.world=w; w.use_nodes=True
    for n in w.node_tree.nodes:
        if n.type=='BACKGROUND': n.inputs[0].default_value=(0,0,0,1); n.inputs[1].default_value=0
    return s
def sun(rot=(50,0,-35),e=3.2,angle=2):
    l=bpy.data.lights.new('sun','SUN'); l.energy=e; l.angle=math.radians(angle); o=bpy.data.objects.new('sun',l); bpy.context.scene.collection.objects.link(o); o.rotation_euler=[math.radians(r) for r in rot]; return o
def cam(loc,look,lens=50,name='cam',ortho=None,shift=(0,0)):
    c=bpy.data.cameras.new(name); c.lens=lens; c.sensor_fit='VERTICAL'; c.sensor_height=24; c.clip_end=500; c.shift_x,c.shift_y=shift
    if ortho: c.type='ORTHO'; c.ortho_scale=ortho
    o=bpy.data.objects.new(name,c); bpy.context.scene.collection.objects.link(o); o.location=loc; o.rotation_euler=(Vector(look)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); bpy.context.scene.camera=o; return o
def render(path,w=None,h=None):
    s=bpy.context.scene
    if w: s.render.resolution_x,s.render.resolution_y=w,h
    s.render.filepath=path; bpy.ops.render.render(write_still=True); print('OK',path)

def out(name,w,h,mult):
    k=mult if FINAL else .6
    s=bpy.context.scene; s.render.resolution_x,s.render.resolution_y=int(w*k),int(h*k); s.render.filepath=os.path.join(HERE,name+('' if FINAL else '_draft')+'.png'); bpy.ops.render.render(write_still=True); print('OK',name)
def project(pts,w,h,path):
    import json; from bpy_extras.object_utils import world_to_camera_view as wc
    bpy.context.view_layer.update(); s=bpy.context.scene; s.render.resolution_x,s.render.resolution_y=w,h
    r={k:[round(wc(s,s.camera,Vector(p)).x*w),round((1-wc(s,s.camera,Vector(p)).y)*h)] for k,p in pts.items()}; open(os.path.join(HERE,path),'w').write(json.dumps(r)); print(r)
