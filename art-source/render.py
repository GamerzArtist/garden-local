import bpy, os
from mathutils import Vector
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
s=bpy.context.scene;s.render.engine='CYCLES';s.cycles.samples=48;s.cycles.use_denoising=False;s.render.resolution_x=680;s.render.resolution_y=276;s.render.resolution_percentage=100;s.render.film_transparent=True;s.render.image_settings.file_format='PNG';s.render.image_settings.color_mode='RGBA';s.view_settings.view_transform='AgX'
def mat(name,color,rough=.72,texture=False):
 m=bpy.data.materials.new(name);m.diffuse_color=(*color,1);m.use_nodes=True;bs=m.node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(*color,1);bs.inputs['Roughness'].default_value=rough
 if texture:
  bs.inputs['Subsurface Weight'].default_value=.055;n=m.node_tree.nodes.new('ShaderNodeTexNoise');n.inputs['Scale'].default_value=95;n.inputs['Detail'].default_value=2;b=m.node_tree.nodes.new('ShaderNodeBump');b.inputs['Strength'].default_value=.22;b.inputs['Distance'].default_value=.028;m.node_tree.links.new(n.outputs['Fac'],b.inputs['Height']);m.node_tree.links.new(b.outputs['Normal'],bs.inputs['Normal'])
 return m
eye=mat('Ink',(.027,.023,.018),.24);wh=mat('Sparkle',(.9,.93,.98),.28)
def blob(name,p,scale,m,rotation=0,shape=0):
 bpy.ops.mesh.primitive_uv_sphere_add(segments=52,ring_count=32,location=p);o=bpy.context.object;o.name=name
 if shape:
  for v in o.data.vertices:
   z=v.co.z;v.co.x*=1-shape*z;v.co.y*=1-shape*z
 o.scale=scale;o.rotation_euler[1]=rotation;o.data.materials.append(m)
 for f in o.data.polygons:f.use_smooth=True
 return o
def smile(name,x,z,w,m):
 c=bpy.data.curves.new(name,'CURVE');c.dimensions='3D';c.bevel_depth=.027;c.bevel_resolution=4
 sp=c.splines.new('BEZIER');sp.bezier_points.add(2)
 for i,p in enumerate([(-w,-.68,z+.045),(0,-.72,z),(w,-.68,z+.045)]):
  bp=sp.bezier_points[i];bp.co=(x+p[0],p[1],p[2]);bp.handle_left_type=bp.handle_right_type='AUTO'
 ob=bpy.data.objects.new(name,c);bpy.context.collection.objects.link(ob);ob.data.materials.append(m)
spec=[(-1.78,(.46,.66,.3),(.24,.39,.12),.73,.63,1.13,.13),(0,(.45,.42,.69),(.27,.21,.5),.76,.60,.97,-.05),(1.78,(.8,.53,.31),(.61,.33,.15),.7,.65,1.03,.21)]
for i,(x,col,dark,sx,sy,sz,shape) in enumerate(spec):
 m=mat('Seed skin '+str(i),col,texture=True);lm=mat('Leaf '+str(i),dark,.65,True);z=sz+.14;blob('Sculpted seed',(x,0,z),(sx,sy,sz),m,shape=shape)
 for k in [-1,1]:
  blob('Soft foot',(x+k*.33,-.21,.16),(.33,.33,.17),lm);blob('Little arm',(x+k*(sx-.02),-.02,z-.12),(.18,.25,.37),m,rotation=k*.45)
  eyey=-sy*.93;blob('Eye',(x+k*.20,eyey,z+.15),(.092,.055,.129),eye);blob('Catchlight',(x+k*.20-.018,eyey-.048,z+.19),(.022,.012,.025),wh)
 if i==0:
  blob('Leaf',(x-.15,0,z+sz+.08),(.16,.10,.42),lm,rotation=-.6);blob('Leaf',(x+.18,0,z+sz+.07),(.16,.10,.39),lm,rotation=.76)
 elif i==1:
  blob('Ear',(x-.49,0,z+sz-.09),(.27,.27,.36),m,rotation=-.4);blob('Ear',(x+.49,0,z+sz-.09),(.27,.27,.36),m,rotation=.4)
 else:blob('Curled top seed',(x+.11,.03,z+sz+.03),(.25,.22,.30),lm,rotation=.4)
 if i==1:blob('Tiny curious mouth',(x,-sy*.99,z-.17),(.065,.022,.075),eye)
 else:smile('Smile',x,z-.18,.10,eye)
def aim(o,target):o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
def light(name,pos,power,size,color):
 bpy.ops.object.light_add(type='AREA',location=pos);o=bpy.context.object;o.name=name;o.data.energy=power;o.data.shape='DISK';o.data.size=size;o.data.color=color;aim(o,(0,0,1.2))
light('Key',(-3,-5,7),825,5,(1,.91,.80));light('Fill',(4,-3,4),500,4,(.82,.9,1));light('Rim',(0,3,5),1000,4,(1,.96,.87));s.world.color=(.3,.3,.3)
bpy.ops.object.camera_add(location=(0,-12,4.4));c=bpy.context.object;aim(c,(0,0,1.42));c.data.type='ORTHO';c.data.ortho_scale=7.8;s.camera=c
here=os.path.dirname(os.path.abspath(__file__));s.render.filepath=os.path.join(os.path.dirname(here),'dist','app','mascots.png');bpy.ops.wm.save_as_mainfile(filepath=os.path.join(here,'seed-team.blend'));bpy.ops.render.render(write_still=True)
