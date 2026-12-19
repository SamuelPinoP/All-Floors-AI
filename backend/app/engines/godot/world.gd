extends Node3D

func _ready() -> void:
	for mesh in $Geometry.find_children("*", "MeshInstance3D", true, false):
		if mesh.name != "Water":
			mesh.create_trimesh_collision()
	var sky := WorldEnvironment.new()
	var environment := Environment.new()
	environment.background_mode = Environment.BG_COLOR
	environment.background_color = Color("92b8d1")
	environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	environment.ambient_light_color = Color("dce5ef")
	environment.ambient_light_energy = 0.65
	sky.environment = environment
	add_child(sky)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-48, -32, 0)
	sun.light_energy = 1.2
	sun.shadow_enabled = true
	add_child(sun)
