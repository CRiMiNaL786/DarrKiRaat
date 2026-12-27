"""Original stylized Tamasha Mahal reporter. Generate with Blender 4.3+.
blender -b -t 4 --python source/build_mitraman.py -- /absolute/output
No external artwork or model used. Units in metres, front in Blender -Y."""
import bpy, math, os, random, sys
from mathutils import Vector, Quaternion
from math import sin, cos, pi, sqrt, exp
import numpy as np
OUT=os.path.abspath(sys.argv[sys.argv.index('--')+1]) if '--' in sys.argv else os.getcwd()
for sub in ['models','source','previews']:os.makedirs(OUT+'/'+sub,exist_ok=True)
random.seed(14)

def material(name,color,rough=.75,metal=0,weave=0):
    m=bpy.data.materials.new(name);m.diffuse_color=(*color,1);m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF');p.inputs['Base Color'].default_value=(*color,1);p.inputs['Roughness'].default_value=rough;p.inputs['Metallic'].default_value=metal
    if weave:
        n=256; yy,xx=np.mgrid[0:n,0:n]; rng=np.random.default_rng(51)
        grain=1+weave*(.24*rng.normal(size=(n,n))+.24*np.sin(xx*2*pi/5)*np.cos(yy*2*pi/5)+.16*np.sin(xx*.12+yy*.19))
        a=np.ones((n,n,4),np.float32)
        for i,c in enumerate(color):a[:,:,i]=np.clip(c*grain,0,1)
        im=bpy.data.images.new(name+' material',n,n);im.colorspace_settings.name='Linear Rec.709';im.pixels.foreach_set(a.ravel());im.pack()
        tex=m.node_tree.nodes.new('ShaderNodeTexImage');tex.image=im;m.node_tree.links.new(tex.outputs['Color'],p.inputs['Base Color'])
    return m

def fibre_material(name,color):
    m=material(name,color,.87)
    n=256; yy,xx=np.mgrid[0:n,0:n];rng=np.random.default_rng(12)
    u=xx+2.2*np.sin(yy*.024)+1.6*np.cos(yy*.046+xx*.02)
    flow=.11*np.sin(u*1.35)+.064*np.sin(u*.61)+.040*np.sin(u*2.6)+.035*rng.normal(size=(n,n))
    a=np.ones((n,n,4),np.float32)
    for i,c in enumerate(color):a[:,:,i]=np.clip(c*(1+flow),0,1)
    im=bpy.data.images.new(name+' fine fibres',n,n);im.colorspace_settings.name='Linear Rec.709';im.pixels.foreach_set(a.ravel());im.pack()
    tex=m.node_tree.nodes.new('ShaderNodeTexImage');tex.image=im
    m.node_tree.links.new(tex.outputs['Color'],m.node_tree.nodes.get('Principled BSDF').inputs['Base Color'])
    return m

def setup():
    bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)

def rig_make():
    global rig,parts,DEFS
    arm=bpy.data.armatures.new('MahalCharacterSkeleton');rig=bpy.data.objects.new('AmaanRig',arm);bpy.context.collection.objects.link(rig);bpy.context.view_layer.objects.active=rig;rig.select_set(True);bpy.ops.object.mode_set(mode='EDIT')
    DEFS={'hips':((0,0,.65),(0,0,.78),None),'spine':((0,0,.78),(0,0,.98),'hips'),'chest':((0,0,.98),(0,0,1.20),'spine'),
      'neck':((0,0,1.20),(0,0,1.29),'chest'),'head':((0,0,1.28),(0,0,1.65),'neck'),
      'jaw':((0,-.015,1.405),(0,-.015,1.52),'head'),
      'eye.L':((-.080,-.145,1.558),(-.080,-.145,1.61),'head'),
      'eye.R':((.080,-.145,1.558),(.080,-.145,1.61),'head')}
    for s,k in [(-1,'L'),(1,'R')]:
        DEFS.update({'upperArm.'+k:((s*.231,0,1.165),(s*.310,0,.925),'chest'),
        'forearm.'+k:((s*.310,0,.925),(s*.345,-.014,.735),'upperArm.'+k),
        'hand.'+k:((s*.345,-.014,.735),(s*.351,-.02,.62),'forearm.'+k),
        'thigh.'+k:((s*.115,0,.67),(s*.117,0,.365),'hips'),
        'shin.'+k:((s*.117,0,.365),(s*.119,0,.105),'thigh.'+k),
        'foot.'+k:((s*.119,0,.105),(s*.119,-.145,.045),'shin.'+k)})
    for name,(a,b,parent) in DEFS.items():
        bone=arm.edit_bones.new(name);bone.head=a;bone.tail=b
        if parent:bone.parent=arm.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT');parts=[]

