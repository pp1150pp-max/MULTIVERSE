// Every effect except the fireball. `fx` picks one, `t` is 0..1 (loops: 0 and 1 are the same picture).
// Writes straight alpha (blend_disabled). "Tinted" effects are grey: 0.5 = skill colour, 1.0 = white
// (the lab recolours them).
shader_type canvas_item;
render_mode blend_disabled;

uniform int fx = 0;
uniform float t = 0.0;

float h1(float n) { return fract(sin(n * 91.345 + 13.73) * 43758.5453); }
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
	float v = 0.0, a = 0.5;
	for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
	return v / 0.94;
}
vec4 over(vec4 d, vec3 c, float a) {
	a = clamp(a, 0.0, 1.0);
	float oa = a + d.a * (1.0 - a);
	return oa <= 0.0 ? vec4(0.0) : vec4((c * a + d.rgb * d.a * (1.0 - a)) / oa, oa);
}
vec4 gry(vec4 d, float v, float a) { return over(d, vec3(v), a); }
float ease(float x) { x = clamp(x, 0.0, 1.0); return 1.0 - pow(1.0 - x, 3.0); }
float out_from(float a, float b, float x) { return 1.0 - smoothstep(a, b, x); }
// distance to segment a-b, and where along it (0..1)
vec2 seg(vec2 p, vec2 a, vec2 b) {
	vec2 pa = p - a, ba = b - a;
	float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
	return vec2(length(pa - ba * h), h);
}
// a spike: thick in the middle, pointed at both ends
float blade(vec2 p, vec2 a, vec2 b, float w) {
	vec2 s = seg(p, a, b);
	float ww = w * sin(3.14159 * clamp(s.y, 0.02, 0.98));
	return out_from(ww * 0.6, ww, s.x);
}
float diamond(vec2 p, vec2 c, vec2 dir, float len, float wid) {
	vec2 q = p - c;
	float u = dot(q, dir), v = dot(q, vec2(-dir.y, dir.x));
	return out_from(0.85, 1.05, abs(u) / len + abs(v) / wid);
}

