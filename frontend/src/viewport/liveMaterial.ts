import * as THREE from "three";
import type { MaterialSettings } from "../types";
import { pbrMaterial } from "./pbr";

/** A material that follows its settings. Moving a slider changes it in place, so its textures don't load again. */
export class LiveMaterial {
  private items: Array<{ dispose: () => void }> = [];
  private maps: MaterialSettings["maps"] | null = null;
  private material: THREE.MeshStandardMaterial | null = null;

  set(settings: MaterialSettings): THREE.MeshStandardMaterial {
    const before = this.maps, channels = new Set([...Object.keys(before ?? {}), ...Object.keys(settings.maps)]) as Set<keyof MaterialSettings["maps"]>;
    if (!this.material || !before || [...channels].some((channel) => before[channel] !== settings.maps[channel])) {
      this.dispose();
      this.material = pbrMaterial(settings, (item) => { this.items.push(item); return item; });
      this.maps = settings.maps;
    }
    this.material.color.set(settings.base_color);
    this.material.roughness = settings.roughness;
    this.material.metalness = settings.metalness;
    this.material.opacity = settings.opacity;
    this.material.transparent = settings.opacity < 1 || Boolean(settings.maps.opacity);
    return this.material;
  }

  dispose() {
    for (const item of this.items) item.dispose();
    this.items = [];
    this.material = null;
    this.maps = null;
  }
}
