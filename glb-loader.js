// Three.js GLTFLoader + DRACOLoader bridge for decoding public/models/*.glb
// Supports BOTH single-mesh vertex-colored GLBs AND multi-material textured GLBs (e.g. osaka-jo.glb)!
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
import { GLTFLoader } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/loaders/DRACOLoader.js';

const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/');
const gltfLoader = new GLTFLoader();
gltfLoader.setDRACOLoader(dracoLoader);

const cache = new Map();
const inflight = new Map();
const listeners = new Set();

function notify(name) {
  for (const fn of listeners) {
    try { fn(name); } catch (_) {}
  }
}

function extractModelParts(root) {
  root.updateMatrixWorld(true);
  const rawParts = [];
  const vPos = new THREE.Vector3();
  const vNrm = new THREE.Vector3();
  const nMat = new THREE.Matrix3();
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, minZ = 1e9, maxZ = -1e9;

  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    const geom = obj.geometry;
    const posAttr = geom.getAttribute('position');
    if (!posAttr) return;
    const nrmAttr = geom.getAttribute('normal');
    const colAttr = geom.getAttribute('color');
    const uvAttr = geom.getAttribute('uv');
    const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const baseCol = (mat && mat.color) ? mat.color : { r: 0.78, g: 0.78, b: 0.78 };
    const mapTex = (mat && mat.map && mat.map.image) ? mat.map.image : null;

    nMat.getNormalMatrix(obj.matrixWorld);
    const count = posAttr.count;
    const posArr = new Float32Array(count * 3);
    const nrmArr = new Float32Array(count * 3);
    const colArr = new Float32Array(count * 3);
    const uvArr = new Float32Array(count * 2);

    for (let i = 0; i < count; i++) {
      vPos.fromBufferAttribute(posAttr, i).applyMatrix4(obj.matrixWorld);
      posArr[i * 3] = vPos.x;
      posArr[i * 3 + 1] = vPos.y;
      posArr[i * 3 + 2] = vPos.z;
      if (vPos.x < minX) minX = vPos.x;
      if (vPos.x > maxX) maxX = vPos.x;
      if (vPos.y < minY) minY = vPos.y;
      if (vPos.y > maxY) maxY = vPos.y;
      if (vPos.z < minZ) minZ = vPos.z;
      if (vPos.z > maxZ) maxZ = vPos.z;

      if (nrmAttr) {
        vNrm.fromBufferAttribute(nrmAttr, i).applyMatrix3(nMat).normalize();
        nrmArr[i * 3] = vNrm.x;
        nrmArr[i * 3 + 1] = vNrm.y;
        nrmArr[i * 3 + 2] = vNrm.z;
      } else {
        nrmArr[i * 3 + 1] = 1.0;
      }

      if (colAttr) {
        colArr[i * 3] = colAttr.getX(i);
        colArr[i * 3 + 1] = colAttr.getY(i);
        colArr[i * 3 + 2] = colAttr.getZ(i);
      } else {
        colArr[i * 3] = baseCol.r;
        colArr[i * 3 + 1] = baseCol.g;
        colArr[i * 3 + 2] = baseCol.b;
      }

      if (uvAttr) {
        uvArr[i * 2] = uvAttr.getX(i);
        uvArr[i * 2 + 1] = uvAttr.getY(i);
      }
    }

    const idxAttr = geom.getIndex();
    let indices;
    if (idxAttr) {
      indices = count > 65535 ? new Uint32Array(idxAttr.count) : new Uint16Array(idxAttr.count);
      for (let i = 0; i < idxAttr.count; i++) indices[i] = idxAttr.getX(i);
    } else {
      indices = count > 65535 ? new Uint32Array(count) : new Uint16Array(count);
      for (let i = 0; i < count; i++) indices[i] = i;
    }

    rawParts.push({
      name: obj.name || '',
      positions: posArr,
      normals: nrmArr,
      colors: colArr,
      uvs: uvArr,
      indices,
      image: mapTex
    });
  });

  // Recenter XZ to (0,0) and ground minY to 0 across all parts!
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  for (const part of rawParts) {
    const p = part.positions;
    for (let i = 0; i < p.length; i += 3) {
      p[i]     -= cx;
      p[i + 1] -= minY;
      p[i + 2] -= cz;
    }
  }
  const height = Math.max(0.01, maxY - minY);
  const halfX = Math.max(0.1, (maxX - minX) * 0.5);
  const halfZ = Math.max(0.1, (maxZ - minZ) * 0.5);

  return { parts: rawParts, height, halfX, halfZ, offset: [cx, minY, cz] };
}

function loadModel(name) {
  if (cache.has(name)) return Promise.resolve(cache.get(name));
  if (inflight.has(name)) return inflight.get(name);
  const url = `./public/models/${name}.glb`;
  const p = new Promise((resolve, reject) => {
    gltfLoader.load(
      url,
      (gltf) => {
        try {
          const data = extractModelParts(gltf.scene);
          cache.set(name, data);
          inflight.delete(name);
          notify(name);
          resolve(data);
        } catch (err) {
          inflight.delete(name);
          reject(err);
        }
      },
      undefined,
      (err) => {
        inflight.delete(name);
        reject(err);
      }
    );
  });
  inflight.set(name, p);
  return p;
}

window.GlbModelBank = {
  get(name) { return cache.get(name) || null; },
  loadModel,
  ensureModels(names) {
    return Promise.allSettled((names || []).map((n) => loadModel(n)));
  },
  onLoaded(fn) { listeners.add(fn); }
};

if (Array.isArray(window.__pendingGlbModels) && window.__pendingGlbModels.length) {
  window.GlbModelBank.ensureModels(window.__pendingGlbModels);
}