vec4 slash(vec2 p) {
	vec4 o = vec4(0.0);
	float r = length(p), a = degrees(atan(p.y, p.x));
	float head = mix(-78.0, 72.0, ease(t / 0.45));
	float fade = out_from(0.45, 1.0, t);
	float k = (a <= head && a >= -78.0) ? clamp(1.0 - (head - a) / 130.0, 0.0, 1.0) : 0.0;
	float dr = r - 0.83, w = 0.46 * k + 0.02;
	float body = smoothstep(-w, 0.0, dr) * out_from(0.0, 0.035, dr);
	float streak = 0.6 + 0.8 * noise(vec2(r * 38.0, a * 0.05 - t * 6.0));
	o = gry(o, 0.5, body * sqrt(k) * streak * fade);
	o = gry(o, 1.0, out_from(0.0, 0.07 * k, abs(dr)) * k * fade);
	vec2 hp = vec2(cos(radians(head)), sin(radians(head))) * 0.83;
	o = gry(o, 0.95, out_from(0.0, 0.15, length(p - hp)) * out_from(0.3, 0.6, t));
	return o;
}
vec4 claw(vec2 p) {
	vec4 o = vec4(0.0);
	vec2 dir = normalize(vec2(-0.45, 1.0));
	float fade = out_from(0.5, 1.0, t);
	for (int i = 0; i < 3; i++) {
		float fi = float(i);
		float k = ease((t - fi * 0.07) / 0.28);
		if (k <= 0.0) continue;
		vec2 a = vec2(0.42 + fi * 0.2, -0.62 + abs(fi - 1.0) * 0.06);
		vec2 b = a + dir * (1.25 - abs(fi - 1.0) * 0.15) * k;
		o = gry(o, 0.5, blade(p, a, b, 0.095) * fade);
		o = gry(o, 1.0, blade(p, a, b, 0.032) * fade);
	}
	return o;
}
vec4 smash(vec2 p) {
	vec4 o = vec4(0.0);
	float r = length(p), a = atan(p.y, p.x), k = ease(t / 0.4);
	// cracks in the ground
	for (int i = 0; i < 7; i++) {
		float fi = float(i), ang = fi / 7.0 * 6.2832 + h1(fi) * 0.5;
		float wob = (noise(vec2(r * 9.0, fi * 7.0)) - 0.5) * 0.35;
		float da = abs(mod(a - ang + wob + 3.14159, 6.2832) - 3.14159) * r;
		float len = (0.55 + 0.3 * h1(fi + 3.0)) * k;
		o = over(o, vec3(0.12, 0.08, 0.05), out_from(0.012, 0.03, da) * out_from(len - 0.15, len, r) * out_from(0.7, 1.0, t));
	}
	// dust ring
	float n = fbm(p * 5.0 + vec2(t * 2.0));
	float R = mix(0.2, 0.72, k);
	float dust = out_from(0.02, 0.2, abs(r - R) + (n - 0.5) * 0.35);
	o = over(o, mix(vec3(0.62, 0.5, 0.34), vec3(0.95, 0.85, 0.6), n), dust * out_from(0.25, 0.9, t) * 0.9);
	// chunks thrown up
	for (int i = 0; i < 12; i++) {
		float fi = float(i), ang = h1(fi + 11.0) * 6.2832, sp = 0.45 + 0.45 * h1(fi + 5.0);
		vec2 c = vec2(cos(ang), sin(ang)) * sp * k + vec2(0.0, -sin(3.14159 * clamp(t / 0.7, 0.0, 1.0)) * 0.22);
		o = over(o, vec3(0.45, 0.33, 0.22), diamond(p, c, vec2(cos(ang * 3.0 + t * 9.0), sin(ang * 3.0 + t * 9.0)), 0.06, 0.045) * out_from(0.55, 0.75, t));
	}
	float f = out_from(0.0, 0.3, t);
	o = over(o, vec3(1.0, 0.9, 0.55), out_from(0.05, 0.6, r) * f);
	o = over(o, vec3(1.0, 1.0, 0.92), out_from(0.02, 0.26, r) * f);
	return o;
}
vec4 spin(vec2 p) {
	vec4 o = vec4(0.0);
	float r = length(p), a = atan(p.y, p.x);
	// two blades: half a turn per loop looks identical again
	float k0 = fract((a - t * 3.14159) / 3.14159);
	float k = smoothstep(0.3, 1.0, k0);
	float dr = r - 0.86;
	float body = smoothstep(-0.26 * k - 0.01, 0.0, dr) * out_from(0.0, 0.035, dr);
	o = gry(o, 0.5, body * k);
	o = gry(o, 1.0, out_from(0.0, 0.045 * k, abs(dr)) * k * k);
	float k1 = smoothstep(0.55, 1.0, fract((a - t * 3.14159 + 1.1) / 3.14159));
	o = gry(o, 0.6, out_from(0.0, 0.03, abs(r - 0.6)) * k1 * 0.75);
	o = gry(o, 0.5, out_from(0.3, 0.95, r) * 0.1);
	return o;
}
vec4 execute(vec2 p) {
	vec4 o = vec4(0.0);
	float r = length(p), k = ease((t - 0.18) / 0.55);
	float n = fbm(p * 4.0 + vec2(0.0, t * 3.0));
	float cloud = out_from(0.75, 1.0, r / mix(0.2, 0.66, k) + (n - 0.5) * 1.2);
	float on = step(0.18, t);
	o = over(o, mix(vec3(0.16, 0.02, 0.2), vec3(0.62, 0.2, 0.95), smoothstep(0.35, 0.7, n)), cloud * on * out_from(0.45, 1.0, t));
	o = over(o, vec3(1.0, 0.2, 0.35), out_from(0.0, 0.45, r) * on * out_from(0.2, 0.55, t));
	for (int i = 0; i < 2; i++) {
		float s = i == 0 ? 1.0 : -1.0;
		float g = ease((t - float(i) * 0.08) / 0.18);
		if (g <= 0.0) continue;
		vec2 a = vec2(-0.72 * s, -0.72), b = a + vec2(1.44 * s, 1.44) * g;
		o = over(o, vec3(1.0, 0.1, 0.25), blade(p, a, b, 0.11) * out_from(0.4, 0.75, t));
		o = over(o, vec3(1.0, 0.9, 0.95), blade(p, a, b, 0.035) * out_from(0.4, 0.75, t));
	}
	return o;
}
vec4 flurry(vec2 p) {
	vec4 o = vec4(0.0);
	for (int i = 0; i < 9; i++) {
		float fi = float(i), start = fi * 0.07;
		float g = (t - start) / 0.14;
		if (g <= 0.0 || g >= 2.4) continue;
		float ang = h1(fi) * 6.2832, off = (h1(fi + 9.0) - 0.5) * 0.9;
		vec2 d = vec2(cos(ang), sin(ang)), c = vec2(-d.y, d.x) * off;
		vec2 a = c - d * 0.7, b = a + d * 1.4 * ease(g);
		float al = out_from(1.0, 2.4, g);
		o = gry(o, 0.5, blade(p, a, b, 0.075) * al);
		o = gry(o, 1.0, blade(p, a, b, 0.025) * al);
	}
	float r = length(p);
	o = gry(o, 0.55, out_from(0.0, 0.05, abs(r - 0.9 * ease(t / 0.6))) * out_from(0.3, 0.9, t) * 0.8);
	return o;
}
vec4 shield(vec2 p) {
	vec4 o = vec4(0.0);
	float R = 0.88 * ease(t / 0.25) + 0.001, r = length(p), q = r / R;
	float fade = out_from(0.75, 1.0, t);
	if (q < 1.05) {
		vec2 hx = p * 7.0 / (1.25 - 0.45 * min(q * q, 1.0));
		vec2 s = vec2(1.0, 1.732);
		vec2 a = mod(hx, s) - s * 0.5, b = mod(hx - s * 0.5, s) - s * 0.5;
		vec2 g = dot(a, a) < dot(b, b) ? a : b;
		g = abs(g);
		float edge = 0.5 - max(dot(g, normalize(s)), g.x);
		float inside = out_from(0.98, 1.02, q);
		o = gry(o, 0.55, inside * (0.06 + 0.55 * pow(q, 4.0)) * fade);
		o = gry(o, 0.7, inside * out_from(0.02, 0.09, edge) * q * q * 0.8 * fade);
		float sweep = out_from(0.0, 0.22, abs(p.x + p.y * 0.5 - mix(-1.3, 1.3, fract(t * 2.2))));
		o = gry(o, 1.0, inside * sweep * 0.35 * fade);
	}
	o = gry(o, 0.85, out_from(0.015, 0.06, abs(r - R)) * fade);
	return o;
}
vec4 shockwave(vec2 p) {
	vec4 o = vec4(0.0);
	float r = length(p), a = atan(p.y, p.x), k = ease(t / 0.75), R = mix(0.15, 0.9, k);
	float n = noise(vec2(a * 9.0, t * 4.0));
	float fade = out_from(0.35, 1.0, t);
	float trail = smoothstep(R - 0.35, R, r) * out_from(R, R + 0.02, r);
	o = gry(o, 0.5, trail * (0.45 + 0.6 * n) * fade);
	o = gry(o, 1.0, out_from(0.01, mix(0.08, 0.025, k), abs(r - R)) * fade);
	for (int i = 0; i < 18; i++) {
		float fi = float(i), ang = h1(fi) * 6.2832, d = (0.5 + 0.45 * h1(fi + 2.0)) * k;
		vec2 dir = vec2(cos(ang), sin(ang));
		o = gry(o, 0.75, blade(p, dir * (d - 0.1), dir * d, 0.025) * fade);
	}
	o = gry(o, 1.0, out_from(0.0, 0.45, r) * out_from(0.0, 0.25, t));
	return o;
}
vec4 zap(vec2 p) {
	vec4 o = vec4(0.0);
	float r = length(p), a = atan(p.y, p.x), step_ = floor(t * 12.0);
	float fade = out_from(0.45, 1.0, t);
	o = gry(o, 0.5, out_from(0.05, 0.75, r) * 0.6 * fade);
	for (int i = 0; i < 6; i++) {
		float fi = float(i), ang = (fi + h1(fi + step_ * 3.1)) / 6.0 * 6.2832;
		float wob = (noise(vec2(r * 11.0, fi * 13.0 + step_ * 5.0)) - 0.5) * 0.45;
		float da = (mod(a - ang + 3.14159, 6.2832) - 3.14159) * r + wob * min(r * 2.0, 1.0);
		float len = (0.55 + 0.4 * h1(fi + step_)) * ease(t / 0.2);
		float m = out_from(len - 0.1, len, r) * fade;
		o = gry(o, 0.55, out_from(0.02, 0.085, abs(da)) * m);
		o = gry(o, 1.0, out_from(0.008, 0.028, abs(da)) * m);
	}
	o = gry(o, 1.0, out_from(0.05, 0.3, r) * out_from(0.15, 0.6, t));
	return o;
}
vec4 iceburst(vec2 p) {
	vec4 o = vec4(0.0);
	float r = length(p), k = ease(t / 0.55);
	float n = fbm(p * 5.0 - vec2(t));
	o = over(o, vec3(0.65, 0.86, 1.0), out_from(0.6, 1.0, r / mix(0.2, 0.85, k) + (n - 0.5) * 0.9) * 0.55 * out_from(0.35, 1.0, t));
	o = over(o, vec3(0.85, 0.96, 1.0), out_from(0.01, 0.04, abs(r - 0.9 * k)) * out_from(0.2, 0.6, t));
	for (int i = 0; i < 16; i++) {
		float fi = float(i), ang = (fi + h1(fi) * 0.7) / 16.0 * 6.2832;
		float d = (0.38 + 0.45 * h1(fi + 4.0)) * k + 0.04;
		vec2 dir = vec2(cos(ang), sin(ang)), c = dir * d;
		float len = (0.1 + 0.14 * h1(fi + 8.0)) * out_from(0.55, 1.0, t) + 0.001;
		o = over(o, vec3(0.25, 0.55, 0.9), diamond(p, c, dir, len, len * 0.36));
		o = over(o, vec3(0.85, 0.96, 1.0), diamond(p, c - vec2(0.008, 0.012), dir, len * 0.7, len * 0.18));
	}
	o = over(o, vec3(1.0), out_from(0.05, 0.5, r) * out_from(0.0, 0.25, t));
	return o;
}
vec4 icecage(vec2 p) {
	vec4 o = vec4(0.0);
	float r = length(p), a = atan(p.y, p.x);
	float fade = out_from(0.75, 1.0, t);
	float n = fbm(p * 6.0);
	o = over(o, vec3(0.55, 0.8, 1.0), out_from(0.72, 0.8, r) * (0.18 + 0.4 * smoothstep(0.45, 0.75, n)) * ease(t / 0.25) * fade);
	float frost = abs(sin(a * 9.0 + n * 5.0));
	o = over(o, vec3(0.9, 0.97, 1.0), out_from(0.0, 0.12, frost) * out_from(0.3, 0.85, r) * ease(t / 0.3) * 0.6 * fade);
	for (int i = 0; i < 12; i++) {
		float fi = float(i), ang = fi / 12.0 * 6.2832;
		float g = ease((t - h1(fi) * 0.1) / 0.22);
		vec2 base = vec2(cos(ang), sin(ang)) * 0.68;
		float len = (0.1 + 0.05 * h1(fi + 2.0)) * g + 0.001;
		vec2 c = base - vec2(0.0, len * 0.8);
		o = over(o, vec3(0.22, 0.5, 0.85), diamond(p, c, vec2(0.0, 1.0), len * 1.15, 0.07 * g + 0.001) * fade);
		o = over(o, vec3(0.88, 0.97, 1.0), diamond(p, c - vec2(0.018, 0.0), vec2(0.0, 1.0), len * 0.85, 0.028 * g + 0.001) * fade);
	}
	o = over(o, vec3(1.0), out_from(0.01, 0.05, abs(r - 0.78 * ease(t / 0.3))) * out_from(0.2, 0.5, t));
	return o;
}
vec4 icehit(vec2 p) {
	vec4 o = vec4(0.0);
	float r = length(p), k = ease(t / 0.6);
	o = over(o, vec3(0.6, 0.85, 1.0), out_from(0.1, 0.65, r) * 0.6 * out_from(0.2, 0.8, t));
	for (int i = 0; i < 8; i++) {
		float fi = float(i), ang = (fi + h1(fi) * 0.8) / 8.0 * 6.2832;
		vec2 dir = vec2(cos(ang), sin(ang));
		float len = (0.18 + 0.14 * h1(fi + 8.0)) * out_from(0.5, 1.0, t) + 0.001;
		vec2 c = dir * (0.2 + 0.5 * h1(fi + 4.0)) * k;
		o = over(o, vec3(0.25, 0.55, 0.9), diamond(p, c, dir, len, len * 0.38));
		o = over(o, vec3(0.9, 0.98, 1.0), diamond(p, c, dir, len * 0.65, len * 0.18));
	}
	o = over(o, vec3(1.0), out_from(0.03, 0.35, r) * out_from(0.0, 0.4, t));
	return o;
}
vec4 hit(vec2 p) {
	vec4 o = vec4(0.0);
	float r = length(p), k = ease(t / 0.55);
	float fade = out_from(0.4, 1.0, t);
	o = gry(o, 0.5, out_from(0.08, 0.6, r) * 0.65 * out_from(0.1, 0.65, t));
	for (int i = 0; i < 11; i++) {
		float fi = float(i), ang = (fi + h1(fi)) / 11.0 * 6.2832;
		vec2 dir = vec2(cos(ang), sin(ang));
		float far = (0.4 + 0.55 * h1(fi + 3.0)) * k;
		o = gry(o, 0.7, blade(p, dir * max(0.0, far - 0.35 * fade), dir * far, 0.055) * fade);
	}
	o = gry(o, 1.0, out_from(0.03, 0.3, r) * out_from(0.05, 0.45, t));
	return o;
}
vec4 lockon(vec2 p) {
	vec4 o = vec4(0.0);
	float k = ease(t / 0.4), R = mix(0.88, 0.52, k), r = length(p);
	float fade = out_from(0.7, 1.0, t), turn = (1.0 - k) * 1.8;
	vec2 q = mat2(vec2(cos(turn), sin(turn)), vec2(-sin(turn), cos(turn))) * p;
	vec3 red = vec3(1.0, 0.28, 0.34);
	float gaps = smoothstep(0.1, 0.2, abs(sin(atan(q.y, q.x) * 2.0)));
	o = over(o, red, out_from(0.03, 0.055, abs(r - R)) * (1.0 - gaps * 0.0) * fade);
	o = over(o, red, out_from(0.015, 0.03, abs(r - R * 0.55)) * gaps * fade);
	for (int i = 0; i < 4; i++) {
		float ang = float(i) * 1.5708;
		vec2 d = vec2(cos(ang), sin(ang));
		o = over(o, red, out_from(0.025, 0.045, seg(q, d * (R - 0.18), d * (R + 0.14)).x) * fade);
	}
	o = over(o, vec3(1.0, 0.9, 0.9), out_from(0.03, 0.09, r) * fade);
	o = over(o, vec3(1.0, 0.6, 0.6), out_from(0.1, 0.6, r) * out_from(0.0, 0.18, abs(t - 0.45)));
	return o;
}
// value noise that repeats every `per` cells vertically, so scrolling it loops
float pnoise(vec2 p, float per) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	float y0 = mod(i.y, per), y1 = mod(i.y + 1.0, per);
	return mix(mix(h2(vec2(i.x, y0)), h2(vec2(i.x + 1.0, y0)), f.x), mix(h2(vec2(i.x, y1)), h2(vec2(i.x + 1.0, y1)), f.x), f.y);
}
vec4 flame(vec2 p) {
	vec4 o = vec4(0.0);
	float n = pnoise(vec2(p.x * 3.5, p.y * 3.0 + t * 6.0), 6.0) * 0.65 + pnoise(vec2(p.x * 7.0, p.y * 6.0 + t * 12.0), 12.0) * 0.35;
	float up = clamp((0.55 - p.y) / 1.35, 0.0, 1.0);   // 0 at the base, 1 at the tip
	float wid = 0.62 * (1.0 - up * 0.85) * smoothstep(-0.05, 0.12, up + 0.04);
	float d = abs(p.x + (n - 0.5) * 0.7 * up) / max(wid, 0.001) + (n - 0.5) * 1.4 * (0.35 + up);
	float heat = 1.15 - d * 0.55 - up * 0.65 + (n - 0.5) * 0.6;
	vec3 c = mix(vec3(0.7, 0.1, 0.02), vec3(1.0, 0.42, 0.03), smoothstep(0.1, 0.4, heat));
	c = mix(c, vec3(1.0, 0.78, 0.18), smoothstep(0.42, 0.7, heat));
	c = mix(c, vec3(1.0, 0.96, 0.8), smoothstep(0.75, 1.0, heat));
	o = over(o, vec3(1.0, 0.4, 0.05), out_from(0.2, 0.95, length((p - vec2(0.0, 0.35)) * vec2(1.0, 1.7))) * 0.55);
	o = over(o, c, out_from(0.7, 1.05, d) * out_from(0.52, 0.72, p.y) * smoothstep(-1.0, -0.75, p.y));
	return o;
}
vec4 blizzard(vec2 p) {
	vec4 o = vec4(0.0);
	float r = length(p), a = atan(p.y, p.x);
	vec2 loop = vec2(cos(t * 6.2832), sin(t * 6.2832)) * 0.5;
	float sw = a + r * 4.0;
	float n = fbm(vec2(cos(sw), sin(sw)) * 1.6 + loop + vec2(r * 3.0));
	o = over(o, vec3(0.75, 0.9, 1.0), smoothstep(0.38, 0.8, n) * out_from(0.65, 0.95, r) * 0.45);
	o = over(o, vec3(0.88, 0.96, 1.0), out_from(0.008, 0.03, abs(r - 0.9)) * (0.45 + 0.5 * n));
	for (int i = 0; i < 46; i++) {
		float fi = float(i), rr = 0.14 + 0.74 * h1(fi);
		float turns = rr < 0.5 ? 2.0 : 1.0;
		float ang = h1(fi + 20.0) * 6.2832 + t * 6.2832 * turns;
		vec2 c = vec2(cos(ang), sin(ang)) * rr, tail = vec2(cos(ang - 0.18 / rr * 0.7), sin(ang - 0.18 / rr * 0.7)) * rr;
		o = over(o, vec3(0.9, 0.97, 1.0), out_from(0.004, 0.02, seg(p, tail, c).x) * 0.55 * seg(p, tail, c).y);
		o = over(o, vec3(1.0), out_from(0.01, 0.022 + 0.02 * h1(fi + 7.0), length(p - c)));
	}
	return o;
}
vec4 storm(vec2 p) {
	vec4 o = vec4(0.0);
	float r = length(p), tau = t * 6.2832;
	vec2 loop = vec2(cos(tau), sin(tau)) * 0.45;
	o = over(o, vec3(0.45, 0.55, 0.85), out_from(0.008, 0.03, abs(r - 0.9)) * 0.6);
	for (int i = 0; i < 26; i++) {   // rain
		float fi = float(i);
		vec2 base = vec2(h1(fi) * 1.5 - 0.75, h1(fi + 5.0) * 0.9 - 0.3);
		float ph = fract(t * 2.0 + h1(fi + 9.0));
		vec2 c = base + vec2(-0.08, 0.45) * ph;
		o = over(o, vec3(0.7, 0.83, 1.0), out_from(0.004, 0.012, seg(p, c, c + vec2(-0.025, 0.13)).x) * sin(ph * 3.14159) * step(r, 0.9));
	}
	float n = fbm(p * 3.2 + loop);
	float cloud = out_from(0.75, 1.1, length((p - vec2(0.0, -0.22)) * vec2(1.05, 1.9)) / 0.8 + (n - 0.5) * 1.1);
	float f1 = max(0.0, 1.0 - abs(t - 0.2) * 14.0), f2 = max(0.0, 1.0 - abs(t - 0.68) * 14.0);
	vec3 cc = mix(vec3(0.14, 0.15, 0.24), vec3(0.4, 0.43, 0.6), smoothstep(0.4, 0.75, fbm(p * 5.0 - loop)));
	cc += vec3(0.6, 0.7, 0.9) * (f1 * out_from(0.0, 0.5, length(p - vec2(-0.3, -0.25))) + f2 * out_from(0.0, 0.5, length(p - vec2(0.32, -0.2))));
	o = over(o, min(cc, vec3(1.0)), cloud * 0.82);
	return o;
}
vec4 orb(vec2 p) {
	vec4 o = vec4(0.0);
	float r = length(p), a = atan(p.y, p.x), step_ = floor(t * 16.0);
	o = gry(o, 0.5, out_from(0.2, 0.95, r) * 0.55);
	for (int i = 0; i < 5; i++) {
		float fi = float(i), ang = (fi + h1(fi * 7.0 + step_)) / 5.0 * 6.2832;
		float wob = (noise(vec2(r * 10.0, fi * 13.0 + step_ * 5.0)) - 0.5) * 0.4;
		float da = (mod(a - ang + 3.14159, 6.2832) - 3.14159) * r + wob * min(r * 2.0, 1.0);
		float m = out_from(0.6, 0.88, r);
		o = gry(o, 0.6, out_from(0.015, 0.07, abs(da)) * m);
		o = gry(o, 1.0, out_from(0.006, 0.022, abs(da)) * m);
	}
	o = gry(o, 0.75, out_from(0.24, 0.4, r));
	o = gry(o, 1.0, out_from(0.14, 0.27, r));
	return o;
}
vec4 sun(vec2 p) {
	vec4 o = vec4(0.0);
	float r = length(p), a = atan(p.y, p.x), tau = t * 6.2832;
	vec2 loop = vec2(cos(tau), sin(tau)) * 0.6;
	float n = fbm(vec2(cos(a), sin(a)) * 3.2 + loop + vec2(r * 2.0));
	float reach = 0.56 + n * 0.55;
	float corona = out_from(0.5, reach, r) * smoothstep(0.42, 0.52, r);
	o = over(o, mix(vec3(0.95, 0.25, 0.02), vec3(1.0, 0.75, 0.2), smoothstep(0.35, 0.75, n)), corona);
	o = over(o, vec3(1.0, 0.95, 0.75), out_from(0.012, 0.045, abs(r - 0.5)));
	o = over(o, vec3(0.08, 0.0, 0.03), out_from(0.4, 0.49, r) * 0.45);
	return o;
}

