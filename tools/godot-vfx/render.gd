# Renders every skill effect to out/<name>.png + out/sheets.json.
# Run from the repo root (needs a real renderer, not --headless; a small window flashes):
#   godot_console --path tools/godot-vfx --fixed-fps 25 -s render.gd
#   ... -s render.gd -- slash zap        renders only those (the manifest still lists all)
extends SceneTree

# Effects are drawn in a 256x256 space and scaled down to `size` pixels.
const BASE := 256
# name, fx id in fx.gdshader (-1 = fireball), size px, frames, cols, fps, tint, loop, rad, ay
#   rad = part of the half width that equals the skill's radius, ay = anchor height in the frame
const SHEETS := [
	["fireball", -1, 192, 20, 5, 25, false, false, 0.93, 0.55],
	["slash", 0, 192, 16, 4, 40, true, false, 0.9, 0.5],
	["claw", 1, 192, 16, 4, 40, true, false, 0.9, 0.5],
	["smash", 2, 192, 16, 4, 30, false, false, 0.85, 0.5],
	["spin", 3, 192, 16, 4, 30, true, true, 0.88, 0.5],
	["execute", 4, 192, 16, 4, 28, false, false, 0.85, 0.5],
	["flurry", 5, 192, 16, 4, 30, true, false, 0.9, 0.5],
	["shield", 6, 192, 16, 4, 20, true, false, 0.88, 0.5],
	["shockwave", 7, 192, 16, 4, 30, true, false, 0.9, 0.5],
	["zap", 8, 128, 16, 4, 40, true, false, 0.8, 0.5],
	["iceburst", 9, 192, 20, 5, 30, false, false, 0.85, 0.5],
	["icecage", 10, 192, 20, 5, 25, false, false, 0.74, 0.5],
	["icehit", 11, 128, 16, 4, 36, false, false, 0.8, 0.5],
	["hit", 12, 128, 16, 4, 45, true, false, 0.8, 0.5],
	["lockon", 13, 128, 16, 4, 24, false, false, 0.62, 0.5],
	["flame", 14, 128, 16, 4, 18, false, true, 0.7, 0.68],
	["blizzard", 15, 192, 24, 6, 14, false, true, 0.9, 0.5],
	["storm", 16, 192, 16, 4, 12, false, true, 0.9, 0.5],
	["orb", 17, 128, 16, 4, 20, true, true, 0.85, 0.5],
	["sun", 18, 128, 16, 4, 14, false, true, 0.55, 0.5],
	# mage basic attack: cast circle, flying bolt (head at x 0.62, points +x), burst
	["mcast", 19, 160, 16, 4, 40, true, false, 0.62, 0.5],
	["mbolt", 20, 192, 8, 4, 24, true, true, 0.9, 0.5],
	["mpop", 21, 160, 14, 4, 36, true, false, 0.85, 0.5],
	["mring", 22, 96, 10, 5, 36, true, false, 0.9, 0.5],
	# VFX library tab (skill lab): heads without a trail, muzzle, dust, fizzle, omni impact, ground zone
	["hround", 23, 96, 8, 4, 16, true, true, 0.6, 0.5],
	["hpoint", 24, 112, 8, 4, 16, true, true, 0.6, 0.5],
	["hcomet", 25, 160, 8, 4, 24, true, true, 0.6, 0.5],
	["hstar", 26, 112, 10, 5, 20, true, true, 0.7, 0.5],
	["mburst", 27, 160, 14, 4, 36, true, false, 0.85, 0.5],
	["dust", 28, 96, 14, 4, 22, false, false, 0.8, 0.5],
	["fizz", 29, 96, 12, 4, 30, true, false, 0.8, 0.5],
	["omni", 30, 192, 14, 4, 32, true, false, 0.85, 0.5],
	["zone", 31, 256, 16, 4, 12, true, true, 0.88, 0.5],
	# "Three-Hit Tom" card: heart head, heart hit, flower, spike (drawn bent along a curve by the lab)
	["theart", 32, 112, 8, 4, 16, true, true, 0.6, 0.5],
	["tpop", 33, 160, 14, 4, 32, true, false, 0.85, 0.5],
	["tbloom", 34, 256, 30, 6, 24, true, false, 0.9, 0.5],
	["tspike", 35, 192, 4, 4, 16, true, true, 0.95, 0.5],
	# Three-Hit Tom themes: skull, star, crystal (head, hit, finisher)
	["skhead", 36, 112, 8, 4, 16, true, true, 0.6, 0.5],
	["skpop", 37, 160, 14, 4, 32, true, false, 0.85, 0.5],
	["skbig", 38, 256, 30, 6, 24, true, false, 0.9, 0.5],
	["sthead", 39, 112, 8, 4, 16, true, true, 0.6, 0.5],
	["stpop", 40, 160, 14, 4, 32, true, false, 0.85, 0.5],
	["stbig", 41, 256, 30, 6, 24, true, false, 0.9, 0.5],
	["crhead", 42, 112, 8, 4, 16, true, true, 0.6, 0.5],
	["crpop", 43, 160, 14, 4, 32, true, false, 0.85, 0.5],
	["crbig", 44, 256, 30, 6, 24, true, false, 0.9, 0.5],
	# passive aura (aura.gdshader, id - 100 = layer)
	["aura_floor", 100, 512, 1, 1, 1, true, false, 0.955, 0.5],
	["aura_wall", 101, 256, 24, 6, 16, true, true, 0.86, 0.6],
]

