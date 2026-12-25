import * as THREE from "three";
import type { MaterialSettings } from "../types";

export function transformUV(u: number, v: number, material: MaterialSettings): [number, number] {
  const angle = material.uv_rotation * Math.PI / 180;
  u *= material.uv_scale[0];
  v *= material.uv_scale[1];
  return [u * Math.cos(angle) - v * Math.sin(angle) + material.uv_offset[0],
    u * Math.sin(angle) + v * Math.cos(angle) + material.uv_offset[1]];
}

export function projectedUV(
  point: [number, number, number], normal: [number, number, number],
  size: [number, number, number], material: MaterialSettings,
): [number, number] {
  const [x, y, z] = point, [w, h, d] = size;
  const [nx, ny, nz] = normal.map(Math.abs);
  if (ny >= nx && ny >= nz) return transformUV(x / w + 0.5, z / d + 0.5, material);
  if (nx >= nz) return transformUV(z / d + 0.5, y / h, material);
  return transformUV(x / w + 0.5, y / h, material);
}

export function projectGeometry(geometry: THREE.BufferGeometry, size: [number, number, number], material: MaterialSettings) {
  const position = geometry.getAttribute("position"), normal = geometry.getAttribute("normal");
  const uv: number[] = [];
  for (let i = 0; i < position.count; i++) {
    uv.push(...projectedUV([position.getX(i), position.getY(i), position.getZ(i)],
      [normal.getX(i), normal.getY(i), normal.getZ(i)], size, material));
  }
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
}

/** Places a material on the terrain. `plain` is the terrain's own mapping, before any material. */
export function projectTerrainUV(geometry: THREE.BufferGeometry, material: MaterialSettings,
  plain = geometry.getAttribute("uv").clone() as THREE.BufferAttribute) {
  const uv = geometry.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, ...transformUV(plain.getX(i), plain.getY(i), material));
  uv.needsUpdate = true;
}

export function pbrMaterial(settings: MaterialSettings, track: <T extends { dispose: () => void }>(item: T) => T) {
  const texture = (channel: keyof MaterialSettings["maps"]) => {
    const data = settings.maps[channel];
    if (!data) return null;
    const map = track(new THREE.TextureLoader().load(data));
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 8;
    if (channel === "base_color") map.colorSpace = THREE.SRGBColorSpace;
    return map;
  };
  return track(new THREE.MeshStandardMaterial({
    color: settings.base_color, roughness: settings.roughness, metalness: settings.metalness,
    opacity: settings.opacity, transparent: settings.opacity < 1 || Boolean(settings.maps.opacity),
    map: texture("base_color"), roughnessMap: texture("roughness"), metalnessMap: texture("metalness"),
    normalMap: texture("normal"), alphaMap: texture("opacity"), side: THREE.DoubleSide,
  }));
}
