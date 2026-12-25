import type { Look } from "./look";
import { ball, block, carve, join, limb, mirrored, ring, type Shape, type V3 } from "./sculpt";
import { blend, ease, lit, mix, STUFF, tone, type Part, type Weights } from "./skeleton";

const onHead = (): Weights => [["head", 1]];

/** Locks of hair for each style, on top of the cap of hair that all of them share. */
function hairLocks(style: Look["hairstyle"]): Shape[] {
  const locks: Shape[] = [], sides = [-1, 1];
  const lock = (a: V3, m: V3, c: V3, ra: number, rb: number) => locks.push(limb(a, m, ra, (ra + rb) / 2), limb(m, c, (ra + rb) / 2, rb));
  /** Hair combed back over the head, to a knot at `end`. */
  const combed = (end: V3) => {
    for (let i = 0; i < 13; i++) {
      const angle = mix(-1.9, 1.9, i / 12);
      lock([Math.sin(angle) * 0.076, 1.712 + Math.cos(angle) * 0.032, Math.cos(angle) * 0.076 - 0.004], [Math.sin(angle) * 0.060, 1.762, Math.cos(angle) * 0.040 - 0.030], end, 0.0125, 0.0165);
    }
    for (const side of sides) lock([side * 0.070, 1.715, 0.050], [side * 0.082, 1.660, 0.040], [side * 0.077, 1.590, 0.034], 0.0075, 0.0022);
  };
  if (style === "tousled") {
    for (let i = 0; i < 9; i++) {
      const t = i / 8, x = mix(-0.062, 0.066, t), wave = Math.sin(i * 2.7) * 0.007;
      lock([x * 0.62 - 0.014, 1.768 + wave, 0.022], [x * 0.94 + 0.006, 1.790 - Math.abs(x) * 0.30 + wave * 1.6, 0.066], [x * 1.05 + 0.026, 1.738 - Math.abs(x) * 0.36 + wave * 2.2, 0.098 - Math.abs(x) * 0.42], 0.0190, 0.0040);
    }
    for (let i = 0; i < 12; i++) {
      const angle = i / 12 * Math.PI * 2, back = Math.max(0, -Math.cos(angle)), rise = Math.sin(i * 3.3) * 0.010;
      lock([Math.sin(angle) * 0.026, 1.776, Math.cos(angle) * 0.026 - 0.012], [Math.sin(angle) * 0.062, 1.784 + rise * 1.3, Math.cos(angle) * 0.062 - 0.018],
        [Math.sin(angle + 0.45) * 0.098, 1.728 - back * 0.03 + rise * 1.6, Math.cos(angle + 0.45) * 0.098 - 0.018], 0.0210, 0.0042);
    }
    for (let i = 0; i < 9; i++) {
      const angle = mix(-1.35, 1.35, i / 8) + Math.PI, dip = Math.sin(i * 1.9) * 0.008;
      lock([Math.sin(angle) * 0.080, 1.700, Math.cos(angle) * 0.088 - 0.012], [Math.sin(angle) * 0.089, 1.640 + dip, Math.cos(angle) * 0.098 - 0.012],
        [Math.sin(angle) * 0.075, 1.565 + dip + Math.abs(i - 4) * 0.006, Math.cos(angle) * 0.086 - 0.020], 0.0200, 0.0050);
    }
    for (const side of sides) lock([side * 0.079, 1.690, 0.024], [side * 0.083, 1.652, 0.022], [side * 0.080, 1.612, 0.016], 0.0110, 0.0030);
  } else if (style === "short") {
    // Parted on one side and brushed across.
    for (let i = 0; i < 8; i++) {
      const z = mix(0.070, -0.060, i / 7);
      lock([-0.046, 1.760 - Math.abs(z) * 0.20, z], [0.012, 1.790 - Math.abs(z) * 0.24, z + 0.012], [0.074, 1.742 - Math.abs(z) * 0.16, z + 0.006], 0.0125, 0.0070);
      lock([-0.046, 1.760 - Math.abs(z) * 0.20, z], [-0.066, 1.752 - Math.abs(z) * 0.18, z], [-0.082, 1.712, z * 0.95], 0.0115, 0.0060);
    }
    for (const side of sides) lock([side * 0.079, 1.690, 0.022], [side * 0.081, 1.662, 0.020], [side * 0.079, 1.638, 0.016], 0.0085, 0.0030);
  } else if (style === "bun") {
    combed([0, 1.758, -0.088]);
    locks.push(ball([0, 1.782, -0.092], [0.046, 0.043, 0.044]), ring([0, 1.768, -0.084], 0.030, 0.030, 0.003, 0.007));
  } else if (style === "ponytail") {
    combed([0, 1.722, -0.102]);
    lock([0, 1.722, -0.112], [0, 1.700, -0.158], [0.006, 1.610, -0.166], 0.0190, 0.0300);
    lock([0.006, 1.610, -0.166], [0.008, 1.530, -0.156], [0.002, 1.440, -0.142], 0.0290, 0.0060);
    locks.push(ring([0, 1.722, -0.118], 0.018, 0.018, 0.004, 0.007));
  } else if (style === "long") {
    for (let i = 0; i < 15; i++) {
      const angle = mix(-1.95, 1.95, i / 14) + Math.PI, back = Math.max(0, -Math.cos(angle)), wave = Math.sin(i * 2.3) * 0.006;
      lock([Math.sin(angle) * 0.040, 1.768, Math.cos(angle) * 0.044 - 0.012], [Math.sin(angle) * 0.076, 1.712, Math.cos(angle) * 0.088 - 0.012], [Math.sin(angle) * 0.080 + wave, 1.610, Math.cos(angle) * 0.088 - 0.018], 0.0150, 0.0165);
      lock([Math.sin(angle) * 0.080 + wave, 1.610, Math.cos(angle) * 0.088 - 0.018], [Math.sin(angle) * 0.084 - wave, 1.530, Math.cos(angle) * 0.084 - 0.030], [Math.sin(angle) * 0.088, 1.462 - back * 0.040 + wave, Math.cos(angle) * 0.076 - 0.042], 0.0165, 0.0060);
    }
    for (const side of sides) lock([side * 0.006, 1.772, 0.036], [side * 0.052, 1.748, 0.066], [side * 0.078, 1.680, 0.044], 0.0110, 0.0100);
  } else if (style === "curly") {
    for (let i = 0; i < 64; i++) {
      // Points spread evenly over a ball, without those over the face.
      const up = 1 - (i + 0.5) / 64 * 1.55, angle = i * 2.39996, out = Math.sqrt(Math.max(0, 1 - up * up));
      const x = Math.sin(angle) * out, z = Math.cos(angle) * out;
      if (z > 0.30 && up < 0.62) continue;
      const size = 0.0235 + Math.sin(i * 1.7) * 0.0035;
      locks.push(ball([x * 0.097, 1.690 + up * 0.108, z * 0.104 - 0.014], [size, size, size]));
    }
  }
  return locks;
}

