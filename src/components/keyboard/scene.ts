// Keyboard geometry and materials adapted from Naresh Khatri's 3d-portfolio
// (0e969883), MIT; see LICENSE. The keycap GLB and case generator are unchanged.
import { Euler, Quaternion, Vector3 } from "three";
import { createDocument, createMaterial, newId, type ChibiAsset, type ChibiNode, type ChibiMaterial, type Vec3 } from "@chibi3d/runtime/schema";
import { sections } from "@/data/portfolio";
import { createKeyWell } from "./key-well";
import { keyIcon } from "./key-icons";

const kit = { pitch: 1.04468, keyY: 1.21117, keyHeight: 0.7629, keyTop: 0.13102987408638, halfW: 3.67448, halfD: 2.57744 };
const palette = ["#ff9408", "#008fd5", "#00b880", "#ec6fa5", "#ff4622", "#00cce8"] as const;
const ink = ["#201405", "#061721", "#082018", "#231021", "#250b06", "#072026"] as const;
const capUrl = "/assets/keyboard/keycaps.glb";
export const cameraPosition: Vec3 = [-4.5, 11.5, 9];
const fov = 24;
export const restOrientation = new Quaternion().setFromEuler(new Euler(0.119863065, 0.007200782, 0.119863065));
const columns = 3;
const rows = Math.ceil(sections.length / columns);
const outerX = kit.halfW + (columns - 6) * kit.pitch / 2;
const outerZ = kit.halfD + (rows - 4) * kit.pitch / 2;
const centerY = (kit.keyY + kit.keyTop) / 2;
const radius = Math.hypot(outerX, centerY + .01, outerZ);
const halfFrustum = new Vector3(...cameraPosition).length() * Math.tan(fov * Math.PI / 360);

// Keep the full case and caps inside the shorter orthographic axis, at any
// orientation. Centering the actual mesh bounds avoids a drifting pivot.
export function keyboardScale(aspect: number) {
  return .99 * halfFrustum / radius * Math.min(aspect, 1);
}

const uniform = (size: number): Vec3 => [size, size, size];
export const resolveAsset = async (asset: ChibiAsset) => asset.name;

export function keyboardScene() {
  const doc = createDocument("Mapa de recorrido");
  doc.root = [];
  doc.nodes = {};
  doc.materials = {};
  doc.camera = { position: [...cameraPosition], target: [0, 0, 0], fov, parallax: 0 };
  doc.environment = { ...doc.environment, preset: "product", shadows: true, softShadows: false,
    exposure: .84, toneMapping: "linear", ao: false, bloom: false, contactShadows: false, vignette: false };
  doc.editor.grid = false;
  const capAsset = newId("as");
  doc.assets[capAsset] = { id: capAsset, kind: "glb", name: capUrl,
    hash: "0101f5f6f7ac426e0cca9bdbc1c96a752b06b03d9d24d3553209a44b028f3b8e", size: 204284 };
  const transform = (position: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1]) => ({ position, rotation: [0, 0, 0] as Vec3, scale });
  const add = (node: ChibiNode, parent?: string) => {
    doc.nodes[node.id] = node;
    (parent ? doc.nodes[parent].children : doc.root).push(node.id);
    return node.id;
  };
  const group = (name: string, parent?: string, position?: Vec3, scale?: Vec3) => add({
    id: newId("nd"), name, type: "group", visible: true, transform: transform(position, scale), children: [],
  }, parent);
  const material = (name: string, patch: Partial<ChibiMaterial>) => {
    const id = newId("mt");
    doc.materials[id] = { ...createMaterial(id, name), ...patch };
    return id;
  };
  for (const [name, position, intensity, castShadow] of [["Key light", [-6, 8, -3], 2.8, true], ["Fill", [4, 6, 6], .12, false]] as const) {
    add({ id: newId("nd"), name, type: "light", visible: true, children: [], transform: transform([...position]),
      light: { kind: "directional", color: "#ffffff", intensity, castShadow } });
  }
  const boardId = group("Keyboard rotation", undefined, [0, 0, 0], uniform(keyboardScale(1)));
  const rest = new Euler().setFromQuaternion(restOrientation);
  doc.nodes[boardId].transform.rotation = [rest.x, rest.y, rest.z];
  const layout = group("Keyboard layout", boardId, [0, -centerY, 0]);
  const shell = material("Case", { color: "#171819", roughness: .64 });
  const plate = material("Recessed switch plate", { color: "#101213", roughness: .82 });
  const well = createKeyWell(outerX, outerZ, (columns - 1) * kit.pitch + 1, (rows - 1) * kit.pitch + 1);
  for (const [name, geometry, materialId, x] of [
    ["Case left edge", well.edge, shell, 0], ["Case top rim", well.shelf, shell, well.shelfCenter],
    ["Case body", well.body, shell, 0], ["Recessed switch plate", well.plate, plate, 0],
  ] as const) {
    add({ id: newId("nd"), name, type: "mesh", geometry, materialId, visible: true,
      castShadow: true, receiveShadow: true, children: [], transform: transform([x, 0, 0]) }, layout);
  }
  const keys = sections.map(({ id, label }, index) => {
    const slot = group(`Slot ${label}`, layout, [
      (index % columns - (columns - 1) / 2) * kit.pitch, kit.keyY,
      (Math.floor(index / columns) - (rows - 1) / 2) * kit.pitch,
    ]);
    const color = palette[index];
    const materialId = material(`Key ${label}`, { color, roughness: .34, clearcoat: .12, clearcoatRoughness: .38 });
    const nodeId = add({ id: newId("nd"), type: "model", name: label, assetId: capAsset, path: "0", materialId,
      visible: true, castShadow: true, receiveShadow: true, children: [], transform: transform() }, slot);
    const iconAsset = newId("as");
    doc.assets[iconAsset] = { id: iconAsset, kind: "texture", name: keyIcon(id, ink[index]), hash: `icon-${id}`, size: 0 };
    const icon = material(`Icon ${label}`, { color: "#ffffff", roughness: .6, transparent: true,
      maps: { map: iconAsset, normalMap: null, roughnessMap: null } });
    add({ id: newId("nd"), name: `Icon ${label}`, type: "mesh", materialId: icon,
      geometry: { kind: "plane", params: { width: .56, height: .56 } },
      transform: { ...transform([0, .13985, 0]), rotation: [-Math.PI / 2, 0, 0] },
      visible: true, castShadow: false, receiveShadow: true, children: [] }, nodeId);
    const pressedStateId = newId("st");
    doc.states[pressedStateId] = { id: pressedStateId, nodeId, name: "Pressed", overrides: {
      [nodeId]: { "transform.position": [0, -kit.keyHeight * .6, 0] },
    } };
    return { id, color, nodeId, materialId, pressedStateId };
  });
  return { doc, keys, boardId, targets: keys.map(key => key.nodeId) };
}
