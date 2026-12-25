import bpy,sys,math
from mathutils import Vector
f,out=sys.argv[1:3]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=f)
arm=[o for o in bpy.data.objects if o.type=='ARMATURE']; mesh=[o for o in bpy.data.objects if o.type=='MESH']
print('armatures',len(arm),'bones',[len(a.data.bones) for a in arm],'meshes',[(m.name,len(m.data.polygons),bool(m.find_armature())) for m in mesh])
print('actions',[(a.name,[round(x,1) for x in a.frame_range]) for a in bpy.data.actions])
print('images',[(i.name,i.size[:]) for i in bpy.data.images])
sc=bpy.context.scene; sc.render.engine='CYCLES'; sc.cycles.samples=48; sc.cycles.device='CPU'; sc.cycles.use_denoising=False; sc.render.resolution_x=420; sc.render.resolution_y=640
w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(.55,.65,.75,1)
l=bpy.data.lights.new('s','SUN'); l.energy=3; lo=bpy.data.objects.new('s',l); sc.collection.objects.link(lo); lo.rotation_euler=(.9,.2,.6)
c=bpy.data.cameras.new('c'); co=bpy.data.objects.new('c',c); sc.collection.objects.link(co); sc.camera=co; c.lens=60
x=arm[0].matrix_world.translation.x if arm else 0
for sgn,tag in ((1,'a'),):
  for name,fr in (('Walk',.25),('Wave',.6),('Sit',.5)):
    act=[a for a in bpy.data.actions if a.name.startswith(name)][0]; a=arm[0]; a.animation_data_create()
    for t in a.animation_data.nla_tracks: t.mute=True
    a.animation_data.action=act
    if hasattr(act,'slots') and act.slots: a.animation_data.action_slot=act.slots[0]
    s,e=act.frame_range; sc.frame_set(int(s+(e-s)*fr))
    bpy.context.view_layer.update(); import mathutils
    pts=[m.evaluated_get(bpy.context.evaluated_depsgraph_get()).matrix_world@Vector(b) for m in mesh for b in m.evaluated_get(bpy.context.evaluated_depsgraph_get()).bound_box]
    cx=sum(p.x for p in pts)/len(pts)
    co.location=(cx+1.4,-3.9,1.35); d=Vector((cx,0,.88))-co.location; co.rotation_euler=d.to_track_quat('-Z','Y').to_euler()
    sc.render.filepath=f'{out}-{name}.png'; bpy.ops.render.render(write_still=True)