/** Face, eyes, brows, hair and hat. The eyes and brows come second and third. */
export function headParts(look: Look): Part[] {
  const both = (shape: Shape) => mirrored(shape), woman = look.body === "woman";
  const eye: V3 = [0.0315, 1.649, 0.0755], eyeball = 0.0128;
  const lid = carve(ball(eye, [0.0152, 0.0144, 0.0143]), block([0.0315, 1.6474, 0.0905], [0.0136, 0.0050, 0.014], 0.0046), 0.0022);
  const face = join(0.030,
    ball([0, 1.676, -0.008], [0.0765, 0.0935, 0.0935]),
    limb([0, 1.612, 0.018], [0, woman ? 1.567 : 1.564, woman ? 0.054 : 0.056], woman ? 0.0505 : 0.0530, woman ? 0.0225 : 0.0250),
    both(ball([0.037, 1.614, 0.043], [0.025, 0.026, 0.029])),
  );
  const brow = both(limb([0.014, 1.6665, woman ? 0.0808 : 0.0820], [0.048, 1.6680, 0.0640], woman ? 0.0078 : 0.0085, 0.0075));
  const nose = join(0.010, limb([0, 1.655, 0.0870], [0, 1.622, 0.1015], 0.0066, woman ? 0.0088 : 0.0098), both(ball([0.0092, 1.6185, 0.0930], [0.0068, 0.0060, 0.0085])));
  const sockets = both(ball([0.0320, 1.6490, 0.0960], [0.0200, 0.0125, 0.0190]));
  const lips = join(0.003, both(limb([0, 1.5862, 0.0805], [0.0205, 1.5872, 0.0700], 0.0044, 0.0018)), both(limb([0, 1.5778, 0.0790], [0.0160, 1.5815, 0.0720], 0.0056, 0.0024)));
  const ear = both(carve(ball([0.0790, 1.640, -0.010], [0.0105, 0.0290, 0.0185]), ball([0.0890, 1.643, -0.004], [0.0070, 0.0170, 0.0100]), 0.004));
  const skull = join(0.006, carve(join(0.014, face, brow), sockets, 0.012), both(lid), ear);
  const thick = woman ? 0.90 : 1, neck = limb([0, 1.46, -0.020], [0, 1.600, -0.012], 0.0530 * thick, 0.0480 * thick);
  const head = join(0.022, join(0.009, join(0.012, skull, nose), lips), neck);
  const skin = tone(look.skin), lip = tone(look.lips), blush = blend(skin, tone("#c4563f"), 0.28);
  const headPart: Part = {
    shape: head, low: [-0.10, 1.45, -0.11], high: [0.10, 1.785, 0.125], cell: 0.0045,
    paint: (x, y, z) => {
      const mouth = Math.max(0, 1 - Math.hypot(x / 0.0225, (y - 1.5828) / 0.0088)) * ease(0.066, 0.074, z);
      const cheek = Math.max(0, 1 - Math.hypot((Math.abs(x) - 0.043) / 0.026, (y - 1.610) / 0.022)) * ease(0.02, 0.05, z);
      const tip = Math.max(0, 1 - Math.hypot(x / 0.016, (y - 1.622) / 0.014, (z - 0.108) / 0.02));
      return [blend(blend(skin, blush, Math.min(1, cheek * 1.1 + tip * 0.7)), lip, Math.min(1, mouth * 1.7)), STUFF.skin];
    },
    bones: (_x, y) => { const t = ease(1.535, 1.590, y), low = ease(1.46, 1.515, y); return [["chest", (1 - t) * (1 - low)], ["neck", (1 - t) * low], ["head", t]]; },
  };
  const white = tone("#ece8e2"), iris = tone(look.eyes), pupil = tone("#0c0a0a");
  const eyesPart: Part = {
    shape: both(ball(eye, [eyeball, eyeball, eyeball])), low: [-0.048, 1.632, 0.06], high: [0.048, 1.666, 0.092], cell: 0.0024, flat: true,
    paint: (x, y, z) => {
      const off = Math.hypot(Math.abs(x) - eye[0], y - eye[1] - 0.0005) / eyeball;
      return [z < eye[2] ? white : off < 0.27 ? pupil : off < 0.60 ? lit(iris, off > 0.53 ? 0.4 : 0.75 + off * 0.8) : white, STUFF.eye];
    },
    bones: onHead,
  };
  const arch = woman ? 0.0022 : 0, fine = woman ? 0.82 : 1;
  const eyebrows = both(join(0.004, limb([0.0165, 1.6700, 0.0905], [0.0340, 1.6748 + arch, 0.0842], 0.0034 * fine, 0.0034 * fine), limb([0.0340, 1.6748 + arch, 0.0842], [0.0500, 1.6690, 0.0695], 0.0034 * fine, 0.0016)));
  const lashes = both(limb([0.0200, 1.6570, 0.0885], [0.0445, 1.6560, 0.0815], 0.0014, woman ? 0.0022 : 0.0018));
  const hair = tone(look.hair), tips = blend(hair, tone("#a9713c"), 0.30);
  const browPart: Part = {
    shape: (x, y, z) => Math.min(eyebrows(x, y, z), lashes(x, y, z)), low: [-0.056, 1.648, 0.060], high: [0.056, 1.686, 0.100], cell: 0.0022, flat: true,
    paint: () => [lit(hair, 0.8), STUFF.hair], bones: onHead,
  };
  const result = [headPart, eyesPart, browPart];

  const strands = (x: number, y: number, z: number): [ReturnType<typeof tone>, number] => {
    const strand = Math.sin(Math.atan2(x, z + 0.01) * 46 + y * 60) * 0.5 + 0.5;
    return [lit(blend(hair, tips, strand * 0.55 * ease(1.62, 1.78, y)), 0.82 + strand * 0.30), STUFF.hair];
  };
  if (look.hairstyle !== "bald") {
    const cap = carve(ball([0, 1.682, -0.014], [0.0850, 0.0985, 0.1000]),
      join(0.02, block([0, 1.612, 0.082], [0.066, 0.096, 0.072], 0.03), both(block([0.088, 1.612, 0.020], [0.035, 0.052, 0.044], 0.02)), block([0, 1.52, 0], [0.2, 0.052, 0.2], 0.01)), 0.012);
    const grown = join(0.012, cap, ...hairLocks(look.hairstyle));
    // A hat presses the hair under it flat.
    const pressed: Shape = look.hat === "none" ? grown : (x, y, z) => Math.max(grown(x, y, z), Math.min(y - 1.712, Math.hypot(x, z + 0.012) * 0.9 + (y - 1.682) - 0.082));
    const falls = look.hairstyle === "long" || look.hairstyle === "ponytail";
    result.push({ shape: pressed, low: [-0.135, falls ? 1.38 : 1.53, falls ? -0.21 : -0.155], high: [0.135, 1.845, 0.125], cell: 0.0058, paint: strands,
      bones: falls ? (_x, y) => { const t = ease(1.44, 1.60, y); return [["head", t], ["neck", (1 - t) * 0.5], ["chest", (1 - t) * 0.5]]; } : onHead });
  }
  if (look.beard !== "none") {
    const moustache = both(join(0.004, limb([0.003, 1.5975, 0.0985], [0.0190, 1.5945, 0.0850], 0.0058, 0.0052), limb([0.0190, 1.5945, 0.0850], [0.0300, 1.5850, 0.0710], 0.0050, 0.0026)));
    const grown: Shape = (x, y, z) => face(x, y, z) - 0.0085 - Math.sin(x * 420) * Math.sin(y * 380) * 0.0010;
    const jaw = join(0.01, block([0, 1.560, 0.050], [0.062, 0.034, 0.060], 0.022), both(block([0.062, 1.610, 0.012], [0.018, 0.042, 0.020], 0.012)), ball([0, 1.553, 0.070], [0.030, 0.026, 0.030]));
    const beard = carve((x, y, z) => Math.max(grown(x, y, z), jaw(x, y, z)), ball([0, 1.5830, 0.088], [0.0235, 0.0105, 0.030]), 0.004);
    result.push({ shape: look.beard === "full" ? join(0.004, beard, moustache) : moustache, low: [-0.088, 1.515, -0.03], high: [0.088, 1.655, 0.118], cell: 0.0050, paint: strands, bones: onHead });
  }
  if (look.hat !== "none") result.push(hatPart(look));
  return result;
}