def bind(obj,fn):
    obj.parent=rig;mod=obj.modifiers.new('Skin','ARMATURE');mod.object=rig;groups={}
    for v in obj.data.vertices:
        for b,w in fn(obj.matrix_local@v.co).items():
            if w<.0001:continue
            if b not in groups:groups[b]=obj.vertex_groups.new(name=b)
            groups[b].add([v.index],w,'REPLACE')
    parts.append(obj);return obj

def rigid(b):return lambda p:{b:1}
def blend(a,b,z,lo,hi):
    t=max(0,min(1,(z-lo)/(hi-lo)));t=t*t*(3-2*t);return {a:1-t,b:t}
def torso_w(p):return blend('hips','spine',p.z,.73,.89) if p.z<.93 else blend('spine','chest',p.z,.93,1.13)
def mesh(name,verts,faces,mat,weights,uv=None):
    me=bpy.data.meshes.new(name);me.from_pydata(verts,[],faces);me.update();ob=bpy.data.objects.new(name,me);bpy.context.collection.objects.link(ob);ob.data.materials.append(mat)
    for poly in me.polygons:poly.use_smooth=True
    if uv:
        layer=me.uv_layers.new(name='UVMap')
        for poly in me.polygons:
            for li in poly.loop_indices:layer.data[li].uv=uv[me.loops[li].vertex_index]
    return bind(ob,weights)
def loft(name,rings,mat,weights,n=40,fold=0):
    v=[];uv=[]
    for j,(z,x,y,rx,ry) in enumerate(rings):
        for i in range(n):
            a=2*pi*i/n;f=1+fold*(sin(5*a+j*.8)+.45*cos(9*a-j*.9));v.append((x+rx*cos(a)*f,y+ry*sin(a)*f,z));uv.append((i/n,j/max(1,len(rings)-1)))
    f=[]
    for j in range(len(rings)-1):
        for i in range(n):a=j*n+i;b=j*n+(i+1)%n;f.append((a,b,b+n,a+n))
    f.extend([tuple(range(n-1,-1,-1)),tuple((len(rings)-1)*n+i for i in range(n))])
    return mesh(name,v,f,mat,weights,uv)
def ell(name,loc,scale,mat,bone,seg=24,rings=16,rot=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg,ring_count=rings,location=loc);o=bpy.context.object;o.name=name;o.scale=scale
    if rot:o.rotation_euler=rot
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True);o.data.materials.append(mat)
    for p in o.data.polygons:p.use_smooth=True
    return bind(o,rigid(bone))
def strand(name,points,radius,mat,bone,res=2,taper=False):
    c=bpy.data.curves.new(name,'CURVE');c.dimensions='3D';c.resolution_u=8;c.bevel_depth=radius;c.bevel_resolution=res
    sp=c.splines.new('BEZIER');sp.bezier_points.add(len(points)-1)
    for i,(p,co) in enumerate(zip(sp.bezier_points,points)):
        p.co=co;p.handle_left_type='AUTO';p.handle_right_type='AUTO'
        if taper:p.radius=.48 if i in (0,len(points)-1) else 1
    o=bpy.data.objects.new(name,c);bpy.context.collection.objects.link(o);o.data.materials.append(mat);bpy.ops.object.select_all(action='DESELECT');o.select_set(True);bpy.context.view_layer.objects.active=o;bpy.ops.object.convert(target='MESH');return bind(o,rigid(bone))