// ---- mage basic attack, after "Anatomy Of A Projectile": build-up at the hand -> comet head with a
// trail, spiky aura, wind cone and specks -> impact. Everything points along +x (the lab rotates it). ----
// a comet head: round nose at c, tapering to a point `len` behind it
float comet(vec2 p, vec2 c, float rad, float len) {
	vec2 q = p - c;
	float w = q.x > 0.0 ? sqrt(max(0.0, rad * rad - q.x * q.x)) : rad * clamp(1.0 + q.x / len, 0.0, 1.0);
	return out_from(w * 0.75, w + 0.004, abs(q.y)) * step(-len, q.x) * step(q.x, rad);
}
// build-up + launch: spiral arms curl in, flash, ring, wind curls flaring forward
vec4 mcast(vec2 p) {
	vec4 o = vec4(0.0);
	float r = length(p), a = atan(p.y, p.x);
	float bu = clamp(t / 0.28, 0.0, 1.0), go = clamp((t - 0.25) / 0.75, 0.0, 1.0);
	if (t < 0.32) {                                   // two spiral arms winding into the hand
		for (int i = 0; i < 2; i++) {
			float ph = a + float(i) * 3.14159 + t * 14.0;
			float sr = fract((ph + 12.5664) / 6.2832 * 0.5) * 1.2 * (1.0 - bu * 0.7);
			float d = abs(r - mod(ph / 6.2832 * 0.35, 0.35) - 0.25 * (1.0 - bu));
			o = gry(o, 0.5, out_from(0.01, 0.05, d) * out_from(0.2, 0.85, r) * smoothstep(0.0, 0.3, bu) * out_from(0.25, 0.32, t) * 0.8);
		}
		o = gry(o, 1.0, out_from(0.0, 0.06 + 0.1 * bu, r) * bu * 0.9);
	}
	float fl = out_from(0.0, 0.18, t - 0.25) * step(0.25, t);   // launch flash
	o = gry(o, 0.5, out_from(0.0, 0.6, r) * fl * 0.7);
	o = gry(o, 1.0, out_from(0.0, 0.2, r) * fl);
	o = gry(o, 1.0, max(blade(p, vec2(-0.5, 0.0) * fl, vec2(0.75, 0.0) * fl, 0.09 * fl), blade(p, vec2(0.0, -0.35) * fl, vec2(0.0, 0.35) * fl, 0.06 * fl)));
	float R = 0.12 + 0.75 * ease(go);                  // ring
	o = gry(o, 1.0, out_from(0.0, 0.02 + 0.02 * (1.0 - go), abs(r - R)) * step(0.25, t) * out_from(0.3, 1.0, go));
	for (int i = 0; i < 2; i++) {                      // wind curls: arcs flaring forward from the hand
		float sd = float(i) * 2.0 - 1.0, k = ease(go * 1.4);
		vec2 a0 = vec2(0.05, sd * 0.02), a1 = vec2(0.42, sd * 0.12) * k, a2 = vec2(0.75, sd * 0.4) * k;
		float m = out_from(0.15, 0.6, go) * step(0.25, t);
		o = gry(o, 0.5, max(blade(p, a0, a1 + vec2(0.001), 0.06), blade(p, a1, a2 + vec2(0.001), 0.05)) * m * 0.8);
		o = gry(o, 1.0, max(blade(p, a0, a1 + vec2(0.001), 0.022), blade(p, a1, a2 + vec2(0.001), 0.018)) * m);
	}
	return o;
}
// in flight (loop): head at x 0.62
vec4 mbolt(vec2 p) {
	vec4 o = vec4(0.0);
	float tau = t * 6.2832, x = p.x, jf = floor(t * 8.0);
	vec2 hd = vec2(0.62, (h1(jf * 3.1) - 0.5) * 0.02);  // jitter
	float u = clamp((x + 0.95) / 1.57, 0.0, 1.0);
	float w = 0.13 * pow(u, 0.8) * step(x, 0.64);
	float yy = abs(p.y - hd.y + sin(x * 6.0 + tau) * 0.012 * u);
	float n = noise(vec2(x * 9.0 + cos(tau) * 1.5, p.y * 20.0 + sin(tau) * 1.5));
	o = gry(o, 0.5, out_from(w * 0.4, w + 0.001, yy) * (0.55 + 0.6 * n) * 0.85 * sqrt(u) * smoothstep(-0.95, -0.6, x));
	o = gry(o, 1.0, out_from(0.0, w * 0.32 + 0.004, yy) * u * u * step(x, 0.5));
	// wind cone: two thin arcs hugging the nose and flaring back
	for (int i = 0; i < 2; i++) {
		float sd = float(i) * 2.0 - 1.0, fl = 0.75 + 0.25 * sin(tau * 3.0 + float(i) * 2.0);
		vec2 a0 = hd + vec2(0.17, sd * 0.03), a1 = hd + vec2(0.0, sd * 0.17) * fl, a2 = hd + vec2(-0.3, sd * 0.26) * fl;
		o = gry(o, 0.5, max(blade(p, a0, a1, 0.045), blade(p, a1, a2, 0.04)) * 0.7);
		o = gry(o, 1.0, max(blade(p, a0, a1, 0.016), blade(p, a1, a2, 0.012)) * 0.9);
	}
	// spiky aura: short spikes round the head, new set every few frames
	for (int i = 0; i < 9; i++) {
		float fi = float(i), ang = 3.14159 + (h1(fi + jf * 7.0) - 0.5) * 4.4;
		vec2 dir = vec2(cos(ang), sin(ang));
		float r0 = 0.1 + 0.03 * h1(fi * 3.0 + jf), r1 = r0 + 0.05 + 0.08 * h1(fi + 11.0 + jf);
		o = gry(o, 0.6, blade(p, hd + dir * r0, hd + dir * r1, 0.022) * 0.45);
	}
	o = gry(o, 0.5, out_from(0.05, 0.3, length(p - hd)) * 0.75);
	o = gry(o, 1.0, comet(p, hd + vec2(0.05, 0.0), 0.085, 0.3));
	o = gry(o, 0.62, comet(p, hd + vec2(0.035, 0.0), 0.04, 0.12));   // the eye
	for (int i = 0; i < 14; i++) {
		float fi = float(i), ph = fract(h1(fi) + t);
		vec2 c = vec2(0.5 - ph * 1.45, hd.y + (h1(fi + 3.0) - 0.5) * (0.06 + 0.36 * ph));
		o = gry(o, 1.0, out_from(0.004, 0.014, seg(p, c, c + vec2(0.08, 0.0)).x) * (1.0 - ph));
	}
	return o;
}
// impact: flash star, two rings (second one late), forward wind cone, spikes, specks
vec4 mpop(vec2 p) {
	vec4 o = vec4(0.0);
	float r = length(p), k = ease(t / 0.5), fade = out_from(0.35, 1.0, t);
	o = gry(o, 0.5, out_from(0.0, 0.55 * k + 0.1, r) * 0.6 * out_from(0.0, 0.6, t));
	o = gry(o, 1.0, out_from(0.0, 0.025, abs(r - (0.12 + 0.6 * k))) * out_from(0.15, 0.6, t));
	float k2 = ease((t - 0.15) / 0.6);
	o = gry(o, 0.75, out_from(0.0, 0.015, abs(r - (0.1 + 0.78 * k2))) * step(0.15, t) * out_from(0.4, 0.95, t) * 0.8);
	for (int i = 0; i < 2; i++) {                      // wind cone thrown forward
		float sd = float(i) * 2.0 - 1.0, kk = ease(t / 0.45);
		vec2 a0 = vec2(0.0, sd * 0.05), a1 = vec2(0.45, sd * 0.3) * kk, a2 = vec2(0.95, sd * 0.42) * kk;
		float m = out_from(0.3, 0.8, t);
		o = gry(o, 0.5, max(blade(p, a0, a1 + vec2(0.001), 0.07), blade(p, a1, a2 + vec2(0.001), 0.05)) * m * 0.7);
		o = gry(o, 1.0, max(blade(p, a0, a1 + vec2(0.001), 0.022), blade(p, a1, a2 + vec2(0.001), 0.015)) * m);
	}
	for (int i = 0; i < 16; i++) {
		float fi = float(i);
		float ang = (h1(fi) - 0.5) * (i < 10 ? 2.2 : 6.2832);
		vec2 dir = vec2(cos(ang), sin(ang));
		float len = 0.35 + 0.45 * h1(fi + 4.0);
		float r0 = 0.08 + len * ease(t / 0.6), r1 = r0 + (0.25 + 0.3 * h1(fi + 9.0)) * (1.0 - 0.8 * t);
		o = gry(o, 0.5, blade(p, dir * r0, dir * r1, 0.06) * fade * 0.8);
		o = gry(o, 1.0, blade(p, dir * r0, dir * r1, 0.02) * fade);
	}
	float sk = out_from(0.0, 0.55, t), s = 0.62 * sk * (0.6 + 0.4 * ease(t / 0.12));
	o = gry(o, 1.0, max(blade(p, vec2(-s, 0.0), vec2(s, 0.0), 0.1 * sk), blade(p, vec2(0.0, -s * 0.7), vec2(0.0, s * 0.7), 0.08 * sk)));
	o = gry(o, 1.0, out_from(0.0, 0.13 * sk + 0.001, r));
	return o;
}
// a thin ring left behind along the path (drawn squashed across the path by the lab)
vec4 mring(vec2 p) {
	vec4 o = vec4(0.0);
	float r = length(p), k = ease(t);
	o = gry(o, 0.5, out_from(0.0, 0.06, abs(r - (0.3 + 0.6 * k))) * out_from(0.2, 1.0, t) * 0.7);
	o = gry(o, 1.0, out_from(0.0, 0.02, abs(r - (0.3 + 0.6 * k))) * out_from(0.2, 1.0, t));
	return o;
}

