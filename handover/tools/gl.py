"""gl.py out.png res yaw height dist lens file.glb [name-filter]: draws one model's finest level in sunlight."""
import bpy, sys, math, os
from mathutils import Vector
out,res,yaw,h,dist,lens,*files=sys.argv[sys.argv.index('--')+1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene; x=0
for f in files:
    before=set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=f); new=[o for o in bpy.data.objects if o not in before]
    keep=[o for o in new if o.type=='MESH' and (o.name.split('.')[0].endswith('_LOD0') or not any('_LOD' in n.name for n in new))]
    for o in new:
        if o.type=='MESH' and o not in keep: bpy.data.objects.remove(o)
    w=max((o.matrix_world@Vector(c)).x for o in keep for c in o.bound_box)-min((o.matrix_world@Vector(c)).x for o in keep for c in o.bound_box)
    for o in keep:
        r=o
        while r.parent: r=r.parent
        r.location.x+=x
    x+=w*1.15
bpy.context.view_layer.update()
pts=[o.matrix_world@Vector(c) for o in bpy.data.objects if o.type=='MESH' for c in o.bound_box]
lo=Vector([min(p[i] for p in pts) for i in range(3)]); hi=Vector([max(p[i] for p in pts) for i in range(3)]); mid=(lo+hi)/2; size=(hi-lo).length
bpy.ops.mesh.primitive_plane_add(size=400,location=(mid.x,mid.y,lo.z)); m=bpy.data.materials.new('g'); m.use_nodes=True; m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value=(.25,.26,.24,1); bpy.context.object.data.materials.append(m)
s=bpy.data.lights.new('s','SUN'); s.energy=4; s.angle=.01; so=bpy.data.objects.new('s',s); so.rotation_euler=(math.radians(52),0,math.radians(float(yaw)+48)); sc.collection.objects.link(so)
wd=bpy.data.worlds.new('w'); sc.world=wd; wd.use_nodes=True; wd.node_tree.nodes['Background'].inputs[0].default_value=(.45,.6,.85,1); wd.node_tree.nodes['Background'].inputs[1].default_value=.7
c=bpy.data.cameras.new('c'); c.lens=float(lens); co=bpy.data.objects.new('c',c); sc.collection.objects.link(co); a=math.radians(float(yaw)); d=size*float(dist)
co.location=mid+Vector((math.sin(a)*d,-math.cos(a)*d,size*float(h))); co.rotation_euler=(mid-co.location).to_track_quat('-Z','Y').to_euler(); sc.camera=co
sc.render.engine='CYCLES'; sc.cycles.samples=24; sc.cycles.use_denoising=False; sc.render.resolution_x,sc.render.resolution_y=[int(v) for v in res.split('x')]; sc.view_settings.view_transform='AgX'; sc.render.filepath=out
bpy.ops.render.render(write_still=True)