def build():
    setup();rig_make()
    skin=material('Warm terracotta skin',(.52,.245,.133),.77,0,.14)
    cheek=material('Warm ear and eyelids',(.46,.211,.113),.8)
    lip=material('Subdued lips',(.34,.148,.089),.70)
    mouth=material('Mouth interior',(.035,.009,.011),.88)
    teeth=material('Ivory teeth',(.72,.65,.51),.58)
    white=material('Eye whites',(.82,.76,.64),.4)
    iris=material('Hazel iris',(.095,.048,.022),.43)
    pupil=material('Dark pupils',(.009,.006,.004),.32)
    hair=fibre_material('Dark espresso hair',(.044,.032,.023))
    beard=fibre_material('Short dark beard',(.062,.039,.027))
    strands=material('Pale silver accents',(.79,.78,.70),.8)
    shadowhair=material('Grey hair seams',(.34,.34,.31),.83)
    cream=material('Ivory woven kurta',(.79,.79,.73),.88,0,.31)
    ivory=material('Pale trousers',(.16,.18,.13),.88,0,.26)
    blue=material('Midnight indigo Nehru vest',(.83,.83,.77),.75,0,.58)
    seam=material('Indigo piping',(.49,.49,.43),.77)
    maroon=material('Maroon pocket square',(.25,.035,.05),.78,0,.24)
    gold=material('Antique bronze frames & buttons',(.38,.27,.117),.44,.58)
    shoes=material('Polished oxblood leather',(.045,.041,.034),.54,0,.28)
    sole=material('Shoe rubber',(.025,.022,.019),.77)
    # Tailored reporter shirt, tucked at the waist, with a dark belt and ID.
    loft('Trouser waist',[(.635,0,0,.175,.108),(.69,0,0,.188,.114),(.745,0,0,.180,.111)],ivory,rigid('hips'),fold=.018)
    loft('Tailored cotton shirt',[(.728,0,0,.179,.112),(.78,0,0,.181,.114),(.86,0,-.003,.183,.119),(.94,0,-.007,.197,.129),(1.03,0,0,.209,.137),(1.10,0,0,.220,.127),(1.165,0,0,.219,.106),(1.205,0,0,.161,.087),(1.235,0,0,.081,.071)],blue,torso_w,n=56,fold=.018)
    loft('Leather belt',[(.704,0,0,.202,.128),(.742,0,0,.196,.125)],shoes,rigid('hips'),n=48)
    ell('Belt buckle',(0,-.131,.724),(.035,.010,.019),gold,'hips',20,12)
    for s in [-1,1]:
        mesh('Folded pointed shirt collar',[(s*.010,-.087,1.235),(s*.073,-.055,1.244),(s*.100,-.100,1.183),(s*.031,-.122,1.174)],[(0,1,2,3)],cream,rigid('chest'))
    for z,y in [(1.18,-.11),(1.10,-.134),(1.01,-.138),(.93,-.138),(.85,-.125),(.77,-.119)]:
        ell('Small shirt button',(0,y-.004,z),(.007,.003,.007),seam,'chest' if z>1 else 'spine' if z>.9 else 'hips',16,10)
    mesh('Reporter breast pocket',[(-.155,-.091,1.082),(-.058,-.132,1.082),(-.058,-.137,.987),(-.145,-.105,.987)],[(0,1,2,3)],cream,rigid('chest'))
    mesh('Press ID',[(-.144,-.113,1.065),(-.068,-.139,1.065),(-.068,-.140,1.022),(-.144,-.118,1.022)],[(0,1,2,3)],shoes,rigid('chest'))
    for z in [1.034,1.045,1.056]:
        strand('ID pale printed line',[(-.131,-.124,z),(-.086,-.138,z)],.0025,cream,'chest',1)
    # Rounded calves, smooth knee skinning and separate boots.
    for s,k in [(-1,'L'),(1,'R')]:
        thigh='thigh.'+k;shin='shin.'+k;foot='foot.'+k
        loft('Pajama leg '+k,[(.085,s*.119,0,.064,.065),(.13,s*.119,0,.068,.070),(.22,s*.119,0,.071,.076),(.32,s*.118,0,.071,.076),(.40,s*.117,0,.075,.081),(.52,s*.115,0,.080,.084),(.66,s*.115,0,.074,.086),(.71,s*.114,0,.064,.083)],ivory,lambda p,thigh=thigh,shin=shin:blend(thigh,'hips',p.z,.63,.715) if p.z>.63 else blend(shin,thigh,p.z,.31,.42),n=32,fold=.027)
        loft('Boot rubber sole '+k,[(.012,s*.119,-.052,.083,.127),(.037,s*.119,-.052,.088,.132),(.055,s*.119,-.052,.083,.127)],sole,rigid(foot),n=32)
        loft('Curved slip-on '+k,[(.05,s*.119,-.054,.083,.124),(.075,s*.119,-.058,.082,.122),(.1,s*.119,-.039,.073,.1),(.139,s*.119,.006,.064,.067),(.16,s*.119,.009,.059,.059)],shoes,rigid(foot),n=36)
        strand('Shoe welt',[(s*.119-.075,-.062,.069),(s*.119-.053,-.14,.068),(s*.119,-.179,.064),(s*.119+.053,-.14,.068),(s*.119+.075,-.062,.069)],.0045,sole,foot)
        upper='upperArm.'+k;fore='forearm.'+k;hand='hand.'+k
        loft('Rolled shirt sleeve '+k,[(.943,s*.304,0,.064,.064),(.975,s*.296,0,.071,.072),(1.04,s*.273,0,.076,.078),(1.12,s*.247,0,.084,.080),(1.167,s*.227,0,.08,.071),(1.192,s*.204,0,.049,.052)],cream,rigid(upper),n=36,fold=.02)
        loft('Rolled sleeve '+k,[(.96,s*.301,0,.067,.067),(.985,s*.292,0,.071,.071)],cream,rigid(upper),n=32)
        loft('Bare arm '+k,[(.722,s*.346,-.012,.032,.037),(.77,s*.339,-.009,.042,.045),(.84,s*.326,0,.054,.055),(.90,s*.315,0,.060,.058),(.95,s*.306,0,.058,.056),(.991,s*.29,0,.060,.058)],skin,lambda p,upper=upper,fore=fore:blend(fore,upper,p.z,.88,.98),n=30)
        ell('Palm '+k,(s*.347,-.014,.695),(.043,.031,.054),skin,hand)
        for j in range(4):
            x=s*(.318+j*.019);z=.651-(.012 if j in (1,2) else 0)
            ell('Finger',(x,-.020,z),(.010,.014,.033),skin,hand,16,10,rot=(.11,0,s*.035))
        ell('Thumb',(s*.307,-.036,.693),(.015,.017,.034),skin,hand,18,12,rot=(0,s*.55,.10))
    loft('Neck',[(1.19,0,.006,.079,.067),(1.24,0,0,.066,.062),(1.29,0,0,.077,.070),(1.32,0,0,.084,.076)],skin,rigid('neck'),n=32)

    # Original sculpt: a wide forehead, asymmetric cheekbones, softly tapered jaw.
    faceProfile=[(1.283,0,.012,.045,.061),(1.30,0,.003,.09,.09),(1.33,0,0,.132,.119),
      (1.365,0,.003,.163,.145),(1.405,0,.005,.185,.162),(1.45,0,.004,.199,.172),
      (1.50,0,.004,.204,.175),(1.55,0,.006,.204,.169),(1.60,0,.009,.194,.16),
      (1.65,0,.014,.185,.146),(1.70,0,.021,.173,.132),(1.74,0,.027,.146,.114),
      (1.78,0,.03,.105,.084),(1.80,0,.03,.040,.038)]
    loft('Smooth facial sculpt',faceProfile,skin,lambda p:blend('jaw','head',p.z,1.31,1.42),n=64)
    # Ear, brow ridge and eye sockets. Subtle stylization, no copied facial mesh.
    for s,k in [(-1,'L'),(1,'R')]:
        ell('Outer ear',(s*.199,.004,1.507),(.036,.027,.065),skin,'head',28,18,rot=(.02,0,-s*.11))
        ell('Ear concha',(s*.219,-.016,1.507),(.018,.012,.042),cheek,'head',20,12)
        ell('Ear tragus',(s*.203,-.023,1.493),(.012,.009,.019),skin,'head')
        ell('Eye socket rim',(s*.080,-.151,1.558),(.050,.013,.023),skin,'head',32,16)
        ell('Eye white',(s*.080,-.161,1.558),(.044,.017,.022),white,'eye.'+k,32,16)
        ell('Hazel iris',(s*.080,-.181,1.558),(.017,.0065,.019),iris,'eye.'+k)
        ell('Pupil',(s*.080,-.186,1.558),(.009,.003,.010),pupil,'eye.'+k,20,12)
        ell('Eye glint',(s*.080-.006,-.189,1.566),(.0035,.0016,.0035),white,'eye.'+k,12,8)
        strand('Upper lid',[(s*.037,-.161,1.56),(s*.06,-.178,1.576),(s*.10,-.177,1.574),(s*.125,-.153,1.558)],.0032,skin,'head')
        strand('Dark eyebrow',[(s*.038,-.163,1.607),(s*.068,-.169,1.624),(s*.104,-.159,1.619),(s*.135,-.143,1.604)],.0078,hair,'head',3,True)
    ell('Nose bridge',(0,-.169,1.527),(.031,.034,.061),skin,'head',32,20)
    ell('Sculpted nose tip',(0,-.211,1.484),(.046,.039,.034),skin,'head',36,22)
    for s in [-1,1]:
        ell('Nose alar',(s*.039,-.197,1.469),(.025,.023,.020),skin,'head',24,16)
        ell('Nostril',(s*.033,-.215,1.454),(.012,.007,.007),cheek,'head',18,12)
    # Sculpt a continuous fitted beard shell that follows and covers the
    # cheeks and chin, with an exposed mouth opening and integrated sideburns.
    def profile(rings,z):
        for i in range(1,len(rings)):
            if z<=rings[i][0]:
                low,high=rings[i-1],rings[i];u=max(0,min(1,(z-low[0])/(high[0]-low[0])))
                return [low[j]+(high[j]-low[j])*u for j in range(1,5)]
        return rings[-1][1:]
    beardProfile=[(1.247,0,-.012,.022,.069),(1.268,0,-.006,.075,.095)]+faceProfile
    n=70;steps=22;v=[];uv=[];faces=[]
    for j in range(steps+1):
        t=j/steps
        for i in range(n+1):
            a=-pi-.08+(pi+.16)*i/n;front=max(0,-sin(a));side=abs(cos(a))
            top=1.352+.185*side**2.8
            bottom=1.305+.048*side**1.35
            z=bottom+(top-bottom)*t
            cx,cy,rx,ry=profile(beardProfile,z)
            thickness=.002+.009*sin(pi*t)+.003*(1-t)
            u=1+.004*cos(a*29+j*.17)+.005*sin(a*15+j*.13)
            x=(rx+thickness)*cos(a)*u
            y=cy+(ry+thickness+.009*front)*sin(a)*u
            v.append((x,y,z));uv.append((i/n,t))
    for j in range(steps):
        for i in range(n):
            a=j*(n+1)+i;faces.append((a,a+1,a+n+2,a+n+1))
    def beardw(p):return blend('jaw','head',p.z,1.32,1.465)
    mesh('Trimmed reporter beard',v,faces,beard,beardw,uv)
    # Mouth and moustache. The cavity remains fixed while the lower lip / beard
    # follows the weighted jaw joint. Animation does not need a copied likeness.
    ell('Mouth opening',(0,-.171,1.385),(.076,.018,.018),mouth,'head',36,18)
    ell('Upper teeth',(0,-.182,1.389),(.047,.005,.005),teeth,'head',24,12)
    strand('Upper lip contour',[(-.071,-.174,1.393),(-.036,-.192,1.398),(0,-.194,1.393),(.036,-.192,1.398),(.071,-.174,1.393)],.0055,lip,'head',3,True)
    strand('Lower lip contour',[(-.067,-.175,1.391),(-.035,-.189,1.384),(0,-.191,1.380),(.035,-.189,1.384),(.067,-.175,1.391)],.006,lip,'jaw',3,True)
    for s in [-1,1]:
        strand('Trimmed moustache',[(s*.007,-.198,1.434),(s*.031,-.205,1.426),(s*.060,-.195,1.416),(s*.069,-.178,1.406)],.009,hair,'head',3,True)
    # Single sculpted hair cap with a softly swept asymmetric hairline: no
    # detached locks, no spike geometry, and no abrupt helmet-like forehead seam.
    crown=[(1.51,0,.016,.205,.177),(1.56,0,.014,.215,.183),
      (1.61,0,.014,.209,.173),(1.66,-.004,.017,.203,.165),(1.71,-.008,.016,.197,.163),
      (1.755,-.018,.013,.178,.151),(1.795,-.024,.020,.143,.116),(1.826,-.023,.032,.094,.078),
      (1.845,-.012,.036,.041,.045),(1.855,0,.036,.006,.008)]
    n=96;steps=34;v=[];uv=[];faces=[]
    for j in range(steps+1):
        t=j/steps
        for i in range(n):
            a=2*pi*i/n;front=max(0,-sin(a));side=abs(cos(a));back=max(0,sin(a))
            line=1.592+.080*front**2-.060*back+.018*sin(a*2+.6)
            z=line+(1.855-line)*t
            cx,cy,rx,ry=profile(crown,z)
            sx,sy,srx,sry=profile(faceProfile,z)
            blendIn=max(0,min(1,t/.18));blendIn=blendIn*blendIn*(3-2*blendIn)
            cx=sx+(cx-sx)*blendIn;cy=sy+(cy-sy)*blendIn
            rx=srx+.002+(rx-srx-.002)*blendIn;ry=sry+.002+(ry-sry-.002)*blendIn
            wave=(.0024*sin(a*23+t*3.3)+.0012*cos(a*47-t*2.0))*blendIn
            quiff=.026*front*(sin(pi*t)**1.7)*(.6+.4*cos(a+1.7))
            v.append((cx+(rx+wave)*cos(a),cy+(ry+wave+quiff)*sin(a),z+.018*front*sin(pi*t)**2));uv.append((i/n,t))
    for j in range(steps):
        for i in range(n):
            a=j*n+i;b=j*n+(i+1)%n;faces.append((a,b,b+n,a+n))
    faces.append(tuple(steps*n+i for i in range(n)))
    mesh('Short swept dark hair',v,faces,hair,rigid('head'),uv)
    # Wristwatch and camera in the reporter's hands.
    for s,k in [(-1,'L'),(1,'R')]:
        loft('Wrist strap '+k,[(.727,s*.345,-.012,.035,.041),(.750,s*.342,-.012,.038,.043)],shoes,rigid('forearm.'+k),n=24)
    ell('Watch face',(-.343,-.055,.740),(.027,.008,.027),gold,'forearm.L',20,12)
    ell('Watch dial',(-.343,-.063,.740),(.019,.004,.019),seam,'forearm.L',20,12)
    cx,cy,cz=.348,-.048,.674
    dx,dy,dz=.052,.027,.032
    verts=[(cx+x*dx,cy+y*dy,cz+z*dz) for x,y,z in [(-1,-1,-1),(1,-1,-1),(1,1,-1),(-1,1,-1),(-1,-1,1),(1,-1,1),(1,1,1),(-1,1,1)]]
    mesh('Compact press camera',verts,[(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],shoes,rigid('hand.R'))
    ell('Lens barrel',(cx,cy-.029,cz),(.026,.020,.026),seam,'hand.R',24,16)
    ell('Lens glass',(cx,cy-.045,cz),(.019,.008,.019),gold,'hand.R',24,16)
    # Smoothly cut dark hair and youthful head proportions using the same rig.
    def shrink_head(v):
        t=max(0,min(1,(v.z-1.25)/.08))
        v.x*=1-.10*t;v.y*=1-.09*t;v.z=1.25+(v.z-1.25)*(1-.11*t) if v.z>1.25 else v.z
    for ob in parts:
        for v in ob.data.vertices:shrink_head(v.co)
    bpy.ops.object.select_all(action='DESELECT');rig.select_set(True);bpy.context.view_layer.objects.active=rig
    bpy.ops.object.mode_set(mode='EDIT')
    for n in ['head','jaw','eye.L','eye.R']:
        bone=rig.data.edit_bones[n];a=bone.head.copy();b=bone.tail.copy();shrink_head(a);shrink_head(b);bone.head=a;bone.tail=b
    bpy.ops.object.mode_set(mode='OBJECT')
    # Join all parts as one skinned mesh; glTF uses shared material primitives.
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts:o.select_set(True)
    bpy.context.view_layer.objects.active=parts[0];bpy.ops.object.join();body=bpy.context.object;body.name='Amaan_Character'
    return body

def rot(bone,xyz):
    pb=rig.pose.bones[bone];q=pb.bone.matrix_local.to_quaternion()
    rx=Quaternion((1,0,0),xyz[0]);ry=Quaternion((0,1,0),xyz[1]);rz=Quaternion((0,0,1),xyz[2])
    pb.rotation_mode='QUATERNION';pb.rotation_quaternion=q.inverted()@rz@ry@rx@q

def align_chain_bone(bone,target,prior=Quaternion((1,0,0,0))):
    a,b,_=DEFS[bone];rest=Vector(b)-Vector(a)
    goal=prior.inverted()@Vector(target)
    delta=rest.normalized().rotation_difference(goal.normalized())
    pb=rig.pose.bones[bone];q=pb.bone.matrix_local.to_quaternion()
    pb.rotation_mode='QUATERNION';pb.rotation_quaternion=q.inverted()@delta@q
    return prior@delta

def leg_ik(k,ankle_y,lift,hip_offset,roll=0):
    b1='thigh.'+k;b2='shin.'+k;foot='foot.'+k
    a=Vector(DEFS[b1][0]);a.z+=hip_offset
    b=Vector(DEFS[b2][1]);b.y=ankle_y;b.z+=lift
    d=b-a;l1=(Vector(DEFS[b1][1])-Vector(DEFS[b1][0])).length;l2=(Vector(DEFS[b2][1])-Vector(DEFS[b2][0])).length
    dist=min(l1+l2-.002,max(.08,d.length));u=d.normalized()
    along=(l1*l1-l2*l2+dist*dist)/(2*dist);h=sqrt(max(0,l1*l1-along*along))
    perp=Vector((0,u.z,-u.y)).normalized();knee=a+along*u+h*perp;b=a+dist*u
    q=align_chain_bone(b1,knee-a);q=align_chain_bone(b2,b-knee,q)
    rest=Vector(DEFS[foot][1])-Vector(DEFS[foot][0]);align_chain_bone(foot,Quaternion((1,0,0),roll)@rest,q)

def pose_arm(k,elbow,wrist,hand):
    upper='upperArm.'+k;fore='forearm.'+k;h='hand.'+k
    a=Vector(DEFS[upper][0]);e=Vector(elbow);w=Vector(wrist)
    q=align_chain_bone(upper,e-a);q=align_chain_bone(fore,w-e,q)
    align_chain_bone(h,Vector(hand),q)

def action(name,frames):
    rig.animation_data_create();a=bpy.data.actions.new(name);rig.animation_data.action=a
    for i in range(0,frames+1,2):
        t=i/frames;phase=2*pi*t
        for pb in rig.pose.bones:pb.rotation_mode='QUATERNION';pb.rotation_quaternion=(1,0,0,0);pb.location=(0,0,0);pb.scale=(1,1,1)
        hip=rig.pose.bones['hips']
        if name in ('Walk','Run','RecoverWalk'):
            run=name=='Run';tired=name=='RecoverWalk';stride=.59 if run else .30 if tired else .38;stance=.42 if run else .60
            # IK ankles: stance slides backwards relative to the body at
            # constant height, swing follows a raised smooth return arc.
            hip_offset=(-.084 if run else -.030)+(.046 if run else .013)*(1-cos(2*phase))*.5
            hip.location.y=hip_offset;hip.location.x=.012*cos(phase)
            rot('spine',(.30 if run else .19 if tired else .06,.065*sin(phase),.065*cos(phase)))
            rot('chest',(.055 if run else -.015,-.067*sin(phase),-.050*cos(phase)))
            rot('head',(-.16 if run else -.025,.025*sin(phase),-.030*cos(phase)))
            for s,k in [(-1,'L'),(1,'R')]:
                u=(t+(0 if k=='L' else .5))%1
                if u<stance:
                    y=-stride*.5+stride*u/stance;lift=0;roll=.055*cos(pi*u/stance)
                else:
                    v=(u-stance)/(1-stance);v2=v*v*(3-2*v);y=stride*.5-stride*v2;lift=(.245 if run else .075)*sin(pi*v);roll=(-.44 if run else -.18)*sin(pi*v)
                leg_ik(k,y,lift,hip_offset,roll)
                sw=s*sin(phase)
                rot('upperArm.'+k,(-sw*(.95 if run else .26 if tired else .43)-(.13 if run else .05),0,s*.085))
                rot('forearm.'+k,(-1.02-.17*sw if run else -.18-.14*max(0,sw),0,0))
                rot('hand.'+k,(.05*sin(phase+s),0,0))
        elif name=='Recover':
            hip.location.y=-.025+.013*sin(phase)
            rot('spine',(.19+.025*sin(phase),0,0));rot('head',(.07*sin(phase),0,0))
            for s,k in [(-1,'L'),(1,'R')]:rot('upperArm.'+k,(-.16,0,s*.08));rot('forearm.'+k,(-.28,0,0))
        elif name=='Flash':
            p=sin(pi*min(1,t*.98));rot('spine',(-.05*p,0,0))
            for s,k in [(-1,'L'),(1,'R')]:
                rot('upperArm.'+k,(-1.05*p,0,-s*.11*p));rot('forearm.'+k,(-.60*p,0,0))
        elif name=='Idle':
            hip.location.y=.006*sin(phase);rot('chest',(.025*sin(phase),.015*cos(phase),0));rot('head',(.025*sin(phase),.035*sin(phase*.5),.04*sin(phase)))
            for s,k in [(-1,'L'),(1,'R')]:rot('upperArm.'+k,(.025*sin(phase+s),0,s*.025));rot('forearm.'+k,(-.10,0,0))
        elif name=='LookAround':
            rot('head',(.055*cos(phase),0,.50*sin(phase)));rot('chest',(.02,0,.18*sin(phase)));rot('forearm.R',(-.22,0,0))
        elif name=='Speak':
            rot('head',(.06*sin(phase*2),-.055*cos(phase),.07*sin(phase)));rot('chest',(.035*sin(phase),0,.045*sin(phase)))
            p=.48+.32*sin(phase);rot('upperArm.R',(-.73*p,0,.20*p));rot('forearm.R',(-1.05*p,0,-.12*p));rot('hand.R',(-.16*p,0,.20*cos(phase)))
            rot('upperArm.L',(-.18,0,-.10));rot('forearm.L',(-.34,0,0))
        elif name=='PoseNamaste':
            rot('spine',(.055+.025*sin(phase),0,0));rot('head',(.065+.07*sin(phase),0,0))
            for s,k in [(-1,'L'),(1,'R')]:
                pose_arm(k,(s*.23,-.15,.99),(s*.031,-.225,1.125),(-s*.013,-.018,.11))
        elif name=='PoseWave':
            rot('spine',(.025,0,.085));rot('head',(-.025,0,-.12))
            pose_arm('R',(.34,-.12,1.20),(.38,-.19,1.40),(.04*sin(phase*2),-.035,.105))
            pose_arm('L',(-.32,-.04,.945),(-.32,-.12,.765),(0,-.02,-.11))
        elif name=='PoseVictory':
            rot('spine',(-.025,0,-.055));rot('head',(-.04,0,.10*sin(phase)))
            for s,k in [(-1,'L'),(1,'R')]:
                pose_arm(k,(s*.40,-.11,1.24),(s*.43,-.18,1.43),(s*.035,-.018,.10))
        elif name=='Attack':
            p=sin(pi*min(1,t*.95));rot('spine',(.30*p,0,0));rot('head',(-.09*p,0,.08*p))
            for s,k in [(-1,'L'),(1,'R')]:rot('upperArm.'+k,(-1.40*p,0,s*.18));rot('forearm.'+k,(-.46*p,0,0))
        # Runtime drives jaw and eyes after mixer update. Their rest transforms
        # are exported via skin but are not keyed into body action clips.
        for pb in rig.pose.bones:
            if pb.name.startswith('eye.') or pb.name=='jaw':continue
            pb.keyframe_insert('rotation_quaternion',frame=i);pb.keyframe_insert('location',frame=i)
    track=rig.animation_data.nla_tracks.new();track.name=name;strip=track.strips.new(name,0,a);track.mute=True;rig.animation_data.action=None
    return track

def render(name,body,head=False):
    scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.samples=28;scene.cycles.use_denoising=False
    scene.world.color=(.10,.10,.10)
    bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,.005));floor=bpy.context.object;floor.data.materials.append(material('Studio graphite floor',(.045,.049,.057)))
    target=Vector((0,0,1.53 if head else .94));bpy.ops.object.camera_add(location=(.32,-2.2,1.63) if head else (1.75,-5.1,2.08));cam=bpy.context.object;cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.type='ORTHO';cam.data.ortho_scale=.73 if head else 2.05;scene.camera=cam
    for loc,power,col,size in [((-.9,-3.2,3.6),320,(1,.88,.75),2.7),((2,-1.5,2.5),195,(.67,.80,1),2.5),((.4,1.9,2.9),260,(1,.72,.48),1.9)]:
        bpy.ops.object.light_add(type='AREA',location=loc);l=bpy.context.object;l.data.energy=power;l.data.color=col;l.data.shape='DISK';l.data.size=size;l.rotation_euler=(target-l.location).to_track_quat('-Z','Y').to_euler()
    scene.render.resolution_x=700 if head else 620;scene.render.resolution_y=700 if head else 900;scene.render.resolution_percentage=100
    scene.view_settings.view_transform='AgX';scene.render.image_settings.file_format='PNG';scene.render.filepath=OUT+'/previews/'+name+'.png';bpy.ops.render.render(write_still=True)