// ---- VFX library (skill lab tab "คลัง VFX"): pieces to build new projectiles from. Heads point +x,
// have no trail (the lab draws the trail along the real path). ----
vec4 hround(vec2 p) {   // weak: a plain soft orb
	vec4 o = vec4(0.0);
	float r = length(p), fl = 1.0 + 0.08 * sin(t * 6.2832 * 2.0);
	o = gry(o, 0.5, out_from(0.1, 0.62 * fl, r) * 0.75);
	o = gry(o, 0.8, out_from(0.2, 0.32 * fl, r));
	o = gry(o, 1.0, out_from(0.1, 0.2, r));
	return o;
}
vec4 hpoint(vec2 p) {   // stronger: pointed and a little stretched
	vec4 o = vec4(0.0);
	float fl = 1.0 + 0.06 * sin(t * 6.2832 * 2.0);
	o = gry(o, 0.5, out_from(0.05, 0.5 * fl, length((p - vec2(0.05, 0.0)) * vec2(0.8, 1.4))) * 0.75);
	o = gry(o, 1.0, comet(p, vec2(0.3, 0.0), 0.15, 0.75));
	o = gry(o, 0.65, comet(p, vec2(0.26, 0.0), 0.06, 0.3));
	return o;
}
vec4 hcomet(vec2 p) {   // strongest: comet + jitter + spiky aura + wind cone
	vec4 o = vec4(0.0);
	float tau = t * 6.2832, jf = floor(t * 8.0);
	vec2 hd = vec2(0.25, (h1(jf * 3.1) - 0.5) * 0.04);
	for (int i = 0; i < 2; i++) {
		float sd = float(i) * 2.0 - 1.0, fl = 0.75 + 0.25 * sin(tau * 3.0 + float(i) * 2.0);
		vec2 a0 = hd + vec2(0.34, sd * 0.06), a1 = hd + vec2(0.0, sd * 0.34) * fl, a2 = hd + vec2(-0.6, sd * 0.52) * fl;
		o = gry(o, 0.5, max(blade(p, a0, a1, 0.09), blade(p, a1, a2, 0.08)) * 0.7);
		o = gry(o, 1.0, max(blade(p, a0, a1, 0.03), blade(p, a1, a2, 0.024)) * 0.9);
	}
	for (int i = 0; i < 9; i++) {
		float fi = float(i), ang = 3.14159 + (h1(fi + jf * 7.0) - 0.5) * 4.4;
		vec2 dir = vec2(cos(ang), sin(ang));
		float r0 = 0.2 + 0.06 * h1(fi * 3.0 + jf), r1 = r0 + 0.1 + 0.16 * h1(fi + 11.0 + jf);
		o = gry(o, 0.6, blade(p, hd + dir * r0, hd + dir * r1, 0.045) * 0.45);
	}
	o = gry(o, 0.5, out_from(0.1, 0.6, length(p - hd)) * 0.75);
	o = gry(o, 1.0, comet(p, hd + vec2(0.1, 0.0), 0.17, 0.6));
	o = gry(o, 0.62, comet(p, hd + vec2(0.07, 0.0), 0.08, 0.24));
	return o;
}
vec4 hstar(vec2 p) {    // bursts in every direction on impact, so the head already points every way
	vec4 o = vec4(0.0);
	float r = length(p), a = atan(p.y, p.x) + t * 6.2832 / 5.0;
	float spike = pow(abs(cos(a * 2.5)), 6.0);
	o = gry(o, 0.5, out_from(0.1, 0.55, r) * 0.6);
	o = gry(o, 0.7, out_from(0.0, 0.05, r - (0.22 + 0.42 * spike)) * 0.9);
	o = gry(o, 1.0, out_from(0.0, 0.03, r - (0.12 + 0.3 * spike)));
	o = gry(o, 1.0, out_from(0.05, 0.12, r));
	return o;
}
vec4 mburst(vec2 p) {   // muzzle with a forward burst (+x) and a shorter backward one
	vec4 o = vec4(0.0);
	float r = length(p), k = ease(t / 0.4), fade = out_from(0.25, 0.8, t);
	o = gry(o, 1.0, out_from(0.0, 0.22, r) * out_from(0.0, 0.25, t));
	for (int i = 0; i < 14; i++) {
		float fi = float(i), back = step(9.0, fi);
		float ang = (h1(fi) - 0.5) * mix(0.9, 1.2, back) + back * 3.14159;
		vec2 dir = vec2(cos(ang), sin(ang));
		float len = mix(0.5 + 0.45 * h1(fi + 4.0), 0.25 + 0.25 * h1(fi + 4.0), back);
		float r0 = 0.05 + len * k * 0.6, r1 = r0 + len * 0.55 * (1.0 - t);
		o = gry(o, 0.5, blade(p, dir * r0, dir * r1, 0.07) * fade * 0.8);
		o = gry(o, 1.0, blade(p, dir * r0, dir * r1, 0.024) * fade);
	}
	for (int i = 0; i < 2; i++) {
		float sd = float(i) * 2.0 - 1.0;
		vec2 a0 = vec2(0.05, sd * 0.03), a1 = vec2(0.5, sd * 0.22) * k, a2 = vec2(0.92, sd * 0.5) * k;
		o = gry(o, 0.5, max(blade(p, a0, a1 + vec2(0.001), 0.07), blade(p, a1, a2 + vec2(0.001), 0.05)) * out_from(0.1, 0.5, t) * 0.6);
	}
	return o;
}
vec4 dust(vec2 p) {     // a poof of dust thrown out of the way of a low projectile (not tinted)
	vec4 o = vec4(0.0);
	float r = length(p), k = ease(t);
	float n = fbm(p * 3.0 + vec2(t * 1.5, 7.0));
	float cloud = out_from(0.3, 0.9, r / (0.35 + 0.55 * k) + (n - 0.5) * 0.9);
	o = over(o, mix(vec3(0.45, 0.4, 0.34), vec3(0.85, 0.8, 0.72), smoothstep(0.3, 0.8, n)), cloud * out_from(0.3, 1.0, t) * 0.85);
	return o;
}
vec4 fizz(vec2 p) {     // ran out of range: shrinks to a point, a few specks, a puff
	vec4 o = vec4(0.0);
	float r = length(p), k = ease(t / 0.5);
	o = gry(o, 0.5, out_from(0.0, 0.5 * (1.0 - k) + 0.02, r) * out_from(0.3, 0.7, t) * 0.7);
	o = gry(o, 1.0, out_from(0.0, 0.2 * (1.0 - k) + 0.01, r) * out_from(0.2, 0.55, t));
	for (int i = 0; i < 8; i++) {
		float fi = float(i), ang = h1(fi) * 6.2832;
		vec2 c = vec2(cos(ang), sin(ang)) * (0.1 + 0.55 * ease(t) * (0.5 + 0.5 * h1(fi + 2.0))) + vec2(0.0, -0.25 * t * t);
		o = gry(o, 1.0, out_from(0.0, 0.035 * (1.0 - t), length(p - c)) * out_from(0.5, 1.0, t));
	}
	return o;
}
vec4 omni(vec2 p) {     // impact for a star head: even spikes all round, two rings
	vec4 o = vec4(0.0);
	float r = length(p), k = ease(t / 0.5), fade = out_from(0.35, 1.0, t);
	o = gry(o, 0.5, out_from(0.0, 0.6 * k + 0.1, r) * 0.5 * out_from(0.0, 0.6, t));
	o = gry(o, 1.0, out_from(0.0, 0.025, abs(r - (0.12 + 0.75 * k))) * out_from(0.15, 0.7, t));
	o = gry(o, 0.75, out_from(0.0, 0.015, abs(r - (0.1 + 0.55 * ease((t - 0.12) / 0.6)))) * step(0.12, t) * out_from(0.4, 0.9, t));
	for (int i = 0; i < 12; i++) {
		float fi = float(i), ang = fi / 12.0 * 6.2832 + 0.2;
		vec2 dir = vec2(cos(ang), sin(ang));
		float len = mod(fi, 2.0) < 0.5 ? 0.85 : 0.55;
		float r0 = 0.08 + len * ease(t / 0.55), r1 = r0 + 0.3 * (1.0 - 0.8 * t) * len;
		o = gry(o, 0.5, blade(p, dir * r0, dir * r1, 0.07) * fade * 0.8);
		o = gry(o, 1.0, blade(p, dir * r0, dir * r1, 0.025) * fade);
	}
	o = gry(o, 1.0, out_from(0.0, 0.2 * out_from(0.0, 0.4, t) + 0.001, r));
	return o;
}
vec4 zone(vec2 p) {     // what an impact can leave behind: a lingering circle on the ground (loop)
	vec4 o = vec4(0.0);
	float r = length(p), a = atan(p.y, p.x), tau = t * 6.2832;
	vec2 loop = vec2(cos(tau), sin(tau)) * 0.5;
	float n = fbm(vec2(cos(a + r * 3.0), sin(a + r * 3.0)) * 1.8 + loop + vec2(r * 2.0));
	o = gry(o, 0.5, smoothstep(0.35, 0.8, n) * out_from(0.6, 0.9, r) * 0.55);
	o = gry(o, 0.5, out_from(0.4, 0.9, r) * 0.2);
	o = gry(o, 1.0, out_from(0.006, 0.025, abs(r - 0.88)));
	o = gry(o, 0.8, out_from(0.004, 0.014, abs(r - 0.74)) * 0.8);
	for (int i = 0; i < 8; i++) {
		float ang = float(i) / 8.0 * 6.2832 + tau / 8.0;
		o = gry(o, 1.0, out_from(0.012, 0.03, length(p - vec2(cos(ang), sin(ang)) * 0.81)));
	}
	return o;
}