function hatPart(look: Look): Part {
  const color = tone(look.hatColor), band = tone(look.trim), dark = lit(color, 0.6);
  if (look.hat === "straw") {
    // A brim that dips in front and behind, a soft crown and a ribbon.
    const crown = join(0.012, ball([0, 1.738, -0.012], [0.094, 0.088, 0.102]), limb([0, 1.722, -0.012], [0, 1.738, -0.012], 0.094, 0.090));
    const brim: Shape = (x, y, z) => {
      const out = Math.hypot(x, (z + 0.012) * 0.96), dip = 1.722 - ease(0.10, 0.21, out) * 0.016 + Math.sin(Math.atan2(x, z) * 2 + 1.57) * out * 0.06;
      return Math.max(Math.abs(y - dip) - 0.0045, out - 0.196) * 0.8;
    };
    return {
      shape: (x, y, z) => Math.max(join(0.01, crown, brim)(x, y, z), 1.700 - y), low: [-0.21, 1.685, -0.23], high: [0.21, 1.84, 0.21], cell: 0.0075, bones: onHead,
      paint: (x, y, z) => {
        const out = Math.hypot(x, z + 0.012), weave = Math.sin(out * 700) * Math.sin(Math.atan2(x, z) * 60) * 0.08 + 1;
        return [y > 1.727 && y < 1.752 && out < 0.112 ? band : lit(color, weave), STUFF.cloth];
      },
    };
  }
  if (look.hat === "beanie") {
    const knit = (x: number, y: number, z: number) => Math.sin(Math.atan2(x, z) * 34) * 0.0014 * ease(1.84, 1.78, y);
    const wool = join(0.006, ball([0, 1.712, -0.016], [0.097, 0.112, 0.111]), ring([0, 1.704, -0.012], 0.089, 0.099, 0.014, 0.0095));
    return {
      shape: (x, y, z) => Math.max(wool(x, y, z) + knit(x, y, z), 1.686 + z * 0.10 - y), low: [-0.115, 1.665, -0.14], high: [0.115, 1.84, 0.115], cell: 0.0065, bones: onHead,
      paint: (_x, y) => [y < 1.722 ? band : lit(color, 0.9 + Math.sin(y * 260) * 0.08), STUFF.cloth],
    };
  }
  const crown = join(0.010, ball([0, 1.716, -0.014], [0.094, 0.094, 0.107]), limb([0, 1.706, -0.014], [0, 1.722, -0.014], 0.092, 0.092));
  const peak: Shape = (x, y, z) => {
    const bend = 1.716 - x * x * 2.6 - (z - 0.08) * 0.20;
    return Math.max(Math.abs(y - bend) - 0.0048, Math.hypot(x / 0.072, (z - 0.062) / 0.106) * 0.08 - 0.08, 0.05 - z) * 0.85;
  };
  return {
    shape: (x, y, z) => Math.max(join(0.006, crown, peak, ball([0, 1.810, -0.014], [0.009, 0.006, 0.009]))(x, y, z), 1.692 - y), low: [-0.11, 1.68, -0.14], high: [0.11, 1.825, 0.185], cell: 0.0065, bones: onHead,
    paint: (x, y, z) => {
      const badge = ease(1.25, 0.75, Math.hypot(x / 0.022, (y - 1.754) / 0.018)) * ease(0.03, 0.06, z);
      return [badge > 0.05 ? blend(color, band, badge) : z > 0.092 && y < 1.722 ? dark : lit(color, 1 - ease(0.05, 0.0, Math.abs(Math.sin(Math.atan2(x, z + 0.014) * 3)) * 0.4) * 0.25), STUFF.cloth];
    },
  };
}
