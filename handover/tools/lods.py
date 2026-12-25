"""lods.py out.png file.glb: a model's levels of detail next to each other, as wires over the surface, and its collision shape."""
import bpy, sys, math
from mathutils import Vector
out,f=sys.argv[sys.argv.index('--')+1:]
bpy.ops.wm.read_factory_settings(use_empty=True); sc=bpy.context.scene
bpy.ops.import_scene.gltf(filepath=f)
ms=sorted([o for o in bpy.data.objects if o.type=='MESH'],key=lambda o:(o.name.startswith('UCX'),o.name))
w=max(o.dimensions.x for o in ms)*1.12; wire=bpy.data.materials.new('wire'); wire.use_nodes=True; b=wire.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value=(.02,.02,.02,1); b.inputs['Roughness'].default_value=1
hull=bpy.data.materials.new('hull'); hull.use_nodes=True; b=hull.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value=(.1,.4,.9,1)
for i,o in enumerate(ms):
    r=o
    while r.parent: r=r.parent
    o.matrix_world.translation.x+=i*w
    if o.name.startswith('UCX'): o.data.materials.clear(); o.data.materials.append(hull)
    if o.name.startswith('UCX') or i>=0:
        c=o.copy(); c.data=o.data.copy(); sc.collection.objects.link(c); c.data.materials.clear(); c.data.materials.append(wire)
        m=c.modifiers.new('w','WIREFRAME'); m.thickness=o.dimensions.length*.0009 if not o.name.startswith('UCX') else o.dimensions.length*.004; m.use_replace=True
    print(o.name,len(o.data.polygons))
bpy.context.view_layer.update()
pts=[o.matrix_world@Vector(c) for o in ms for c in o.bound_box]; lo=Vector([min(p[i] for p in pts) for i in range(3)]); hi=Vector([max(p[i] for p in pts) for i in range(3)]); mid=(lo+hi)/2
bpy.ops.mesh.primitive_plane_add(size=600,location=(mid.x,mid.y,lo.z)); g=bpy.data.materials.new('g'); g.use_nodes=True; g.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value=(.3,.32,.34,1); bpy.context.object.data.materials.append(g)
s=bpy.data.lights.new('s','SUN'); s.energy=4; so=bpy.data.objects.new('s',s); so.rotation_euler=(math.radians(50),0,math.radians(40)); sc.collection.objects.link(so)
wd=bpy.data.worlds.new('w'); sc.world=wd; wd.use_nodes=True; wd.node_tree.nodes['Background'].inputs[0].default_value=(.6,.7,.85,1); wd.node_tree.nodes['Background'].inputs[1].default_value=.8
c=bpy.data.cameras.new('c'); c.type='ORTHO'; c.ortho_scale=(hi.x-lo.x)*1.03; co=bpy.data.objects.new('c',c); sc.collection.objects.link(co); co.location=mid+Vector((0,-60,24)); co.rotation_euler=(mid-co.location).to_track_quat('-Z','Y').to_euler(); sc.camera=co
sc.render.engine='CYCLES'; sc.cycles.samples=16; sc.cycles.use_denoising=False; sc.render.resolution_x=1800; sc.render.resolution_y=560; sc.view_settings.view_transform='AgX'; sc.render.filepath=out
bpy.ops.render.render(write_still=True)