func _initialize() -> void:
	var only := OS.get_cmdline_user_args()
	var dir := ProjectSettings.globalize_path("res://out")
	DirAccess.make_dir_recursive_absolute(dir)
	FileAccess.open(dir + "/.gdignore", FileAccess.WRITE).close()  # keep Godot from importing outputs

	var vp := SubViewport.new()
	vp.transparent_bg = true
	vp.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	vp.size = Vector2i(192, 192)
	vp.size_2d_override = Vector2i(BASE, BASE)
	vp.size_2d_override_stretch = true
	root.add_child(vp)

	var quad := ColorRect.new()
	quad.size = Vector2(BASE, BASE)
	vp.add_child(quad)
	var fire := ShaderMaterial.new()
	fire.shader = load("res://fire_burst.gdshader")
	var fxm := ShaderMaterial.new()
	fxm.shader = load("res://fx.gdshader")

	var aura := ShaderMaterial.new()
	aura.shader = load("res://aura.gdshader")

	var manifest := {}
	for s in SHEETS:
		var name: String = s[0]
		var id: int = s[1]
		var size: int = s[2]
		var n: int = s[3]
		var cols: int = s[4]
		manifest[name] = {"frame": size, "frames": n, "cols": cols, "fps": s[5], "tint": s[6], "loop": s[7], "rad": s[8], "ay": s[9]}
		if only.size() > 0 and not only.has(name):
			continue
		vp.size = Vector2i(size, size)
		var embers: GPUParticles2D = null
		if id < 0:
			quad.material = fire
			embers = _embers()
			vp.add_child(embers)
		elif id >= 100:
			quad.material = aura
			aura.set_shader_parameter("layer", id - 100)
		else:
			quad.material = fxm
			fxm.set_shader_parameter("fx", id)
		for i in 2:
			await process_frame
		if embers:
			embers.emitting = true
		var sheet := Image.create(size * cols, size * ceili(float(n) / cols), false, Image.FORMAT_RGBA8)
		for f in n:
			if id < 0:
				fire.set_shader_parameter("t", float(f) / float(n - 1) * 0.94 + 0.01)
			else:
				(aura if id >= 100 else fxm).set_shader_parameter("t", float(f) / n if s[7] else (f + 0.5) / n)
			await process_frame
			await RenderingServer.frame_post_draw
			var img := vp.get_texture().get_image()
			img.convert(Image.FORMAT_RGBA8)
			if id < 0:
				img = _unpremultiply(img)
			sheet.blit_rect(img, Rect2i(0, 0, size, size), Vector2i((f % cols) * size, (f / cols) * size))
		sheet.save_png("%s/%s.png" % [dir, name])
		if embers:
			embers.queue_free()
		print("rendered ", name)

	var meta := FileAccess.open(dir + "/sheets.json", FileAccess.WRITE)
	meta.store_string(JSON.stringify(manifest, "  "))
	meta.close()
	# same list as a script: the skill lab opened straight from the file (file://) cannot fetch the JSON
	var js := FileAccess.open(dir + "/sheets.js", FileAccess.WRITE)
	js.store_string("// same as sheets.json, as a script so the lab also works opened straight from the file (file://)
window.GD_SHEETS = " + JSON.stringify(manifest, "  ") + ";
")
	js.close()
	quit()

# The fireball blends particles onto the transparent viewport, which leaves colour multiplied by
# alpha; PNG wants it straight, otherwise soft edges and smoke turn dark.
func _unpremultiply(img: Image) -> Image:
	var data := img.get_data()
	for i in range(0, data.size(), 4):
		var a := data[i + 3]
		if a > 0 and a < 255:
			for c in 3:
				data[i + c] = mini(255, data[i + c] * 255 / a)
	return Image.create_from_data(img.get_width(), img.get_height(), false, Image.FORMAT_RGBA8, data)

func _dot(w: int, h: int) -> GradientTexture2D:
	var g := Gradient.new()
	g.offsets = PackedFloat32Array([0.0, 0.45, 1.0])
	g.colors = PackedColorArray([Color(1, 1, 1, 1), Color(1, 1, 1, 0.9), Color(1, 1, 1, 0)])
	var t := GradientTexture2D.new()
	t.gradient = g
	t.fill = GradientTexture2D.FILL_RADIAL
	t.fill_from = Vector2(0.5, 0.5)
	t.fill_to = Vector2(1.0, 0.5)
	t.width = w
	t.height = h
	return t

func _embers() -> GPUParticles2D:
	var p := GPUParticles2D.new()
	p.position = Vector2(BASE / 2.0, BASE / 2.0 + 6)
	p.amount = 60
	p.lifetime = 0.75
	p.one_shot = true
	p.explosiveness = 0.95
	p.emitting = false
	p.fixed_fps = 0
	p.use_fixed_seed = true
	p.seed = 7
	p.local_coords = false
	p.visibility_rect = Rect2(-BASE, -BASE, BASE * 2, BASE * 2)
	p.texture = _dot(6, 18)  # tall dot + align_y = a streak along its flight

	var m := ParticleProcessMaterial.new()
	m.particle_flag_disable_z = true
	m.particle_flag_align_y = true
	m.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_SPHERE
	m.emission_sphere_radius = 14.0
	m.direction = Vector3(1, 0, 0)
	m.spread = 180.0
	m.initial_velocity_min = 120.0
	m.initial_velocity_max = 360.0
	m.damping_min = 200.0
	m.damping_max = 380.0
	m.gravity = Vector3(0, 130, 0)
	m.lifetime_randomness = 0.5
	m.scale_min = 0.5
	m.scale_max = 1.2

	var ramp := Gradient.new()
	ramp.offsets = PackedFloat32Array([0.0, 0.3, 0.7, 1.0])
	ramp.colors = PackedColorArray([Color(1, 0.98, 0.8), Color(1, 0.78, 0.2), Color(1, 0.35, 0.03), Color(0.6, 0.1, 0.0, 0)])
	var rt := GradientTexture1D.new()
	rt.gradient = ramp
	m.color_ramp = rt
	p.process_material = m
	return p
