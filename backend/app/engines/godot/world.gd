extends Node3D

const Look := preload("res://look.gd")
# Nobody bumps into these: you wade through water and walk under leaves.
const SOFT := ["Water", "Leaves", "Glow", "Shrubs"]


func _ready() -> void:
	var shapes := {}
	for node in $Geometry.find_children("*", "MeshInstance3D", true, false):
		# People have a skeleton, and a wall in the shape of somebody would stay behind when they move.
		if node.skin != null:
			continue
		if SOFT.any(func(soft: String) -> bool: return String(node.name).begins_with(soft)):
			continue
		if not shapes.has(node.mesh):
			shapes[node.mesh] = node.mesh.create_trimesh_shape()
		var collision := CollisionShape3D.new()
		collision.shape = shapes[node.mesh]
		var body := StaticBody3D.new()
		body.add_child(collision)
		node.add_child(body)
	_wake_people()
	for sun in $Geometry.find_children("*", "DirectionalLight3D", true, false):
		sun.light_energy = Look.SUN_ENERGY
		sun.shadow_enabled = true
	var material := ProceduralSkyMaterial.new()
	material.sky_top_color = Look.SKY_TOP
	material.sky_horizon_color = Look.SKY_HORIZON
	material.ground_horizon_color = Look.SKY_HORIZON
	var environment := Environment.new()
	environment.background_mode = Environment.BG_SKY
	environment.sky = Sky.new()
	environment.sky.sky_material = material
	environment.tonemap_mode = Environment.TONE_MAPPER_ACES
	var world := WorldEnvironment.new()
	world.environment = environment
	add_child(world)


# Everybody does what they do in the studio. One player plays one clip at a time, so each person gets a player.
func _wake_people() -> void:
	for source in $Geometry.find_children("*", "AnimationPlayer", true, false):
		var busy := {}
		for clip in source.get_animation_list():
			# "Ada Talk" is what Ada does. The first clip of each person is the one they start with.
			var person := String(clip).rsplit(" ", true, 1)[0]
			if busy.has(person):
				continue
			busy[person] = true
			source.get_animation(clip).loop_mode = Animation.LOOP_LINEAR
			var player := AnimationPlayer.new()
			source.get_parent().add_child(player)
			player.root_node = player.get_path_to(source.get_node(source.root_node))
			player.add_animation_library("", source.get_animation_library(""))
			player.play(clip)
			player.seek(randf() * source.get_animation(clip).length)
