extends Node3D

const Look := preload("res://look.gd")
# Nobody bumps into these: you wade through water and walk under leaves.
const SOFT := ["Water", "Leaves", "Glow", "Shrubs"]


func _ready() -> void:
	var shapes := {}
	for node in $Geometry.find_children("*", "MeshInstance3D", true, false):
		if SOFT.any(func(soft: String) -> bool: return String(node.name).begins_with(soft)):
			continue
		if not shapes.has(node.mesh):
			shapes[node.mesh] = node.mesh.create_trimesh_shape()
		var collision := CollisionShape3D.new()
		collision.shape = shapes[node.mesh]
		var body := StaticBody3D.new()
		body.add_child(collision)
		node.add_child(body)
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
