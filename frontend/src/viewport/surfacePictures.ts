import * as THREE from "three";
import { canvasOf } from "./picture";

/** What game engines read of a surface: its colour, its bumps, and its shade, roughness and metal in red, green and blue. */
export type SurfacePictures = Record<"BaseColor" | "Normal" | "ORM", HTMLCanvasElement>;

/** Draws the three pictures of a surface on the graphics card. Each look is GLSL for a colour at `at`, from 0 to 1 both ways. */
export function drawPictures(renderer: THREE.WebGLRenderer, side: number, head: string, looks: Record<keyof SurfacePictures, string>, uniforms: Record<string, THREE.IUniform> = {}): SurfacePictures {
  const target = new THREE.WebGLRenderTarget(side, side, { depthBuffer: false }), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), scene = new THREE.Scene();
  quad.frustumCulled = false;
  scene.add(quad);
  const before = renderer.getRenderTarget(), shadows = renderer.shadowMap.needsUpdate;
  const draw = (look: string) => {
    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms,
      vertexShader: "out vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: `
        in vec2 at;
        out vec4 result;
        ${head}
        void main() { result = vec4(${look}, 1.0); }`,
    });
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(scene, new THREE.Camera());
    material.dispose();
    return canvasOf(renderer, target);
  };
  const pictures = { BaseColor: draw(looks.BaseColor), Normal: draw(looks.Normal), ORM: draw(looks.ORM) };
  renderer.setRenderTarget(before);
  renderer.shadowMap.needsUpdate = shadows;
  target.dispose();
  quad.geometry.dispose();
  return pictures;
}

/** The three pictures as a material's textures, with the names that people look for in Unreal: `T_brick_BaseColor` and so on. */
export function pictureMaps(name: string, pictures: SurfacePictures) {
  const [map, normalMap, finish] = (["BaseColor", "Normal", "ORM"] as const).map((kind) => {
    const texture = new THREE.CanvasTexture(pictures[kind]);
    texture.name = `T_${name}_${kind}`;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    if (kind === "BaseColor") texture.colorSpace = THREE.SRGBColorSpace;
    texture.userData.mimeType = "image/jpeg";
    return texture;
  });
  return { map, normalMap, aoMap: finish, roughnessMap: finish, metalnessMap: finish, roughness: 1, metalness: 1 };
}