// ---- "Three-Hit Tom" (VFX library card): heart bolts x2, then a flower that fires spikes ----
float dot2(vec2 v) { return dot(v, v); }
float sd_heart(vec2 q) {  // q: y up, tip at (0,0), top near y 1
	q.x = abs(q.x);
	if (q.y + q.x > 1.0) return sqrt(dot2(q - vec2(0.25, 0.75))) - 0.35355;
	return sqrt(min(dot2(q - vec2(0.0, 1.0)), dot2(q - 0.5 * max(q.x + q.y, 0.0)))) * sign(q.x - q.y);
}
float heart_at(vec2 p, vec2 c, float s) { return sd_heart(vec2(p.x - c.x, c.y - p.y) / s + vec2(0.0, 0.55)) * s; }
vec4 theart(vec2 p) {   // heart head with a thin ring, pulsing (loop)
	vec4 o = vec4(0.0);
	float r = length(p), fl = 1.0 + 0.07 * sin(t * 6.2832 * 2.0);
	o = gry(o, 0.5, out_from(0.05, 0.6 * fl, r) * 0.75);
	o = gry(o, 0.8, out_from(0.0, 0.022, abs(r - 0.66 * fl)) * 0.9);
	float d = heart_at(p, vec2(0.0), 0.5 * fl);
	o = gry(o, 0.55, out_from(0.0, 0.07, d));
	o = gry(o, 1.0, out_from(-0.07, -0.01, d));
	return o;
}
vec4 tpop(vec2 p) {     // heart hit: flash, ring, little hearts thrown out
	vec4 o = vec4(0.0);
	float r = length(p), k = ease(t / 0.5), fade = out_from(0.3, 1.0, t);
	o = gry(o, 0.5, out_from(0.0, 0.08, abs(r - (0.15 + 0.68 * k))) * 0.5 * out_from(0.2, 0.8, t));
	o = gry(o, 1.0, out_from(0.0, 0.025, abs(r - (0.15 + 0.68 * k))) * out_from(0.2, 0.8, t));
	for (int i = 0; i < 8; i++) {
		float fi = float(i), ang = fi / 8.0 * 6.2832 + h1(fi) * 0.5;
		vec2 dir = vec2(cos(ang), sin(ang));
		float r0 = 0.1 + 0.5 * ease(t / 0.45), r1 = r0 + 0.28 * (1.0 - t);
		o = gry(o, 1.0, blade(p, dir * r0, dir * r1, 0.03) * out_from(0.1, 0.6, t));
	}
	for (int i = 0; i < 6; i++) {
		float fi = float(i), ang = fi / 6.0 * 6.2832 + 0.5 + h1(fi + 3.0) * 0.6;
		vec2 c = vec2(cos(ang), sin(ang)) * (0.12 + (0.45 + 0.2 * h1(fi)) * ease(t)) + vec2(0.0, -0.15 * t);
		float d = heart_at(p, c, 0.1 * (1.0 - 0.5 * t));
		o = gry(o, 0.55, out_from(0.0, 0.03, d) * fade);
		o = gry(o, 1.0, out_from(-0.02, 0.0, d) * fade);
	}
	o = gry(o, 1.0, out_from(0.0, 0.32 * out_from(0.0, 0.3, t) + 0.001, r));
	return o;
}
vec4 tbloom(vec2 p) {   // crimson flower: opens, turns, glows in the middle, then folds away
	vec4 o = vec4(0.0);
	float r = length(p), open = ease(t / 0.3), shut = out_from(0.72, 1.0, t), rot = t * 0.7;
	float sz = open * (0.75 + 0.25 * shut);
	for (int layer = 0; layer < 2; layer++) {
		float back = 1.0 - float(layer), L = (back > 0.5 ? 0.62 : 0.92) * sz, W = (back > 0.5 ? 0.24 : 0.3) * sz;
		for (int i = 0; i < 5; i++) {
			float ang = (float(i) + 0.5 * back) / 5.0 * 6.2832 - 1.5708 + rot * (back > 0.5 ? -0.5 : 1.0);
			vec2 dir = vec2(cos(ang), sin(ang)), nrm = vec2(-dir.y, dir.x);
			float u = dot(p, dir), v = dot(p, nrm);
			float k = clamp(u / max(L, 1e-4), 0.0, 1.0);
			v -= 0.12 * W / 0.3 * k * k;   // petals curl a little
			float w = W * pow(sin(3.14159 * k), 0.75) * (1.0 - 0.35 * k);
			float m = out_from(w * 0.8, w + 0.004, abs(v)) * step(0.0, u) * step(u, L);
			float edge = smoothstep(0.3, 1.0, abs(v) / max(w, 1e-4));
			o = gry(o, mix(back > 0.5 ? 0.4 : 0.5, 0.3, edge), m * shut);
			o = gry(o, 0.85, out_from(0.0, 0.012, abs(v)) * m * shut * 0.5 * (1.0 - k));
		}
	}
	float core = out_from(0.0, 0.22 * sz + 0.001, r);
	o = gry(o, 1.0, core * shut);
	for (int i = 0; i < 4; i++) {
		float ang = float(i) / 4.0 * 3.14159 + t * 2.0;
		vec2 dir = vec2(cos(ang), sin(ang));
		o = gry(o, 1.0, blade(p, -dir * 0.35 * sz, dir * 0.35 * sz, 0.02) * shut * (0.5 + 0.5 * sin(t * 30.0 + float(i))));
	}
	for (int i = 0; i < 10; i++) {
		float fi = float(i), ang = h1(fi) * 6.2832 + t * 1.5;
		vec2 c = vec2(cos(ang), sin(ang)) * (0.3 + 0.55 * fract(h1(fi + 5.0) + t * 1.2));
		o = gry(o, 1.0, out_from(0.0, 0.02, length(p - c)) * shut * open * 0.9);
	}
	return o;
}
vec4 tspike(vec2 p) {   // one spike for a trail: tail at x -0.95, sharp head at x +0.95, barbed edges (loop)
	vec4 o = vec4(0.0);
	float u = clamp((p.x + 0.95) / 1.9, 0.0, 1.0);
	float W = 0.16 * pow(u, 1.4) * pow(clamp((1.0 - u) / 0.16, 0.0, 1.0), 0.7);
	float saw = fract(u * 7.0 - t), barb = 1.0 + 0.8 * saw * smoothstep(0.15, 0.55, u) * step(u, 0.85);
	float side = step(0.0, p.y) * 2.0 - 1.0;
	float wb = W * mix(1.0, barb, step(0.5, fract(u * 3.5 + side * 0.25)));
	float body = out_from(wb * 0.8, wb + 0.004, abs(p.y)) * step(-0.95, p.x) * step(p.x, 0.95) * smoothstep(0.0, 0.3, u);
	o = gry(o, mix(0.3, 0.45, out_from(0.3, 0.9, abs(p.y) / max(wb, 1e-4))), body);
	o = gry(o, 1.0, out_from(0.006, 0.02, abs(p.y)) * smoothstep(0.35, 0.85, u) * step(u, 0.985));
	o = gry(o, 0.5, out_from(0.0, 0.22, length(p - vec2(0.76, 0.0))) * 0.55);
	o = gry(o, 1.0, out_from(0.0, 0.07 * (0.85 + 0.15 * sin(t * 6.2832 * 2.0)), length((p - vec2(0.78, 0.0)) * vec2(0.6, 1.0))));
	return o;
}

