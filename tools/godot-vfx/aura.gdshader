// Passive aura in two parts, grey so the lab can tint it (0.5 = skill colour, 1.0 = white):
//   layer 0: the magic circle, drawn flat (the lab squashes and spins it)
//   layer 1: the curtain of energy around it, already in perspective, loops. Its ellipse sits at 60% of
//            the frame height so the lab can draw the part above behind the caster, the rest in front.
shader_type canvas_item;
render_mode blend_disabled;

uniform int layer = 0;
uniform float t = 0.0;

const float TAU_ = 6.28318530718;

float h1(float n) { return fract(sin(n * 91.345 + 13.73) * 43758.5453); }
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
}
vec4 over(vec4 d, float v, float a) {
	a = clamp(a, 0.0, 1.0);
	float oa = a + d.a * (1.0 - a);
	return oa <= 0.0 ? vec4(0.0) : vec4((vec3(v) * a + d.rgb * d.a * (1.0 - a)) / oa, oa);
}
float line_(float d, float w) { return 1.0 - smoothstep(w * 0.5, w * 1.5, abs(d)); }
float seg(vec2 p, vec2 a, vec2 b) {
	vec2 pa = p - a, ba = b - a;
	return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
// a band of made-up runes: each cell lights a few strokes of a 3x3 grid
float runes(vec2 p, float r0, float r1, float count) {
	float r = length(p), a = fract(atan(p.y, p.x) / TAU_) * count;
	if (r < r0 || r > r1) return 0.0;
	float cell = floor(a);
	vec2 q = vec2(fract(a), (r - r0) / (r1 - r0));
	q = (q - 0.5) * 1.35 + 0.5;
	float m = 0.0;
	for (int i = 0; i < 4; i++) {
		float s = cell * 7.0 + float(i) * 3.1;
		vec2 a0 = vec2(floor(h1(s) * 3.0), floor(h1(s + 1.0) * 3.0)) / 2.0;
		vec2 b0 = vec2(floor(h1(s + 2.0) * 3.0), floor(h1(s + 3.0) * 3.0)) / 2.0;
		m = max(m, line_(seg(q, a0 * 0.7 + 0.15, b0 * 0.7 + 0.15 + 0.001), 0.07));
	}
	return m;
}

vec4 circle_(vec2 p) {
	vec4 o = vec4(0.0);
	float r = length(p);
	o = over(o, 0.42, (1.0 - smoothstep(0.93, 0.97, r)) * (0.12 + 0.3 * pow(r, 3.0)));
	// glow around the main rings, then the sharp lines
	o = over(o, 0.55, exp(-pow((r - 0.95) / 0.03, 2.0)) * 0.75);
	o = over(o, 0.9, line_(r - 0.955, 0.006));
	o = over(o, 0.7, line_(r - 0.915, 0.003));
	o = over(o, 0.75, line_(r - 0.805, 0.004));
	o = over(o, 0.8, runes(p, 0.825, 0.9, 56.0));
	o = over(o, 0.65, line_(r - 0.43, 0.0035));
	o = over(o, 0.65, line_(r - 0.37, 0.0025));
	o = over(o, 0.7, runes(p, 0.376, 0.424, 34.0) * 0.85);
	// eight-pointed star made of two squares, plus a larger triangle pair
	for (int i = 0; i < 8; i++) {
		float a = float(i) * TAU_ / 8.0, b = float(i + 2) * TAU_ / 8.0, c = float(i + 3) * TAU_ / 8.0;
		vec2 va = vec2(cos(a), sin(a)) * 0.8;
		o = over(o, 0.72, line_(seg(p, va, vec2(cos(b), sin(b)) * 0.8), 0.003) * 0.9);
		o = over(o, 0.6, line_(seg(p, va, vec2(cos(c), sin(c)) * 0.8), 0.002) * 0.55);
	}
	for (int i = 0; i < 16; i++) {
		float a = (float(i) + 0.5) * TAU_ / 16.0;
		vec2 d = vec2(cos(a), sin(a));
		o = over(o, 0.65, line_(seg(p, d * 0.2, d * 0.37), 0.0025) * 0.8);
	}
	// four crescent moons in their own rings
	for (int i = 0; i < 4; i++) {
		float a = float(i) * TAU_ / 4.0 + TAU_ / 8.0;
		vec2 d = vec2(cos(a), sin(a)), c = d * 0.6, q = p - c;
		float m = length(q);
		o = over(o, 0.3, (1.0 - smoothstep(0.135, 0.15, m)) * 0.75);
		o = over(o, 0.8, line_(m - 0.145, 0.004));
		o = over(o, 0.65, line_(m - 0.122, 0.002));
		float moon = (1.0 - smoothstep(0.1, 0.108, m)) * smoothstep(0.082, 0.09, length(q - d * -0.04));
		o = over(o, 0.97, moon);
	}
	o = over(o, 0.55, exp(-pow((r - 0.19) / 0.035, 2.0)) * 0.9);
	o = over(o, 1.0, line_(r - 0.19, 0.012));
	o = over(o, 0.7, line_(r - 0.235, 0.003));
	return o;
}

vec4 curtain(vec2 p) {
	vec4 o = vec4(0.0);
	const float CY = 0.2, RX = 0.86, RY = 0.43;
	float x = p.x / RX;
	vec2 loop = vec2(cos(t * TAU_), sin(t * TAU_));
	if (abs(x) < 1.0) {
		float dy = sqrt(1.0 - x * x) * RY, th = acos(x);
		for (int side = 0; side < 2; side++) {   // 0 = far side (tall), 1 = near side (low)
			float base = side == 0 ? CY - dy : CY + dy;
			float tall = side == 0 ? 0.42 : 0.2 * smoothstep(0.25, 0.8, abs(x));
			float u = th * (side == 0 ? 1.0 : -1.0);
			float n = noise(vec2(u * 7.0, float(side) * 9.0) + loop * 1.3);
			float n2 = noise(vec2(u * 19.0, float(side) * 5.0) - loop * 1.7);
			// jagged crystal teeth on top of the soft flame
			float cu = u * 11.0 + float(side) * 40.0, id = floor(cu), tri = 1.0 - abs(fract(cu + (h1(id) - 0.5) * 0.5) - 0.5) * 2.0;
			float beat = 0.55 + 0.45 * sin(TAU_ * (t * (h1(id + 2.0) < 0.5 ? 1.0 : 2.0) + h1(id + 4.0)));
			float teeth = clamp(tri, 0.0, 1.0) * h1(id + 1.0) * beat;
			float top = tall * (0.1 + 0.6 * n * n + 0.3 * n2 * n2 + 0.9 * teeth);
			float k = (base - p.y) / max(top, 0.001);   // 0 at the ground, 1 at the tip
			if (k > -0.12 && k < 1.0) {
				float streak = noise(vec2(u * 34.0 + k * 2.0, k * 3.0) + loop * 2.5);
				float body = (1.0 - smoothstep(0.1, 1.0, k + (streak - 0.5) * 0.9)) * smoothstep(-0.12, 0.0, k);
				float amt = side == 0 ? 0.85 : 0.7;
				o = over(o, 0.5, body * amt * (0.45 + 0.7 * streak));
				o = over(o, 0.95, body * smoothstep(0.62, 0.85, streak) * amt);
				// facets: flat angular patches that flicker, with bright edges
				vec2 fp = vec2(u * 16.0 + k * 3.0, k * 4.0 - u * 5.0);
				float f = h2(floor(fp) + floor(vec2(t * 8.0)));
				float edge = min(fract(fp.x), fract(fp.y));
				float inside = step(0.02, k) * (1.0 - smoothstep(0.55, 0.95, k));
				o = over(o, 0.75, step(0.72, f) * inside * 0.55 * amt);
				o = over(o, 1.0, step(0.72, f) * (1.0 - smoothstep(0.03, 0.12, edge)) * inside * amt);
				o = over(o, 1.0, line_(k - 0.03, 0.07) * (0.5 + 0.5 * n));
			}
		}
	}
	// shards breaking off and rising, mostly from the far side
	for (int i = 0; i < 44; i++) {
		float fi = float(i);
		float th = i < 32 ? 3.14159 + h1(fi) * 3.14159 : h1(fi) * TAU_;
		float far = sin(th) < 0.0 ? 1.0 : 0.35;
		float ph = fract(t + h1(fi + 7.0));
		vec2 c = vec2(cos(th) * RX, CY + sin(th) * RY);
		c += vec2(cos(th) * 0.07 * ph, -(0.1 + 0.62 * h1(fi + 3.0) * far) * ph - 0.06);
		float len = (0.025 + 0.07 * h1(fi + 11.0)) * far * sin(3.14159 * ph);
		vec2 q = p - c;
		vec2 dir = normalize(vec2((h1(fi + 5.0) - 0.5) * 0.8, -1.0));
		float d = abs(dot(q, dir)) / max(len, 0.001) + abs(dot(q, vec2(-dir.y, dir.x))) / max(len * 0.3, 0.001);
		o = over(o, 0.55, (1.0 - smoothstep(0.8, 1.4, d)) * step(0.004, len));
		o = over(o, 1.0, (1.0 - smoothstep(0.35, 0.7, d)) * step(0.004, len));
	}
	return o;
}

void fragment() {
	vec2 p = UV * 2.0 - 1.0;
	COLOR = layer == 0 ? circle_(p) : curtain(p);
}
