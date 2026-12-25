import * as THREE from "three";
import { photograph } from "/work/all-floors-ai/frontend/src/viewport/foliage/photograph";
import { firNeedles } from "/work/all-floors-ai/frontend/src/viewport/foliage/needles";
import { palmLeaves } from "/work/all-floors-ai/frontend/src/viewport/foliage/palms";
import { broadLeaves } from "/work/all-floors-ai/frontend/src/viewport/foliage/sprigs";
const drawSprigs = (r: THREE.WebGLRenderer, side: number, a: number) => photograph(r, process.env.KIND === "palm" ? palmLeaves() : process.env.KIND === "fir" ? firNeedles() : broadLeaves(), side, a);
const sprigShape = => (process.env.KIND === "palm" ? palmLeaves() : process.env.KIND === "fir" ? firNeedles() : broadLeaves()).sprigs[0];
export { THREE, drawSprigs, sprigShape };
