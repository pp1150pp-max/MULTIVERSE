// Fireball explosion body: ground glow + shockwave, flame ball that cools into smoke, hot flash.
// Driven only by `t` (0..1), so every render is identical.
shader_type canvas_item;

uniform float t = 0.0;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
	float v = 0.0, a = 0.5;
	for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
	return v / 0.97;
}
// straight-alpha "src over dst"
vec4 over(vec4 d, vec3 c, float a) {
	float oa = a + d.a * (1.0 - a);
	return oa <= 0.0 ? vec4(0.0) : vec4((c * a + d.rgb * d.a * (1.0 - a)) / oa, oa);
}
vec3 heat_col(float h) {
	vec3 c = mix(vec3(0.31, 0.24, 0.21), vec3(0.55, 0.09, 0.02), smoothstep(0.02, 0.2, h));
	c = mix(c, vec3(1.0, 0.38, 0.03), smoothstep(0.2, 0.42, h));
	c = mix(c, vec3(1.0, 0.76, 0.16), smoothstep(0.42, 0.66, h));
	return mix(c, vec3(1.0, 0.97, 0.82), smoothstep(0.7, 0.95, h));
}

void fragment() {
	vec2 uv = UV * 2.0 - 1.0;
	vec4 o = vec4(0.0);
	float out3 = 1.0 - pow(1.0 - clamp(t / 0.55, 0.0, 1.0), 3.0);

	// ground: squashed ellipse so it reads as lying on the floor of an isometric map
	vec2 g = (uv - vec2(0.0, 0.1)) * vec2(1.0, 1.5);
	float gl = length(g);
	o = over(o, vec3(1.0, 0.42, 0.05), (1.0 - smoothstep(0.1, 0.95, gl)) * 0.6 * (1.0 - smoothstep(0.1, 0.75, t)));
	float rr = mix(0.18, 0.93, out3);
	float ring = 1.0 - smoothstep(0.0, mix(0.11, 0.02, out3), abs(gl - rr));
	o = over(o, mix(vec3(1.0, 0.95, 0.7), vec3(1.0, 0.45, 0.08), out3), ring * (1.0 - smoothstep(0.12, 0.5, t)));

	// flame ball: noise-torn disc that rises, cools from white to smoke, then erodes away
	vec2 p = (uv - vec2(0.0, 0.02 - 0.2 * t)) * vec2(1.0, 1.1);
	float R = mix(0.14, 0.58, out3) + 0.1 * t;
	vec2 flow = p / R;
	vec2 warp = vec2(fbm(flow * 1.6 + vec2(0.0, t * 1.8)), fbm(flow * 1.6 + vec2(5.2, t * 1.8))) - 0.5;
	float n = fbm(flow * (2.6 - 0.9 * out3) + warp * 1.8 + vec2(0.0, t * 1.2));
	float d = length(flow) + (n - 0.5) * 1.15;
	float body = 1.0 - smoothstep(0.86, 1.04, d);
	float n2 = fbm(flow * 3.4 + warp * 2.4 - vec2(0.0, t * 2.0));
	float heat = 1.08 - d * 0.55 + (n2 - 0.5) * 1.7 - t * 1.12;
	float erode = clamp((t - 0.48) / 0.52, 0.0, 1.0);
	float keep = smoothstep(erode - 0.12, erode + 0.12, n2 * 0.9 + (1.0 - d) * 0.25 + 0.04);
	float fa = body * keep * mix(1.0, 0.55, smoothstep(0.4, 0.9, t)) * (1.0 - smoothstep(0.86, 1.0, t));
	// rim of each lobe is a bit darker: gives the puffs volume at small size
	vec3 fc = heat_col(heat) * (1.0 - 0.3 * smoothstep(0.55, 1.0, d) * (1.0 - smoothstep(0.6, 0.9, heat)));
	o = over(o, fc, fa);

	// opening flash
	float fk = 1.0 - smoothstep(0.0, 0.2, t);
	float rad = length(uv);
	o = over(o, vec3(1.0, 0.96, 0.8), fk * (1.0 - smoothstep(0.08, 0.62, rad)));
	float spikes = pow(noise(vec2(atan(uv.y, uv.x) * 7.0, 3.0)), 3.0);
	o = over(o, vec3(1.0, 0.85, 0.45), fk * spikes * (1.0 - smoothstep(0.2, 0.85, rad)) * 0.7);

	COLOR = o;
}