// ---- Three-Hit Tom themes (VFX library): s 0 skull, 1 star, 2 crystal. Each has a head, a hit, a big finisher ----
float sd_box(vec2 q, vec2 b) { vec2 d = abs(q) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
float sd_cranium(vec2 q) { return min(length(q - vec2(0.0, -0.12)) - 0.46, sd_box(q - vec2(0.0, 0.12), vec2(0.3, 0.16)) - 0.04); }
float sd_jaw(vec2 q) { return sd_box(q - vec2(0.0, 0.36), vec2(0.22, 0.1)) - 0.05; }
float sd_eyes(vec2 q) { return min(length((q - vec2(-0.18, 0.03)) * vec2(1.0, 0.85)), length((q - vec2(0.18, 0.03)) * vec2(1.0, 0.85))) - 0.13; }
float sd_star5(vec2 p, float r, float rf) {   // points up (p y down)
	p.y = -p.y;
	const vec2 k1 = vec2(0.809016994, -0.587785252), k2 = vec2(-0.809016994, -0.587785252);
	p.x = abs(p.x);
	p -= 2.0 * max(dot(k1, p), 0.0) * k1;
	p -= 2.0 * max(dot(k2, p), 0.0) * k2;
	p.x = abs(p.x); p.y -= r;
	vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
	float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
	return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}
float sd_crys(vec2 q) { q = abs(q); return (q.x / 0.3 + q.y / 0.62 - 1.0) * 0.26; }
// the theme's shape, about 0.6 across at scale 1 (inside < 0)
float sd_shape(int s, vec2 q) {
	if (s == 0) return min(sd_cranium(q), sd_jaw(q));
	if (s == 1) return sd_star5(q, 0.55, 0.45);
	return sd_crys(q);
}
float shape_at(int s, vec2 p, vec2 c, float k) { return sd_shape(s, (p - c) / k) * k; }
vec4 shape_fill(vec4 o, int s, vec2 p, vec2 c, float k, float a) {   // body, eyes or facets, bright middle
	float d = shape_at(s, p, c, k);
	vec2 q = (p - c) / k;
	if (s == 0) {
		float eyes = out_from(0.0, 0.02, sd_eyes(q)) + out_from(0.0, 0.02, sd_crys((q - vec2(0.0, 0.2)) * vec2(2.6, 3.4)) * 0.3);
		o = gry(o, mix(0.95, 0.62, smoothstep(-0.15, 0.0, d / k)), out_from(0.0, 0.03, d) * a);
		o = gry(o, 0.15, eyes * out_from(0.0, 0.03, d) * a);
		o = gry(o, 0.75, out_from(0.0, 0.05, min(length(q - vec2(-0.18, 0.04)), length(q - vec2(0.18, 0.04)))) * a);
	} else if (s == 1) {
		o = gry(o, 0.55, out_from(0.0, 0.035, d) * a);
		o = gry(o, 1.0, out_from(-0.09 * k, -0.01, d) * a);
	} else {
		o = gry(o, 0.5, out_from(0.0, 0.03, d) * a);
		float facet = max(out_from(0.006, 0.02, abs(q.x)) * step(q.y, 0.1), out_from(0.006, 0.02, abs(q.y + 0.12 - abs(q.x) * 0.6)));
		o = gry(o, 0.8, out_from(-0.06 * k, 0.0, d) * a * 0.6);
		o = gry(o, 1.0, facet * out_from(0.0, 0.01, d) * a);
	}
	return o;
}
vec4 shead(vec2 p, int s) {   // head (loop)
	vec4 o = vec4(0.0);
	float r = length(p), tau = t * 6.2832, fl = 1.0 + 0.07 * sin(tau * 2.0);
	o = gry(o, 0.5, out_from(0.05, 0.62 * fl, r) * 0.7);
	vec2 c = vec2(0.0);
	float rot = 0.0;
	if (s == 0) {   // ghost flames licking off the back of the skull
		float n = fbm(vec2(p.x * 3.0 + tau * 0.0, p.y * 3.0) + vec2(cos(tau), sin(tau)) * 0.6);
		o = gry(o, 0.5, smoothstep(0.45, 0.75, n) * out_from(0.2, 0.75, length(p - vec2(-0.15, 0.0))) * 0.8);
	}
	if (s == 1) { float a = tau / 5.0; p = mat2(vec2(cos(a), sin(a)), vec2(-sin(a), cos(a))) * p; }
	if (s == 2) o = gry(o, 0.8, out_from(0.0, 0.02, abs(r - 0.6 * fl)) * 0.6);
	o = shape_fill(o, s, p, c, 0.62 * fl, 1.0);
	return o;
}
vec4 spop(vec2 p, int s) {    // hit: flash, ring, small copies of the shape thrown out
	vec4 o = vec4(0.0);
	float r = length(p), k = ease(t / 0.5), fade = out_from(0.3, 1.0, t);
	float ring = 0.15 + 0.68 * k;
	o = gry(o, 0.5, out_from(0.0, 0.08, abs(r - ring)) * 0.5 * out_from(0.2, 0.8, t));
	o = gry(o, 1.0, out_from(0.0, 0.022, abs(r - ring)) * out_from(0.2, 0.8, t));
	int n = s == 2 ? 10 : 6;
	for (int i = 0; i < 10; i++) {
		if (i >= n) break;
		float fi = float(i), ang = fi / float(n) * 6.2832 + 0.4 + h1(fi + 3.0) * 0.6;
		vec2 dir = vec2(cos(ang), sin(ang));
		if (s == 2) {   // crystal: shards fly straight out
			float r0 = 0.1 + 0.6 * ease(t / 0.5);
			o = gry(o, 0.6, blade(p, dir * r0, dir * (r0 + 0.22 * (1.0 - t)), 0.07) * fade);
			o = gry(o, 1.0, blade(p, dir * r0, dir * (r0 + 0.22 * (1.0 - t)), 0.02) * fade);
		} else {
			vec2 c = dir * (0.12 + (0.45 + 0.2 * h1(fi)) * ease(t)) + vec2(0.0, s == 0 ? -0.3 * t : 0.0);
			o = shape_fill(o, s, p, c, 0.17 * (1.0 - 0.5 * t), fade);
		}
	}
	if (s == 1) for (int i = 0; i < 4; i++) {   // star: a cross of rays
		float ang = float(i) * 1.5708 + 0.785 * step(1.5, float(i));
		vec2 dir = vec2(cos(ang), sin(ang));
		o = gry(o, 1.0, blade(p, -dir * 0.9 * k, dir * 0.9 * k, 0.03) * out_from(0.0, 0.5, t));
	}
	o = gry(o, 1.0, out_from(0.0, 0.32 * out_from(0.0, 0.3, t) + 0.001, r));
	return o;
}
vec4 sbig(vec2 p, int s) {    // finisher: appears, fires (t 0.3-0.65), goes away
	vec4 o = vec4(0.0);
	float r = length(p), in_ = ease(t / 0.25), shut = out_from(0.72, 1.0, t), fire = smoothstep(0.28, 0.36, t) * out_from(0.6, 0.75, t);
	if (s == 0) {   // big skull: ghost fire round it, jaw drops while it fires, eyes blaze
		float shake = fire * 0.015 * sin(t * 140.0);
		vec2 q = (p - vec2(shake, 0.05)) / max(0.75 * in_ * (0.85 + 0.15 * shut), 1e-3);
		float n = fbm(vec2(atan(p.y, p.x) * 1.6, r * 3.0 - t * 6.0));
		o = gry(o, 0.5, smoothstep(0.4, 0.75, n) * out_from(0.3, 0.8, r) * shut * in_ * 0.9);
		float jaw = sd_jaw(q - vec2(0.0, 0.16 * fire)), cr = sd_cranium(q), d = min(cr, jaw);
		float body = out_from(0.0, 0.03, d * 0.75) * shut;
		o = gry(o, mix(0.95, 0.6, smoothstep(-0.15, 0.0, d)), body);
		float eyes = out_from(0.0, 0.02, sd_eyes(q)) + out_from(0.0, 0.02, sd_crys((q - vec2(0.0, 0.2)) * vec2(2.6, 3.4)) * 0.3);
		o = gry(o, 0.15, eyes * body);
		o = gry(o, 1.0, out_from(0.0, 0.06 + 0.06 * fire, min(length(q - vec2(-0.18, 0.04)), length(q - vec2(0.18, 0.04)))) * shut);
		o = gry(o, 1.0, out_from(0.0, 0.18, length(q - vec2(0.0, 0.42 + 0.08 * fire))) * fire);   // light from the open mouth
	} else if (s == 1) {   // big star: spins in, rays turn behind it, little stars orbit
		float a = t * 5.0 - (1.0 - in_) * 3.0;
		vec2 q = mat2(vec2(cos(a), sin(a)), vec2(-sin(a), cos(a))) * p;
		for (int i = 0; i < 10; i++) {
			float ang = float(i) / 10.0 * 6.2832 - t * 2.0;
			vec2 dir = vec2(cos(ang), sin(ang));
			o = gry(o, 0.5, blade(p, dir * 0.2, dir * (0.55 + 0.35 * mod(float(i), 2.0) + 0.1 * fire), 0.05) * shut * in_ * 0.7);
		}
		o = gry(o, 0.5, out_from(0.1, 0.75, r) * shut * in_ * 0.6);
		o = shape_fill(o, 1, q, vec2(0.0), 0.95 * in_ * (0.9 + 0.1 * shut + 0.08 * fire), shut);
		for (int i = 0; i < 5; i++) {
			float ang = float(i) / 5.0 * 6.2832 + t * 4.0;
			o = shape_fill(o, 1, p, vec2(cos(ang), sin(ang)) * 0.78 * in_, 0.12, shut * in_);
		}
	} else {   // crystal cluster grows up out of the ground, glints, then shatters
		vec2 base = vec2(0.0, 0.55);
		float burst = smoothstep(0.7, 1.0, t);
		for (int i = 0; i < 5; i++) {
			float fi = float(i), ang = -1.5708 + (fi - 2.0) * 0.42;
			vec2 dir = vec2(cos(ang), sin(ang)), nrm = vec2(-dir.y, dir.x);
			float grow = ease((t - fi * 0.04) / 0.25), len = (fi == 2.0 ? 0.95 : 0.6 + 0.12 * h1(fi)) * grow;
			vec2 c = base + dir * (len * 0.5 + burst * 0.5) + vec2(0.0, burst * burst * 0.3);
			vec2 q = vec2(dot(p - c, nrm), -dot(p - c, dir)) / max(len, 1e-3) * 1.24;
			float d = sd_crys(q) * len / 1.24;
			float m = out_from(0.0, 0.015, d) * (1.0 - burst) * step(0.02, len);
			o = gry(o, 0.45, m);
			o = gry(o, 0.75, out_from(-0.04, 0.0, d) * m * 0.5);
			o = gry(o, 1.0, out_from(0.004, 0.015, abs(q.x)) * m * 0.9);
			float glint = out_from(0.0, 0.05, abs(q.y + 0.6 - 1.4 * fract(t * 1.6 + fi * 0.2)));   // light running up each crystal
			o = gry(o, 1.0, glint * m * 0.8);
		}
		o = gry(o, 1.0, out_from(0.0, 0.25, length(p - base)) * fire);
		o = gry(o, 0.5, out_from(0.0, 0.5, length((p - base) * vec2(1.0, 2.5))) * shut * in_ * 0.5);
	}
	return o;
}

void fragment() {
	vec2 p = UV * 2.0 - 1.0;
	vec4 o = vec4(0.0);
	if (fx == 0) o = slash(p);
	else if (fx == 1) o = claw(p);
	else if (fx == 2) o = smash(p);
	else if (fx == 3) o = spin(p);
	else if (fx == 4) o = execute(p);
	else if (fx == 5) o = flurry(p);
	else if (fx == 6) o = shield(p);
	else if (fx == 7) o = shockwave(p);
	else if (fx == 8) o = zap(p);
	else if (fx == 9) o = iceburst(p);
	else if (fx == 10) o = icecage(p);
	else if (fx == 11) o = icehit(p);
	else if (fx == 12) o = hit(p);
	else if (fx == 13) o = lockon(p);
	else if (fx == 14) o = flame(p);
	else if (fx == 15) o = blizzard(p);
	else if (fx == 16) o = storm(p);
	else if (fx == 17) o = orb(p);
	else if (fx == 18) o = sun(p);
	else if (fx == 19) o = mcast(p);
	else if (fx == 20) o = mbolt(p);
	else if (fx == 21) o = mpop(p);
	else if (fx == 22) o = mring(p);
	else if (fx == 23) o = hround(p);
	else if (fx == 24) o = hpoint(p);
	else if (fx == 25) o = hcomet(p);
	else if (fx == 26) o = hstar(p);
	else if (fx == 27) o = mburst(p);
	else if (fx == 28) o = dust(p);
	else if (fx == 29) o = fizz(p);
	else if (fx == 30) o = omni(p);
	else if (fx == 31) o = zone(p);
	else if (fx == 32) o = theart(p);
	else if (fx == 33) o = tpop(p);
	else if (fx == 34) o = tbloom(p);
	else if (fx == 35) o = tspike(p);
	else if (fx < 45) {
		int k = (fx - 36) % 3, th = (fx - 36) / 3;
		if (k == 0) o = shead(p, th);
		else if (k == 1) o = spop(p, th);
		else o = sbig(p, th);
	}
	COLOR = o;
}
