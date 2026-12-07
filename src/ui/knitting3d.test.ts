import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { buildKnitting } from "./knitting3d";
import type { Knitted } from "./knitted";

/** A little tube of knitting: rounds of stitches round it, each worked into the one below, the first rounds ribbed. */
const tube = (rounds: number, across: number) => {
  const n = rounds * across;
  const at = new Float32Array(3 * n);
  const acr = new Float32Array(3 * n);
  const up = new Float32Array(3 * n);
  const next = new Int32Array(n).fill(-1);
  const below = new Int32Array(n).fill(-1);
  const purl = new Uint8Array(n);
  for (let r = 0; r < rounds; r++)
    for (let c = 0; c < across; c++) {
      const i = r * across + c;
      const angle = (2 * Math.PI * c) / across;
      at.set([10 * Math.cos(angle), r * 0.8, 10 * Math.sin(angle)], 3 * i);
      acr.set([-Math.sin(angle), 0, Math.cos(angle)], 3 * i);
      up.set([0, 0.8, 0], 3 * i);
      next[i] = r * across + ((c + 1) % across);
      if (r > 0) below[i] = i - across;
      purl[i] = r < 2 && c % 2 ? 1 : 0;
    }
  return { stitchCount: n, at, across: acr, up, next, below, purl, roundHeight: 0.8, cmPerUnit: 0.18 } as unknown as Knitted;
};

/** A material's shaders as three compiles them, from its own library's, after the material's onBeforeCompile. */
const compiled = (material: THREE.Material, lib: THREE.ShaderLibShader) => {
  const shader = { uniforms: THREE.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
  material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
  return shader;
};

/** What the backing's vertex shader must be made to do, by three's own chunks replaced: so none of them was missed. */
const placed = ["vec3 transformed = position.x < 0.5 ? c0", "vColor = stitchColour * backingShade;"];

describe("the knitting in 3D", () => {
  const rounds = 6;
  const across = 12;
  const n = rounds * across;
  const knitting = buildKnitting(tube(rounds, across));
  const [back, stitches] = knitting.group.children as [THREE.Mesh, THREE.InstancedMesh];

  it("draws the backing as a quad a stitch, in the stitches' own colours", () => {
    const geometry = back.geometry as THREE.InstancedBufferGeometry;
    expect(geometry.instanceCount).toBe(n);
    expect(geometry.getAttribute("position").count).toBe(6);
    expect((geometry.getAttribute("c0") as THREE.InterleavedBufferAttribute).data.stride).toBe(18);
    // The same attribute, so the same buffer on the GPU.
    expect(geometry.getAttribute("stitchColour")).toBe(stitches.instanceColor);
  });

  it("lights the backing, darker than its stitch, and shades the inside", () => {
    const palette = ["#526b9b", "#515e36", "#f1f1e7", "#bba080"].flatMap((hex) => new THREE.Color(hex).toArray());
    knitting.yarns(Uint8Array.from({ length: n }, (_, i) => i % 4), palette);
    expect(back.material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(stitches.material).toBeInstanceOf(THREE.MeshStandardMaterial);
    const shader = compiled(back.material as THREE.Material, THREE.ShaderLib.standard);
    expect(shader.uniforms.backingShade.value).toBe(0.62);
    for (const line of [...placed, "vec3 objectNormal = position.y < 0.5 ? n0 : n1;"]) expect(shader.vertexShader).toContain(line);
    expect(shader.fragmentShader).toContain("if (!gl_FrontFacing)");
  });

  it("draws each stitch and the backing behind it exactly as given, unlit, for reading stitches back from a picture", () => {
    const ids = Float32Array.from({ length: 3 * n }, (_, k) => ((k * 37) % 256) / 255);
    knitting.colour(ids, { asGiven: true });
    expect(stitches.instanceColor!.array).toEqual(ids);
    expect(back.material).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect(stitches.material).toBeInstanceOf(THREE.MeshBasicMaterial);
    const shader = compiled(back.material as THREE.Material, THREE.ShaderLib.basic);
    expect(shader.uniforms.backingShade.value).toBe(1);
    for (const line of placed) expect(shader.vertexShader).toContain(line);
    expect(shader.fragmentShader).not.toContain("gl_FrontFacing");
    // And lit again when coloured as the page colours it.
    knitting.colour(ids);
    expect(back.material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(stitches.material).toBeInstanceOf(THREE.MeshStandardMaterial);
    knitting.dispose();
  });
});
