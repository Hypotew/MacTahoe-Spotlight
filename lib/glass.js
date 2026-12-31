// MacTahoe Spotlight: Liquid Glass background
// SPDX-License-Identifier: GPL-3.0-or-later
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import St from 'gi://St';

const BLUR_RADIUS = 36;
// The blur is computed on a larger area than the glass, so that its edges have
// real neighbours to mix with.
const BLUR_MARGIN = 48;

// The tint grows from the first amount over a black backdrop to the second one
// over a white backdrop, which keeps the text readable on both.
const LOOKS = {
    dark: {tint: [0.09, 0.09, 0.11], amounts: [0.42, 0.82], saturation: 1.5, rim: 0.5},
    light: {tint: [1, 1, 1], amounts: [0.74, 0.5], saturation: 1.6, rim: 0.9},
};

const DECLARATIONS = `
uniform vec2 glass_size;
uniform vec2 glass_texture;
uniform float glass_radius;
uniform vec3 glass_tint;
uniform vec2 glass_tint_amounts;
uniform float glass_saturation;
uniform float glass_rim;

// Width of the curved edge, and how far it bends the image, in pixels.
const float BEVEL = 24.0;
const float BEND = 34.0;

// Signed distance to the rounded rectangle: negative inside.
float glass_distance(vec2 p) {
    vec2 q = abs(p) - glass_size * 0.5 + glass_radius;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - glass_radius;
}

// Clutter renders effects into a texture 3 px larger than the actor: 2 px before
// it and 1 px after it.
vec2 glass_offset() {
    return (glass_texture - glass_size) * 2.0 / 3.0;
}

vec3 glass_sample(vec2 p) {
    vec2 inside = clamp(p + glass_size * 0.5, vec2(1.0), glass_size - 1.0);
    return texture2D(cogl_sampler0, (inside + glass_offset()) / glass_texture).rgb;
}
`;

const CODE = `
vec2 p = cogl_tex_coord_in[0].st * glass_texture - glass_offset() - glass_size * 0.5;
float d = glass_distance(p);
vec2 normal = vec2(
    glass_distance(p + vec2(1.0, 0.0)) - glass_distance(p - vec2(1.0, 0.0)),
    glass_distance(p + vec2(0.0, 1.0)) - glass_distance(p - vec2(0.0, 1.0)));
normal /= max(length(normal), 0.001);

// The edge is curved like a lens: the closer to the rim, the more it bends.
// Colours bend by slightly different amounts, as they do through real glass.
float edge = clamp(1.0 + d / BEVEL, 0.0, 1.0);
float bend = (1.0 - sqrt(1.0 - edge * edge)) * BEND;
vec3 color = vec3(
    glass_sample(p - normal * bend * 0.92).r,
    glass_sample(p - normal * bend).g,
    glass_sample(p - normal * bend * 1.08).b);

float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
color = clamp(mix(vec3(luma), color, glass_saturation), 0.0, 1.0);
color = mix(color, glass_tint, mix(glass_tint_amounts.x, glass_tint_amounts.y, luma));

// Light comes from the top left and also catches the opposite edge.
float facing = abs(dot(normal, normalize(vec2(-0.45, -0.9))));
float rim = smoothstep(-1.8, -0.4, d) * (0.25 + 0.75 * facing * facing);
float glow = edge * edge * 0.10 * facing;
color = mix(color, vec3(1.0), clamp(rim * glass_rim + glow * glass_rim, 0.0, 1.0));

float mask = 1.0 - smoothstep(-0.5, 0.5, d);
cogl_color_out = vec4(color, 1.0) * mask * cogl_color_in.a;
`;

const GlassEffect = GObject.registerClass(
class SpotlightGlassEffect extends Clutter.ShaderEffect {
    vfunc_get_static_snippet() {
        const snippet = Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, DECLARATIONS, null);
        snippet.set_replace(CODE);
        return snippet;
    }

    // Setting a uniform repaints the effect, so only do it for a new value.
    setUniform(name, ...values) {
        this._values ??= new Map();
        const key = values.join();
        if (this._values.get(name) === key)
            return;
        this._values.set(name, key);
        this.set_uniform_float(`glass_${name}`, values.length, values);
    }

    vfunc_paint_target(node, paintContext) {
        const [valid, width, height] = this.get_target_size();
        if (valid) {
            const scale = this.get_actor().get_resource_scale();
            this.setUniform('texture', width / scale, height / scale);
        }
        super.vfunc_paint_target(node, paintContext);
    }
});

// Shows what lies behind it, blurred and bent like through a slab of glass.
// It paints a live copy of the windows instead of reading the screen back, so
// it never picks up its own pixels and looks the same in screenshots.
export const Glass = GObject.registerClass(
class SpotlightGlass extends St.Widget {
    _init(radius) {
        super._init({clip_to_allocation: true, reactive: false});

        this._backdrop = new Clutter.Actor({clip_to_allocation: true});
        this._backdrop.add_effect(new Shell.BlurEffect({
            mode: Shell.BlurMode.ACTOR,
            radius: BLUR_RADIUS,
            brightness: 1,
        }));
        this._clone = new Clutter.Clone();
        this._backdrop.add_child(this._clone);
        this.add_child(this._backdrop);

        this._effect = new GlassEffect();
        this._effect.setUniform('radius', radius);
        this.add_effect(this._effect);
        this.setTheme('dark');
    }

    setTheme(theme) {
        const look = LOOKS[theme];
        this._effect.setUniform('tint', ...look.tint);
        this._effect.setUniform('tint_amounts', ...look.amounts);
        this._effect.setUniform('saturation', look.saturation);
        this._effect.setUniform('rim', look.rim);
    }

    // The copy only exists while the glass is on screen.
    setLive(live) {
        this._clone.source = live ? global.window_group : null;
    }

    // Tells which point of the stage the top left corner of the glass covers.
    setOrigin(x, y) {
        this._clone.set_translation(BLUR_MARGIN - x, BLUR_MARGIN - y, 0);
    }

    // Takes the size of the panel without ever influencing it.
    vfunc_get_preferred_width(_forHeight) {
        return [0, 0];
    }

    vfunc_get_preferred_height(_forWidth) {
        return [0, 0];
    }

    vfunc_allocate(box) {
        this.set_allocation(box);
        const [width, height] = box.get_size();
        this._effect.setUniform('size', width, height);

        const area = new Clutter.ActorBox();
        area.set_origin(-BLUR_MARGIN, -BLUR_MARGIN);
        area.set_size(width + 2 * BLUR_MARGIN, height + 2 * BLUR_MARGIN);
        this._backdrop.allocate(area);
    }
});
