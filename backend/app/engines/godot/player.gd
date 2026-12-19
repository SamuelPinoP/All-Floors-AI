extends CharacterBody3D

var camera := Camera3D.new()
var first_person := false
var yaw := 0.0
var pitch := 0.15

func _ready() -> void:
	var collision := CollisionShape3D.new()
	var capsule := CapsuleShape3D.new()
	capsule.radius = 0.35
	capsule.height = 1.8
	collision.shape = capsule
	collision.position.y = 0.9
	add_child(collision)
	add_child(camera)
	camera.current = true
	Input.mouse_mode = Input.MOUSE_MODE_CAPTURED

func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		yaw -= event.relative.x * 0.003
		pitch = clamp(pitch + event.relative.y * 0.003, -0.5, 1.1)
	if event is InputEventKey and event.pressed and not event.echo:
		if event.keycode == KEY_ESCAPE:
			Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
		if event.keycode == KEY_V:
			first_person = not first_person
	if event is InputEventMouseButton and event.pressed:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED

func _physics_process(delta: float) -> void:
	var direction := Vector3.ZERO
	if Input.is_physical_key_pressed(KEY_W): direction.z -= 1
	if Input.is_physical_key_pressed(KEY_S): direction.z += 1
	if Input.is_physical_key_pressed(KEY_A): direction.x -= 1
	if Input.is_physical_key_pressed(KEY_D): direction.x += 1
	direction = direction.normalized().rotated(Vector3.UP, yaw)
	var speed := 8.0 if Input.is_physical_key_pressed(KEY_SHIFT) else 4.0
	velocity.x = direction.x * speed
	velocity.z = direction.z * speed
	if not is_on_floor(): velocity.y -= 18.0 * delta
	if is_on_floor() and Input.is_physical_key_pressed(KEY_SPACE): velocity.y = 6.2
	move_and_slide()
	var orbit := Vector3(0, sin(pitch), cos(pitch)).rotated(Vector3.UP, yaw)
	var head := global_position + Vector3.UP * 1.65
	camera.global_position = head if first_person else head + orbit * 4.8
	camera.look_at(camera.global_position - orbit if first_person else head, Vector3.UP)