body=build()
# Two-second idle and speech, walk / run cycles and distinct pose holds.
tracks=[action(n,f) for n,f in [('Idle',60),('Walk',30),('Run',20),('RecoverWalk',38),('Recover',60),('LookAround',66),('Speak',64),('Flash',26)]]
for t in tracks:t.mute=False
bpy.context.scene.render.fps=30;bpy.context.scene.frame_set(0);bpy.ops.object.select_all(action='DESELECT');rig.select_set(True);body.select_set(True);bpy.context.view_layer.objects.active=rig
bpy.ops.export_scene.gltf(filepath=OUT+'/models/amaan.glb',export_format='GLB',use_selection=True,export_animations=True,export_animation_mode='NLA_TRACKS',export_yup=True)
for t in tracks:t.mute=True
bpy.context.scene.frame_set(0)
for p in rig.pose.bones:p.rotation_quaternion=(1,0,0,0);p.location=(0,0,0);p.scale=(1,1,1)
bpy.context.preferences.filepaths.save_version=0;bpy.ops.wm.save_as_mainfile(filepath=OUT+'/source/amaan.blend')
if '--preview' in sys.argv: render('amaan',body)
for o in list(bpy.context.scene.objects):
    if o!=rig and o!=body:bpy.data.objects.remove(o,do_unlink=True)
if '--preview' in sys.argv: render('amaan_closeup',body,True)
