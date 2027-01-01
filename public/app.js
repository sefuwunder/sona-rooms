"use strict";
/* Sona Rooms — lightweight 3D meeting rooms for 360sona avatars.
   Room: one WebGL canvas, procedural textures, flat-shaded boxes (no downloads).
   Avatars: live 360sona runtime figures (transparent) projected into the room,
   capped at 8 per room and destroyed on room switch to keep memory low. */
const $ = (id) => document.getElementById(id);
const MAX_PEOPLE = 8;
/* Proportions: 1 unit = 1 metre, scaled to the avatar.
   A 360sona figure stands ~1.72 m; ceiling 2.7 m (standard room),
   windowsill ~0.85 m, tabletop 0.74 m, sofa seat 0.45 m. */
const AVATAR_H = 1.72;      // standing height of the figure in the room
const FIGURE_PAD = 1.14;    // runtime "full" shot pads headroom/footroom
const ROOM_H = 2.7;
const PERSON_R = 0.27;      // collision radius (shoulders ~0.54 m wide)
const FURNITURE = ["sofa", "table", "rug", "lamp", "plant", "shelf", "tv", "art", "armchair", "chair", "sideTable", "radio"];
const uid = () => Math.random().toString(36).slice(2, 9);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

/* ---------------- state ---------------- */
function defaultRooms() {
  return [
    { id: uid(), name: "Living Room", floor: "oak", wall: "#e8e0d0", accent: "#7a9b76", finish: "paint",
      windows: 2, winSize: 1.1, width: 8, depth: 6.5, time: 10.5, cycle: true, cycleSpeed: 0.6, lamps: true,
      modelStyle: "kenney", furniture: { sofa: true, table: true, rug: true, lamp: true, plant: true, shelf: true, tv: false, art: true, armchair: true, chair: false, sideTable: true, radio: true },
      people: [
        { id: uid(), name: "Maya", kind: "seed", seed: "maya-room", x: -1.2, z: 0.6 },
        { id: uid(), name: "Leo", kind: "seed", seed: "leo-room", x: 1.1, z: 0.4 },
      ] },
    { id: uid(), name: "Studio", floor: "concrete", wall: "#dfe5ea", accent: "#4a6b8a", finish: "stripes",
      windows: 3, winSize: 1.3, width: 9, depth: 6, time: 15, cycle: true, cycleSpeed: 0.6, lamps: true,
      modelStyle: "kenney", furniture: { sofa: false, table: true, rug: false, lamp: true, plant: true, shelf: true, tv: true, art: true, armchair: false, chair: true, sideTable: true, radio: false },
      people: [{ id: uid(), name: "June", kind: "starter", gender: 2, x: 0, z: 0.5 }] },
    { id: uid(), name: "Cabin", floor: "walnut", wall: "#e6d7c3", accent: "#8a5a3b", finish: "paint",
      windows: 1, winSize: 0.9, width: 6.5, depth: 5.5, time: 19.4, cycle: true, cycleSpeed: 0.6, lamps: true,
      modelStyle: "kenney", furniture: { sofa: true, table: false, rug: true, lamp: true, plant: false, shelf: true, tv: false, art: false, armchair: true, chair: false, sideTable: false, radio: true },
      people: [
        { id: uid(), name: "Sam", kind: "seed", seed: "sam-cabin", x: -0.8, z: 0.5 },
        { id: uid(), name: "Rin", kind: "seed", seed: "rin-cabin", x: 0.9, z: 0.7 },
        { id: uid(), name: "Theo", kind: "starter", gender: 1, x: 0, z: -0.6 },
      ] },
  ];
}
let rooms, activeId;
try {
  const saved = JSON.parse(localStorage.getItem("sona-rooms") || "null");
  rooms = saved && saved.rooms && saved.rooms.length ? saved.rooms : defaultRooms();
  activeId = saved && saved.activeId;
} catch { rooms = defaultRooms(); }
if (!rooms.find((r) => r.id === activeId)) activeId = rooms[0].id;
const room = () => rooms.find((r) => r.id === activeId);
let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem("sona-rooms", JSON.stringify({ rooms, activeId })); } catch {}
  }, 250);
}

/* ---------------- procedural textures ---------------- */
function makeTex(draw) {
  const c = document.createElement("canvas"); c.width = c.height = 256;
  draw(c.getContext("2d"), 256);
  return c;
}
function woodTex(base, dark) {
  return makeTex((g, s) => {
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    const rows = 6;
    for (let i = 0; i < rows; i++) {
      const y = (i * s) / rows;
      g.fillStyle = i % 2 ? "rgba(0,0,0,.06)" : "rgba(255,255,255,.05)";
      g.fillRect(0, y, s, s / rows);
      g.strokeStyle = dark; g.lineWidth = 2;
      g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke();
      const joint = ((i * 97) % s);
      g.beginPath(); g.moveTo(joint, y); g.lineTo(joint, y + s / rows); g.stroke();
      g.strokeStyle = "rgba(90,55,25,.25)"; g.lineWidth = 1;
      for (let k = 0; k < 5; k++) {
        const gy = y + 4 + ((i * 31 + k * 17) % (s / rows - 8));
        g.beginPath(); g.moveTo(0, gy);
        g.bezierCurveTo(s / 3, gy + 2, (2 * s) / 3, gy - 2, s, gy + 1); g.stroke();
      }
    }
  });
}
const FLOOR_TEX = {
  oak: () => woodTex("#b98a5a", "#7d5836"),
  walnut: () => woodTex("#6e4a30", "#472c1a"),
  tile: () => makeTex((g, s) => {
    g.fillStyle = "#cfd8d4"; g.fillRect(0, 0, s, s);
    g.strokeStyle = "#8fa39b"; g.lineWidth = 3;
    for (let i = 0; i <= 4; i++) {
      g.beginPath(); g.moveTo((i * s) / 4, 0); g.lineTo((i * s) / 4, s); g.stroke();
      g.beginPath(); g.moveTo(0, (i * s) / 4); g.lineTo(s, (i * s) / 4); g.stroke();
    }
    g.fillStyle = "rgba(255,255,255,.18)";
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++)
      if ((i + j) % 2) g.fillRect((i * s) / 4, (j * s) / 4, s / 4, s / 4);
  }),
  carpet: () => makeTex((g, s) => {
    g.fillStyle = "#7d8aa0"; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = Math.random() < .5 ? "rgba(255,255,255,.09)" : "rgba(0,0,0,.10)";
      g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
  }),
  concrete: () => makeTex((g, s) => {
    g.fillStyle = "#a9aba8"; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = Math.random() < .5 ? "rgba(255,255,255,.07)" : "rgba(0,0,0,.07)";
      g.fillRect(Math.random() * s, Math.random() * s, 3, 3);
    }
    g.strokeStyle = "rgba(0,0,0,.22)"; g.lineWidth = 2;
    g.strokeRect(1, 1, s - 2, s - 2);
  }),
};
function wallTex(finish) {
  return makeTex((g, s) => {
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, s, s);
    if (finish === "stripes") {
      g.fillStyle = "rgba(0,0,0,.10)";
      for (let x = 0; x < s; x += 32) g.fillRect(x, 0, 14, s);
    } else if (finish === "dots") {
      g.fillStyle = "rgba(0,0,0,.13)";
      for (let y = 16; y < s; y += 42) for (let x = 16; x < s; x += 42) {
        g.beginPath(); g.arc(x + ((y / 42) % 2) * 21, y, 5, 0, 7); g.fill();
      }
    }
    const grad = g.createLinearGradient(0, s * .82, 0, s);
    grad.addColorStop(0, "rgba(0,0,0,0)"); grad.addColorStop(1, "rgba(0,0,0,.14)");
    g.fillStyle = grad; g.fillRect(0, 0, s, s);
  });
}

/* ---------------- tiny WebGL renderer ---------------- */
const canvas = $("gl");
const gl = canvas.getContext("webgl", { antialias: true, powerPreference: "low-power" });
const VS = `attribute vec3 p; attribute vec3 n; attribute vec2 uv; attribute vec4 c; attribute float t;
uniform mat4 mvp; varying vec3 vN; varying vec2 vUv; varying vec4 vC; varying float vT; varying vec3 vP;
void main(){ vN=n; vUv=uv; vC=c; vT=t; vP=p; gl_Position=mvp*vec4(p,1.0); }`;
const FS = `precision mediump float;
uniform sampler2D texFloor; uniform sampler2D texWall;
uniform vec3 amb; uniform vec3 sunDir; uniform vec3 sunCol; uniform vec3 lampPos; uniform vec3 lampCol;
uniform vec3 skyTop; uniform vec3 skyBot; uniform vec2 sunUv; uniform float night;
varying vec3 vN; varying vec2 vUv; varying vec4 vC; varying float vT; varying vec3 vP;
void main(){
  vec3 base = vC.rgb;
  if (vT > 0.5 && vT < 1.5) base *= texture2D(texFloor, vUv).rgb;
  else if (vT > 1.5 && vT < 2.5) base *= texture2D(texWall, vUv).rgb;
  else if (vT > 2.5) {
    vec3 sky = mix(skyBot, skyTop, vUv.y);
    float d = distance(vUv * vec2(1.4,1.0), sunUv * vec2(1.4,1.0));
    sky += sunCol * smoothstep(0.16, 0.05, d) * (1.0 - night);
    float star = step(0.998, fract(sin(dot(floor(vUv*90.0), vec2(12.9898,78.233))) * 43758.5453));
    sky += vec3(star) * night * 0.8;
    gl_FragColor = vec4(sky, 1.0); return;
  }
  vec3 n = normalize(vN);
  float dif = max(dot(n, normalize(sunDir)), 0.0);
  vec3 ld = lampPos - vP; float dist = length(ld);
  float lamp = max(dot(n, ld / max(dist, 0.001)), 0.0) / (1.0 + dist * dist * 0.55);
  vec3 col = base * (amb + sunCol * dif + lampCol * lamp);
  gl_FragColor = vec4(col, vC.a);
}`;
function shader(type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
const prog = gl.createProgram();
gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS));
gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
gl.linkProgram(prog); gl.useProgram(prog);
const LOC = {};
for (const n of ["p", "n", "uv", "c", "t"]) LOC[n] = gl.getAttribLocation(prog, n);
const UNI = {};
for (const n of ["mvp", "texFloor", "texWall", "amb", "sunDir", "sunCol", "lampPos", "lampCol", "skyTop", "skyBot", "sunUv", "night"])
  UNI[n] = gl.getUniformLocation(prog, n);
gl.uniform1i(UNI.texFloor, 0); gl.uniform1i(UNI.texWall, 1);
gl.enable(gl.DEPTH_TEST);

function uploadTex(unit, img) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);
  return t;
}
let floorTexObj = null, wallTexObj = null, texKey = "";
function refreshTextures() {
  const r = room(), key = r.floor + "|" + r.finish;
  if (key === texKey) return;
  texKey = key;
  if (floorTexObj) gl.deleteTexture(floorTexObj);
  if (wallTexObj) gl.deleteTexture(wallTexObj);
  floorTexObj = uploadTex(0, FLOOR_TEX[r.floor]());
  wallTexObj = uploadTex(1, wallTex(r.finish));
}


/* ---------------- realistic furniture models ----------------
   Kenney Furniture Kit (CC0, kenney.nl/assets/furniture-kit): tiny GLBs
   (3-25 KB each, flat base colours, no textures) vendored in models/.
   A minimal GLB reader converts them to the room's interleaved vertex
   format. Kenney models are ~half real scale, so SCALE=2 puts them at
   avatar-proportional metres (sofa 1.96 m wide, tabletop 0.74 m). */
const MODEL_FILES = {
  sofa: "loungeSofa", armchair: "loungeChair", chair: "chairRounded",
  table: "tableRound", shelf: "bookcaseClosed", sideTable: "sideTableDrawers",
  lamp: "lampRoundFloor", rug: "rugRectangle", plant: "pottedPlant", radio: "radio",
};
const modelCache = new Map(); // name -> {verts:Float32Array-ish array, min, max} | "loading" | "failed"
function parseGLB(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error("not GLB");
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  let binOff = 20 + jsonLen;
  const binLen = dv.getUint32(binOff, true);
  const bin = new Uint8Array(buf, binOff + 8, binLen);
  const accessor = (idx) => {
    const a = json.accessors[idx], bv = json.bufferViews[a.bufferView];
    const comp = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array }[a.componentType];
    const ncomp = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    const start = (bv.byteOffset || 0) + (a.byteOffset || 0);
    if (bv.byteStride && bv.byteStride !== ncomp * comp.BYTES_PER_ELEMENT) {
      const out = new comp(a.count * ncomp);
      const src = new comp(bin.buffer, bin.byteOffset, bin.byteLength / comp.BYTES_PER_ELEMENT);
      const stride = bv.byteStride / comp.BYTES_PER_ELEMENT, base = start / comp.BYTES_PER_ELEMENT;
      for (let i = 0; i < a.count; i++)
        for (let k = 0; k < ncomp; k++) out[i * ncomp + k] = src[base + i * stride + k];
      return out;
    }
    return new comp(bin.buffer, bin.byteOffset + start, a.count * ncomp);
  };
  const verts = []; // x y z nx ny nz r g b (model space)
  const walk = (nodeIdx, parent) => {
    const node = json.nodes[nodeIdx];
    let m = parent;
    if (node.matrix) m = mat4Mul(parent, new Float32Array(node.matrix));
    else if (node.translation || node.rotation || node.scale) {
      const t = node.translation || [0, 0, 0], q = node.rotation || [0, 0, 0, 1], sc = node.scale || [1, 1, 1];
      const [x, y, z, w] = q;
      const rot = new Float32Array([
        1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
        2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
        2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0,
        0, 0, 0, 1]);
      const scl = new Float32Array([sc[0],0,0,0, 0,sc[1],0,0, 0,0,sc[2],0, t[0],t[1],t[2],1]);
      m = mat4Mul(parent, mat4Mul(scl, rot));
    }
    if (node.mesh !== undefined) {
      for (const prim of json.meshes[node.mesh].primitives) {
        const pos = accessor(prim.attributes.POSITION);
        const nor = prim.attributes.NORMAL !== undefined ? accessor(prim.attributes.NORMAL) : null;
        const idx = prim.indices !== undefined ? accessor(prim.indices) : null;
        const mat = json.materials && prim.material !== undefined ? json.materials[prim.material] : null;
        const col = (mat && mat.pbrMetallicRoughness && mat.pbrMetallicRoughness.baseColorFactor) || [0.8, 0.8, 0.8, 1];
        const count = idx ? idx.length : pos.length / 3;
        for (let i = 0; i < count; i++) {
          const vi = idx ? idx[i] : i;
          const px = pos[vi * 3], py = pos[vi * 3 + 1], pz = pos[vi * 3 + 2];
          const nx = nor ? nor[vi * 3] : 0, ny = nor ? nor[vi * 3 + 1] : 1, nz = nor ? nor[vi * 3 + 2] : 0;
          verts.push(
            m[0]*px + m[4]*py + m[8]*pz + m[12], m[1]*px + m[5]*py + m[9]*pz + m[13], m[2]*px + m[6]*py + m[10]*pz + m[14],
            m[0]*nx + m[4]*ny + m[8]*nz, m[1]*nx + m[5]*ny + m[9]*nz, m[2]*nx + m[6]*ny + m[10]*nz,
            col[0], col[1], col[2]);
        }
      }
    }
    for (const child of node.children || []) walk(child, m);
  };
  const identity = new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
  for (const root of json.scenes[json.scene || 0].nodes) walk(root, identity);
  const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  for (let i = 0; i < verts.length; i += 9)
    for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], verts[i + k]); max[k] = Math.max(max[k], verts[i + k]); }
  return { verts, min, max };
}
function ensureModel(name) {
  if (modelCache.has(name)) return modelCache.get(name);
  modelCache.set(name, "loading");
  fetch("models/" + MODEL_FILES[name] + ".glb")
    .then((res) => { if (!res.ok) throw new Error(res.status); return res.arrayBuffer(); })
    .then((buf) => { modelCache.set(name, parseGLB(buf)); geoKey = ""; })
    .catch(() => modelCache.set(name, "failed"));
  return "loading";
}
/* placements: [x, y, z, rotY] in room metres; footprint centred, grounded */
function modelPlacements(r) {
  const W = r.width, D = r.depth;
  return {
    sofa: [-W / 2 + 0.55, 0, 0.9, Math.PI / 2],
    armchair: [W / 2 - 1.15, 0, 1.95, -0.65],
    chair: [-1.35, 0, 1.55, 2.75],
    table: [0, 0, 0.3, Math.PI / 2],
    sideTable: [-W / 2 + 0.55, 0, -1.35, Math.PI / 2],
    shelf: [W / 2 - 0.32, 0, 1.2, -Math.PI / 2],
    lamp: [W / 2 - 0.65, 0, -D / 2 + 0.65, 0],
    plant: [-W / 2 + 0.55, 0, -D / 2 + 0.55, 0],
    rug: [0, 0.012, 0.3, 0],
    radio: [0.38, 0.74, 0.28, -0.4],
  };
}
const MODEL_SCALE = 2;
function appendModel(V, model, place) {
  const [px, py, pz, rotY] = place;
  const cos = Math.cos(rotY), sin = Math.sin(rotY);
  const cx = (model.min[0] + model.max[0]) / 2, cz = (model.min[2] + model.max[2]) / 2;
  const v = model.verts;
  for (let i = 0; i < v.length; i += 9) {
    const lx = (v[i] - cx) * MODEL_SCALE, ly = (v[i + 1] - model.min[1]) * MODEL_SCALE, lz = (v[i + 2] - cz) * MODEL_SCALE;
    const nx = v[i + 3], nz = v[i + 5];
    V.push(px + lx * cos + lz * sin, py + ly, pz - lx * sin + lz * cos,
           nx * cos + nz * sin, v[i + 4], -nx * sin + nz * cos,
           0, 0, v[i + 6], v[i + 7], v[i + 8], 1, 0);
  }
}

/* geometry: interleaved [x y z nx ny nz u v r g b a tex] */
const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
let geoBuf = gl.createBuffer(), geoCount = 0, geoKey = "";
function buildGeometry() {
  const r = room();
  const key = JSON.stringify([r.floor, r.wall, r.accent, r.finish, r.windows, r.winSize, r.width, r.depth, r.furniture, r.modelStyle,
    [...modelCache.entries()].filter(([, v]) => v !== 'loading').map(([k]) => k)]);
  if (key === geoKey) return;
  geoKey = key;
  const V = [];
  const quad = (a, b, c, d, n, col, tex = 0, uvScale = [1, 1]) => {
    const uvs = [[0, 0], [uvScale[0], 0], [uvScale[0], uvScale[1]], [0, uvScale[1]]];
    [a, b, c, a, c, d].forEach((p, i) => {
      const uv = uvs[[0, 1, 2, 0, 2, 3][i]];
      V.push(p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1], col[0], col[1], col[2], 1, tex);
    });
  };
  const box = (x, y, z, w, h, d, col) => {
    const x0 = x - w / 2, x1 = x + w / 2, y1 = y + h, z0 = z - d / 2, z1 = z + d / 2;
    quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], col);           // top
    quad([x0, y, z1], [x1, y, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], col);            // front
    quad([x1, y, z0], [x0, y, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], col);           // back
    quad([x0, y, z0], [x0, y, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], col);           // left
    quad([x1, y, z1], [x1, y, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], col);            // right
  };
  const W = r.width, D = r.depth, H = ROOM_H, x0 = -W / 2, x1 = W / 2, z0 = -D / 2, z1 = D / 2;
  const wall = hex(r.wall), accent = hex(r.accent);
  // floor + ceiling
  quad([x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0], [0, 1, 0], [1, 1, 1], 1, [W / 2.2, D / 2.2]);
  quad([x0, H, z0], [x1, H, z0], [x1, H, z1], [x0, H, z1], [0, -1, 0], [0.96, 0.95, 0.92]);
  // back wall (accent, windows) + left wall (paint) + right stub wall
  quad([x0, 0, z0], [x1, 0, z0], [x1, H, z0], [x0, H, z0], [0, 0, 1], accent, 2, [W / 3, H / 3]);
  quad([x0, 0, z1], [x0, 0, z0], [x0, H, z0], [x0, H, z1], [1, 0, 0], wall, 2, [D / 3, H / 3]);
  quad([x1, 0, z0], [x1, 0, z1], [x1, H, z1], [x1, H, z0], [-1, 0, 0], wall, 2, [D / 3, H / 3]);
  // baseboards
  const bb = [0.92, 0.9, 0.86];
  box(0, 0, z0 + 0.03, W, 0.14, 0.05, bb);
  box(x0 + 0.03, 0, 0, 0.05, 0.14, D, bb);
  box(x1 - 0.03, 0, 0, 0.05, 0.14, D, bb);
  // windows on back wall: sky quad + frame + mullions
  const frame = [0.93, 0.92, 0.9];
  for (let i = 0; i < r.windows; i++) {
    const cx = r.windows === 1 ? 0 : lerp(x0 + W * 0.2, x1 - W * 0.2, i / (r.windows - 1));
    const ww = 1.05 * r.winSize, wh = 1.4 * r.winSize, cy = 0.85 + wh / 2, z = z0 + 0.02;
    quad([cx - ww / 2, cy - wh / 2, z], [cx + ww / 2, cy - wh / 2, z],
         [cx + ww / 2, cy + wh / 2, z], [cx - ww / 2, cy + wh / 2, z], [0, 0, 1], [1, 1, 1], 3);
    const t = 0.07;
    box(cx, cy + wh / 2, z + 0.02, ww + t * 2, t, 0.06, frame);
    box(cx, cy - wh / 2 - t, z + 0.02, ww + t * 2, t, 0.06, frame);
    box(cx - ww / 2 - t / 2, cy - wh / 2, z + 0.02, t, wh, 0.06, frame);
    box(cx + ww / 2 + t / 2, cy - wh / 2, z + 0.02, t, wh, 0.06, frame);
    box(cx, cy - wh / 2, z + 0.015, 0.045, wh, 0.04, frame);
    box(cx, cy - 0.02, z + 0.015, ww, 0.045, 0.04, frame);
  }
  // furniture: realistic Kenney models when selected+loaded, else blocks
  const F = r.furniture;
  const placements = modelPlacements(r);
  const tryModel = (name) => {
    if (r.modelStyle !== "kenney" || !MODEL_FILES[name]) return false;
    const model = ensureModel(name);
    if (!model || model === "loading" || model === "failed") return false;
    appendModel(V, model, placements[name]);
    return true;
  };
  if (F.rug && !tryModel("rug")) quad([-1.9, 0.012, 1.7], [1.9, 0.012, 1.7], [1.9, 0.012, -1.1], [-1.9, 0.012, -1.1], [0, 1, 0], [0.62, 0.36, 0.3]);
  if (F.sofa && !tryModel("sofa")) {
    const c = [0.36, 0.48, 0.44];
    box(-W / 2 + 1.15, 0.12, 0.9, 1.0, 0.45, 2.6, c);
    box(-W / 2 + 0.72, 0.12, 0.9, 0.28, 0.95, 2.6, c);
    box(-W / 2 + 1.15, 0.12, 2.12, 1.0, 0.72, 0.24, c);
    box(-W / 2 + 1.15, 0.12, -0.32, 1.0, 0.72, 0.24, c);
  }
  if (F.table && !tryModel("table")) {
    box(0, 0.7, 0.3, 1.5, 0.06, 0.85, [0.45, 0.32, 0.2]);
    for (const [lx, lz] of [[-0.65, -0.05], [0.65, -0.05], [-0.65, 0.65], [0.65, 0.65]])
      box(lx, 0, lz, 0.07, 0.7, 0.07, [0.35, 0.24, 0.15]);
  }
  if (F.lamp && !tryModel("lamp")) {
    box(W / 2 - 0.65, 0, z0 + 0.65, 0.07, 1.32, 0.07, [0.25, 0.25, 0.27]);
    box(W / 2 - 0.65, 1.28, z0 + 0.65, 0.4, 0.34, 0.4, [1.0, 0.86, 0.6]);
  }
  if (F.plant && !tryModel("plant")) {
    box(x0 + 0.55, 0, z0 + 0.55, 0.42, 0.45, 0.42, [0.62, 0.36, 0.26]);
    box(x0 + 0.55, 0.45, z0 + 0.55, 0.55, 0.75, 0.55, [0.24, 0.48, 0.28]);
    box(x0 + 0.55, 1.05, z0 + 0.55, 0.38, 0.5, 0.38, [0.3, 0.56, 0.32]);
  }
  if (F.shelf && !tryModel("shelf")) {
    const c = [0.42, 0.3, 0.2];
    box(x1 - 0.35, 0, 1.2, 0.55, 1.9, 1.5, c);
    const bookCols = [[0.7, 0.3, 0.28], [0.3, 0.45, 0.65], [0.75, 0.6, 0.3], [0.4, 0.6, 0.4], [0.55, 0.4, 0.65]];
    for (let sIdx = 0; sIdx < 4; sIdx++)
      for (let b = 0; b < 6; b++)
        box(x1 - 0.62, 0.16 + sIdx * 0.45, 0.62 + b * 0.2, 0.06, 0.3, 0.13, bookCols[(sIdx + b) % bookCols.length]);
  }
  if (F.tv) {
    box(0, 0.85, z0 + 0.14, 1.8, 1.0, 0.09, [0.08, 0.09, 0.11]);
    quad([-0.84, 0.91, z0 + 0.19], [0.84, 0.91, z0 + 0.19], [0.84, 1.79, z0 + 0.19], [-0.84, 1.79, z0 + 0.19], [0, 0, 1], [0.16, 0.3, 0.42]);
  }
  if (F.art) {
    box(x0 + 0.06, 1.1, -0.9, 0.06, 0.9, 1.2, [0.3, 0.22, 0.16]);
    quad([x0 + 0.1, 1.16, -0.36], [x0 + 0.1, 1.16, -1.44], [x0 + 0.1, 1.94, -1.44], [x0 + 0.1, 1.94, -0.36], [1, 0, 0], [0.72, 0.55, 0.35]);
  }
  // extra pieces (model-first, block fallback)
  if (F.armchair && !tryModel("armchair")) box(W / 2 - 1.15, 0.12, 1.95, 0.85, 0.75, 0.85, [0.62, 0.4, 0.36]);
  if (F.chair && !tryModel("chair")) box(-1.35, 0.1, 1.55, 0.45, 0.85, 0.45, [0.55, 0.4, 0.28]);
  if (F.sideTable && !tryModel("sideTable")) box(-W / 2 + 0.55, 0, -1.35, 0.55, 0.72, 0.8, [0.45, 0.33, 0.22]);
  if (F.radio && !tryModel("radio")) box(0.38, 0.74, 0.28, 0.55, 0.32, 0.2, [0.35, 0.42, 0.42]);
  gl.bindBuffer(gl.ARRAY_BUFFER, geoBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.STATIC_DRAW);
  geoCount = V.length / 13;
}

/* math */
function mat4Mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r2 = 0; r2 < 4; r2++) {
    let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r2] * b[c * 4 + k];
    o[c * 4 + r2] = s;
  }
  return o;
}
function perspective(fovy, asp, near, far) {
  const f = 1 / Math.tan(fovy / 2), o = new Float32Array(16);
  o[0] = f / asp; o[5] = f; o[10] = (far + near) / (near - far); o[11] = -1;
  o[14] = (2 * far * near) / (near - far);
  return o;
}
function lookAt(eye, ctr) {
  const z = norm3(sub3(eye, ctr)), x = norm3(cross3([0, 1, 0], z)), y = cross3(z, x);
  const o = new Float32Array(16);
  o[0] = x[0]; o[1] = y[0]; o[2] = z[0];
  o[4] = x[1]; o[5] = y[1]; o[6] = z[1];
  o[8] = x[2]; o[9] = y[2]; o[10] = z[2];
  o[12] = -dot3(x, eye); o[13] = -dot3(y, eye); o[14] = -dot3(z, eye); o[15] = 1;
  return o;
}
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm3 = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };

const cam = { yaw: 0.35, pitch: 0.32, dist: 10.5 };
let mvp = null, viewW = 1, viewH = 1;
function computeMVP() {
  const r = room();
  const ctr = [0, AVATAR_H * 0.62, 0];
  const eye = [
    ctr[0] + cam.dist * Math.sin(cam.yaw) * Math.cos(cam.pitch),
    ctr[1] + cam.dist * Math.sin(cam.pitch),
    ctr[2] + cam.dist * Math.cos(cam.yaw) * Math.cos(cam.pitch),
  ];
  mvp = mat4Mul(perspective(0.92, viewW / viewH, 0.1, 60), lookAt(eye, ctr));
  return eye;
}
function project(x, y, z) {
  const v = [x, y, z, 1], o = [0, 0, 0, 0];
  for (let r2 = 0; r2 < 4; r2++) o[r2] = mvp[r2] * v[0] + mvp[4 + r2] * v[1] + mvp[8 + r2] * v[2] + mvp[12 + r2] * v[3];
  if (o[3] <= 0) return null;
  return { x: (o[0] / o[3] * 0.5 + 0.5) * viewW, y: (0.5 - o[1] / o[3] * 0.5) * viewH, depth: o[3] };
}

/* day/night */
function sunState(time) {
  const ang = ((time - 6) / 12) * Math.PI;           // 6h sunrise, 18h sunset
  const elev = Math.sin(ang);
  const day = clamp(elev * 1.6, 0, 1);
  const dusk = clamp(1 - Math.abs(elev) * 3.2, 0, 1) * (time > 4 && time < 21 ? 1 : 0);
  const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
  let skyTop = mix([0.05, 0.08, 0.2], [0.35, 0.6, 0.9], day);
  let skyBot = mix([0.1, 0.12, 0.26], [0.78, 0.88, 0.97], day);
  skyBot = mix(skyBot, [0.98, 0.55, 0.3], dusk * 0.75);
  skyTop = mix(skyTop, [0.42, 0.32, 0.55], dusk * 0.5);
  return {
    day, dusk, elev,
    amb: mix([0.16, 0.17, 0.24], [0.62, 0.62, 0.6], day),
    sunDir: [Math.cos(ang) * 0.8, Math.max(elev, 0.05), 0.85],
    sunCol: mix([0, 0, 0], [0.85, 0.8, 0.7], day).map((v, i) => lerp(v, [0.9, 0.45, 0.25][i], dusk * 0.7)),
    skyTop, skyBot,
    sunUv: [clamp((time - 6) / 12, 0.04, 0.96), clamp(0.18 + elev * 0.68, 0.05, 0.95)],
    night: clamp(1 - day * 1.4, 0, 1),
  };
}

/* ---------------- avatars ---------------- */
const avatarLayer = $("avatars");
const mounted = new Map(); // personId -> {el, fig, rt, bubbleTimer}
async function manifestFor(person) {
  if (person.manifest) return person.manifest;
  if (person.kind === "seed") {
    const res = await fetch("https://360sona.com/sona/v1/avatar/random?seed=" +
      encodeURIComponent(person.seed) + "&gender=any&style=plain");
    if (!res.ok) throw new Error("360sona random avatar failed (" + res.status + ")");
    const data = await res.json();
    person.manifest = data.manifest; save();
    return person.manifest;
  }
  return null;
}
async function mountPerson(person) {
  const el = document.createElement("div");
  el.className = "avatar";
  el.innerHTML = `<div class="figure"></div><span class="name"></span>`;
  el.querySelector(".name").textContent = person.name;
  el.title = person.name + " — tap to greet";
  el.addEventListener("click", () => { playClip(person, "GenericWave"); say(person, greetings[Math.floor(Math.random() * greetings.length)]); });
  avatarLayer.appendChild(el);
  const rec = { el, fig: el.querySelector(".figure"), rt: null, bubbleTimer: 0 };
  mounted.set(person.id, rec);
  if (typeof SonaRuntime === "undefined") { rec.fig.textContent = "🧍"; return; }
  try {
    rec.rt = new SonaRuntime(rec.fig);
    await rec.rt.ready;
    const manifest = await manifestFor(person);
    if (manifest) await rec.rt.avatar(manifest);
    else await rec.rt.starter(person.gender || 1);
    if (rec.rt.shot) rec.rt.shot("full").catch(() => {});
  } catch (e) {
    rec.fig.textContent = "🧍";
    console.warn("avatar load failed", person.name, e);
  }
}
function unmountAll() {
  for (const rec of mounted.values()) {
    try { rec.rt && rec.rt.destroy && rec.rt.destroy(); } catch {}
    rec.el.remove();
  }
  mounted.clear();
}
async function mountRoom() {
  unmountAll();
  for (const p of room().people) mountPerson(p);
  renderPeople();
}
function playClip(person, clip) {
  const rec = mounted.get(person.id);
  if (rec && rec.rt && rec.rt.play) rec.rt.play(clip).catch(() => {});
}
const greetings = ["Hi there!", "Hey! Good to see you.", "Hello hello 👋", "Nice room, right?", "Pull up a chair."];
function say(person, text, logIt = true) {
  const rec = mounted.get(person.id);
  if (rec) {
    let bubble = rec.el.querySelector(".bubble");
    if (!bubble) { bubble = document.createElement("div"); bubble.className = "bubble"; rec.el.prepend(bubble); }
    bubble.textContent = text;
    clearTimeout(rec.bubbleTimer);
    rec.bubbleTimer = setTimeout(() => bubble.remove(), 4200);
  }
  if (logIt) {
    const log = $("chatLog");
    const line = document.createElement("div");
    line.innerHTML = "<strong></strong> ";
    line.querySelector("strong").textContent = person.name + ":";
    line.append(document.createTextNode(text));
    log.appendChild(line);
    while (log.children.length > 60) log.firstChild.remove();
    log.scrollTop = log.scrollHeight;
  }
}

/* ---------------- UI ---------------- */
function renderRooms() {
  const nav = $("rooms"); nav.innerHTML = "";
  for (const r of rooms) {
    const b = document.createElement("button");
    b.textContent = r.name;
    b.className = r.id === activeId ? "active" : "";
    b.onclick = () => { activeId = r.id; save(); renderRooms(); syncEditor(); mountRoom(); };
    nav.appendChild(b);
  }
}
function renderPeople() {
  const r = room();
  $("peopleCount").textContent = `(${r.people.length}/${MAX_PEOPLE})`;
  const list = $("people"); list.innerHTML = "";
  for (const p of r.people) {
    const row = document.createElement("div"); row.className = "person";
    row.innerHTML = `<span class="grow"></span>
      <button data-a="wave" title="Wave">👋</button>
      <button data-a="rename" title="Rename">✎</button>
      <button data-a="remove" title="Remove">✕</button>`;
    row.querySelector(".grow").textContent = p.name;
    row.querySelector('[data-a="wave"]').onclick = () => playClip(p, "GenericWave");
    row.querySelector('[data-a="rename"]').onclick = () => {
      const name = prompt("Name", p.name);
      if (name) { p.name = name.slice(0, 24); save(); mountRoom(); }
    };
    row.querySelector('[data-a="remove"]').onclick = () => {
      r.people = r.people.filter((x) => x.id !== p.id); save(); mountRoom();
    };
    list.appendChild(row);
  }
  const sel = $("chatAs"); sel.innerHTML = "";
  for (const p of r.people) {
    const o = document.createElement("option"); o.value = p.id; o.textContent = p.name; sel.appendChild(o);
  }
}
function spotForNew() { return freeSpot(room()); }
function addPerson(person) {
  const r = room();
  if (r.people.length >= MAX_PEOPLE) { alert("This room holds " + MAX_PEOPLE + " avatars (keeps memory light). Remove someone first."); return; }
  r.people.push(Object.assign(spotForNew(), person));
  save(); mountRoom();
}
$("addRandom").onclick = () => {
  const names = ["Alex", "Blair", "Casey", "Devon", "Emery", "Finley", "Gray", "Harper", "Indigo", "Jules", "Kai", "Logan"];
  addPerson({ id: uid(), name: names[Math.floor(Math.random() * names.length)],
    kind: "seed", seed: "guest-" + uid() });
};
$("addStarterM").onclick = () => addPerson({ id: uid(), name: "Guest ♂", kind: "starter", gender: 1 });
$("addStarterF").onclick = () => addPerson({ id: uid(), name: "Guest ♀", kind: "starter", gender: 2 });
$("addManifest").onclick = () => {
  const manifest = $("manifestInput").value.trim();
  if (!manifest) return;
  addPerson({ id: uid(), name: ($("manifestName").value.trim() || "My avatar"), kind: "manifest", manifest });
  $("manifestInput").value = "";
};
$("gather").onclick = () => {
  const people = room().people;
  people.forEach((p, i) => {
    const a = (i / Math.max(people.length, 1)) * Math.PI * 2;
    p.tx = Math.cos(a) * 1.7; p.tz = 0.3 + Math.sin(a) * 1.25;
  });
  save();
};
$("chatForm").onsubmit = (e) => {
  e.preventDefault();
  const p = room().people.find((x) => x.id === $("chatAs").value);
  const text = $("chatText").value.trim();
  if (p && text) { say(p, text); $("chatText").value = ""; }
};
$("emotes").addEventListener("click", (e) => {
  const clip = e.target.dataset && e.target.dataset.clip;
  if (!clip) return;
  const p = room().people.find((x) => x.id === $("chatAs").value) || room().people[0];
  if (p) playClip(p, clip);
});
$("newRoom").onclick = () => {
  const base = defaultRooms()[0];
  base.id = uid(); base.name = "Room " + (rooms.length + 1); base.people = [];
  rooms.push(base); activeId = base.id;
  save(); renderRooms(); syncEditor(); mountRoom();
};
$("deleteRoom").onclick = () => {
  if (rooms.length === 1) { alert("Keep at least one room."); return; }
  if (!confirm("Delete " + room().name + "?")) return;
  rooms = rooms.filter((r) => r.id !== activeId);
  activeId = rooms[0].id;
  save(); renderRooms(); syncEditor(); mountRoom();
};
function showPane(which) {
  $("peoplePane").hidden = which !== "people";
  $("editPane").hidden = which !== "edit";
  $("peopleBtn").setAttribute("aria-expanded", which === "people");
  $("editBtn").setAttribute("aria-expanded", which === "edit");
}
$("peopleBtn").onclick = () => showPane("people");
$("editBtn").onclick = () => showPane("edit");

/* editor */
const fmtTime = (t) => {
  const h = Math.floor(t) % 24, m = Math.floor((t % 1) * 60);
  return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
};
function syncEditor() {
  const r = room();
  $("rName").value = r.name; $("rFloor").value = r.floor;
  $("rWall").value = r.wall; $("rAccent").value = r.accent; $("rFinish").value = r.finish;
  $("rWindows").value = r.windows; $("winVal").textContent = r.windows;
  $("rWinSize").value = r.winSize; $("rWidth").value = r.width; $("rDepth").value = r.depth;
  $("rTime").value = r.time; $("timeVal").textContent = fmtTime(r.time);
  $("rModelStyle").value = r.modelStyle || "kenney";
  $("rCycle").checked = r.cycle; $("rCycleSpeed").value = r.cycleSpeed; $("rLamps").checked = r.lamps;
  const furn = $("furniture"); furn.innerHTML = "";
  for (const f of FURNITURE) {
    const label = document.createElement("label");
    label.innerHTML = `<input type="checkbox"> ${f[0].toUpperCase() + f.slice(1)}`;
    const box = label.querySelector("input");
    box.checked = !!r.furniture[f];
    box.onchange = () => { r.furniture[f] = box.checked; save(); };
    furn.appendChild(label);
  }
}
const bind = (id, fn) => $(id).addEventListener("input", (e) => { fn(room(), e.target); save(); });
bind("rName", (r, el) => { r.name = el.value || "Room"; renderRooms(); });
bind("rFloor", (r, el) => r.floor = el.value);
bind("rWall", (r, el) => r.wall = el.value);
bind("rAccent", (r, el) => r.accent = el.value);
bind("rFinish", (r, el) => r.finish = el.value);
bind("rWindows", (r, el) => { r.windows = +el.value; $("winVal").textContent = r.windows; });
bind("rWinSize", (r, el) => r.winSize = +el.value);
bind("rWidth", (r, el) => r.width = +el.value);
bind("rDepth", (r, el) => r.depth = +el.value);
bind("rTime", (r, el) => { r.time = +el.value; $("timeVal").textContent = fmtTime(r.time); });
bind("rCycle", (r, el) => r.cycle = el.checked);
bind("rCycleSpeed", (r, el) => r.cycleSpeed = +el.value);
bind("rLamps", (r, el) => r.lamps = el.checked);
bind("rModelStyle", (r, el) => r.modelStyle = el.value);
$("presetDay").onclick = () => { room().time = 9.5; syncEditor(); save(); };
$("presetDusk").onclick = () => { room().time = 18.6; syncEditor(); save(); };
$("presetNight").onclick = () => { room().time = 22.5; syncEditor(); save(); };

/* camera input */
const stage = $("stage");
let dragging = null, pinchDist = 0;
stage.addEventListener("pointerdown", (e) => {
  if (e.target.closest(".avatar")) return;
  dragging = { x: e.clientX, y: e.clientY };
  stage.setPointerCapture(e.pointerId);
});
stage.addEventListener("pointermove", (e) => {
  if (!dragging) return;
  cam.yaw = clamp(cam.yaw - (e.clientX - dragging.x) * 0.005, -1.15, 1.15);
  cam.pitch = clamp(cam.pitch + (e.clientY - dragging.y) * 0.004, 0.08, 1.05);
  dragging = { x: e.clientX, y: e.clientY };
});
stage.addEventListener("pointerup", () => dragging = null);
stage.addEventListener("wheel", (e) => {
  e.preventDefault();
  cam.dist = clamp(cam.dist + Math.sign(e.deltaY) * 0.7, 5.5, 16);
}, { passive: false });
stage.addEventListener("touchmove", (e) => {
  if (e.touches.length === 2) {
    const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX,
                         e.touches[0].clientY - e.touches[1].clientY);
    if (pinchDist) cam.dist = clamp(cam.dist - (d - pinchDist) * 0.02, 5.5, 16);
    pinchDist = d;
  }
}, { passive: true });
stage.addEventListener("touchend", () => pinchDist = 0);


/* ---------------- collision ----------------
   Avatars are circles (PERSON_R) on the floor plane. Furniture pieces are
   axis-aligned boxes (AABBs) matching their geometry; rug/art/TV are flat
   or wall-mounted and don't collide. Movement resolves circle-vs-AABB by
   pushing out along the smallest penetration, so avatars slide around
   objects instead of clipping through them. Walls clamp the circle.
   Avatars also separate from each other (personal space). */
function colliders(r) {
  const W = r.width, D = r.depth, F = r.furniture, out = [];
  const add = (cx, cz, w, d) => out.push({ x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2 });
  if (F.sofa) add(-W / 2 + 1.15, 0.9, 1.05, 2.65);
  if (F.table) add(0, 0.3, 1.55, 0.9);
  if (F.lamp) add(W / 2 - 0.65, -D / 2 + 0.65, 0.42, 0.42);
  if (F.plant) add(-W / 2 + 0.55, -D / 2 + 0.55, 0.58, 0.58);
  if (F.shelf) add(W / 2 - 0.35, 1.2, 0.6, 1.55);
  if (F.armchair) add(W / 2 - 1.15, 1.95, 0.95, 0.95);
  if (F.chair) add(-1.35, 1.55, 0.48, 0.48);
  if (F.sideTable) add(-W / 2 + 0.55, -1.35, 0.6, 0.85);
  return out;
}
function resolveCollisions(r, p) {
  const rad = PERSON_R;
  p.x = clamp(p.x, -r.width / 2 + rad, r.width / 2 - rad);
  p.z = clamp(p.z, -r.depth / 2 + rad, r.depth / 2 - rad);
  for (const c of colliders(r)) {
    const nx = clamp(p.x, c.x0, c.x1), nz = clamp(p.z, c.z0, c.z1);
    let dx = p.x - nx, dz = p.z - nz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= rad * rad) continue;
    if (d2 > 1e-9) {
      const d = Math.sqrt(d2);
      p.x = nx + (dx / d) * rad;
      p.z = nz + (dz / d) * rad;
    } else {
      // centre inside the box: push out through the nearest face
      const exits = [
        { d: p.x - c.x0, x: c.x0 - rad, z: p.z }, { d: c.x1 - p.x, x: c.x1 + rad, z: p.z },
        { d: p.z - c.z0, x: p.x, z: c.z0 - rad }, { d: c.z1 - p.z, x: p.x, z: c.z1 + rad },
      ].sort((a, b) => a.d - b.d)[0];
      p.x = exits.x; p.z = exits.z;
    }
  }
  p.x = clamp(p.x, -r.width / 2 + rad, r.width / 2 - rad);
  p.z = clamp(p.z, -r.depth / 2 + rad, r.depth / 2 - rad);
}
function separatePeople(r) {
  const min = PERSON_R * 2;
  for (let i = 0; i < r.people.length; i++)
    for (let j = i + 1; j < r.people.length; j++) {
      const a = r.people[i], b = r.people[j];
      let dx = b.x - a.x, dz = b.z - a.z;
      let d = Math.hypot(dx, dz);
      if (d >= min) continue;
      if (d < 1e-6) { dx = 1; dz = 0; d = 1; }
      const push = (min - d) / 2;
      a.x -= (dx / d) * push; a.z -= (dz / d) * push;
      b.x += (dx / d) * push; b.z += (dz / d) * push;
    }
}
function freeSpot(r) {
  for (let tries = 0; tries < 24; tries++) {
    const p = { x: (Math.random() - 0.5) * (r.width - 1.6), z: (Math.random() - 0.5) * (r.depth - 1.6) };
    const before = { ...p };
    resolveCollisions(r, p);
    if (Math.hypot(p.x - before.x, p.z - before.z) < 0.01) return p;
  }
  return { x: 0, z: r.depth / 2 - 0.8 };
}


/* ---------------- occlusion (z-order) ----------------
   Avatars are DOM figures above the room canvas, so without this pass a
   person standing BEHIND the table would paint over it. A second tiny
   WebGL canvas sits above the avatars. For each avatar we scissor to its
   screen rect, prime the depth buffer with an invisible quad at the
   avatar's depth (colour mask off), then redraw the furniture: only
   fragments closer to the camera than the avatar pass the depth test,
   so furniture in front correctly covers the figure and furniture
   behind it does not. */
const occCanvas = $("occluders");
const og = occCanvas.getContext("webgl", { antialias: true, alpha: true, powerPreference: "low-power" });
const OVS = `attribute vec3 p; attribute vec3 n; attribute vec3 c;
uniform mat4 mvp; varying vec3 vN; varying vec3 vC; varying vec3 vP;
void main(){ vN=n; vC=c; vP=p; gl_Position=mvp*vec4(p,1.0); }`;
const OFS = `precision mediump float;
uniform vec3 amb; uniform vec3 sunDir; uniform vec3 sunCol; uniform vec3 lampPos; uniform vec3 lampCol;
varying vec3 vN; varying vec3 vC; varying vec3 vP;
void main(){
  vec3 n = normalize(vN);
  float dif = max(dot(n, normalize(sunDir)), 0.0);
  vec3 ld = lampPos - vP; float dist = length(ld);
  float lamp = max(dot(n, ld / max(dist, 0.001)), 0.0) / (1.0 + dist * dist * 0.55);
  gl_FragColor = vec4(vC * (amb + sunCol * dif + lampCol * lamp), 1.0);
}`;
let occProg = null, occBuf = null, occCount = 0, occKey = "", OCC = {}, OUNI = {};
if (og) {
  const sh = (type, src) => { const x = og.createShader(type); og.shaderSource(x, src); og.compileShader(x); return x; };
  occProg = og.createProgram();
  og.attachShader(occProg, sh(og.VERTEX_SHADER, OVS));
  og.attachShader(occProg, sh(og.FRAGMENT_SHADER, OFS));
  og.linkProgram(occProg); og.useProgram(occProg);
  for (const n of ["p", "n", "c"]) OCC[n] = og.getAttribLocation(occProg, n);
  for (const n of ["mvp", "amb", "sunDir", "sunCol", "lampPos", "lampCol"]) OUNI[n] = og.getUniformLocation(occProg, n);
  occBuf = og.createBuffer();
  og.enable(og.DEPTH_TEST); og.enable(og.SCISSOR_TEST);
}
function occluderBoxes(r) {
  const W = r.width, D = r.depth, F = r.furniture, out = [];
  const add = (cx, y0, cz, w, h, d, col) => out.push({ cx, y0, cz, w, h, d, col });
  if (F.sofa) {
    const c = [0.36, 0.48, 0.44];
    add(-W / 2 + 1.15, 0.12, 0.9, 1.0, 0.45, 2.6, c);
    add(-W / 2 + 0.72, 0.12, 0.9, 0.28, 0.95, 2.6, c);
    add(-W / 2 + 1.15, 0.12, 2.12, 1.0, 0.72, 0.24, c);
    add(-W / 2 + 1.15, 0.12, -0.32, 1.0, 0.72, 0.24, c);
  }
  if (F.table) {
    add(0, 0.7, 0.3, 1.5, 0.06, 0.85, [0.45, 0.32, 0.2]);
    for (const [lx, lz] of [[-0.65, -0.05], [0.65, -0.05], [-0.65, 0.65], [0.65, 0.65]])
      add(lx, 0, lz, 0.07, 0.7, 0.07, [0.35, 0.24, 0.15]);
  }
  if (F.lamp) {
    add(W / 2 - 0.65, 0, -D / 2 + 0.65, 0.07, 1.32, 0.07, [0.25, 0.25, 0.27]);
    add(W / 2 - 0.65, 1.28, -D / 2 + 0.65, 0.4, 0.34, 0.4, [1.0, 0.86, 0.6]);
  }
  if (F.plant) {
    add(-W / 2 + 0.55, 0, -D / 2 + 0.55, 0.42, 0.45, 0.42, [0.62, 0.36, 0.26]);
    add(-W / 2 + 0.55, 0.45, -D / 2 + 0.55, 0.55, 0.75, 0.55, [0.24, 0.48, 0.28]);
    add(-W / 2 + 0.55, 1.05, -D / 2 + 0.55, 0.38, 0.5, 0.38, [0.3, 0.56, 0.32]);
  }
  if (F.shelf) add(W / 2 - 0.35, 0, 1.2, 0.55, 1.9, 1.5, [0.42, 0.3, 0.2]);
  if (F.armchair) add(W / 2 - 1.15, 0.1, 1.95, 0.9, 0.85, 0.9, [0.7, 0.36, 0.33]);
  if (F.chair) add(-1.35, 0.1, 1.55, 0.45, 0.85, 0.45, [0.55, 0.4, 0.28]);
  if (F.sideTable) add(-W / 2 + 0.55, 0, -1.35, 0.55, 0.72, 0.85, [0.45, 0.33, 0.22]);
  return out;
}
function buildOccluders(r) {
  const key = JSON.stringify([r.width, r.depth, r.furniture]);
  if (key === occKey) return;
  occKey = key;
  const V = [];
  const quad = (a, b, c, d, n, col) => {
    for (const p of [a, b, c, a, c, d]) V.push(p[0], p[1], p[2], n[0], n[1], n[2], col[0], col[1], col[2]);
  };
  for (const b of occluderBoxes(r)) {
    const x0 = b.cx - b.w / 2, x1 = b.cx + b.w / 2, y0 = b.y0, y1 = b.y0 + b.h;
    const z0 = b.cz - b.d / 2, z1 = b.cz + b.d / 2;
    quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], b.col);
    quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], b.col);
    quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], b.col);
    quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], b.col);
    quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], b.col);
  }
  og.bindBuffer(og.ARRAY_BUFFER, occBuf);
  og.bufferData(og.ARRAY_BUFFER, new Float32Array(V), og.STATIC_DRAW);
  occCount = V.length / 9;
}
const primeBuf = og ? og.createBuffer() : null;
function drawOcclusion(r, sun, lampOn, rects) {
  if (!og || !rects.length) { if (og) { og.disable(og.SCISSOR_TEST); og.clearColor(0, 0, 0, 0); og.clear(og.COLOR_BUFFER_BIT | og.DEPTH_BUFFER_BIT); og.enable(og.SCISSOR_TEST); } return; }
  buildOccluders(r);
  const dpr = occCanvas.width / Math.max(viewW, 1);
  og.useProgram(occProg);
  og.uniformMatrix4fv(OUNI.mvp, false, mvp);
  og.uniform3fv(OUNI.amb, sun.amb);
  og.uniform3fv(OUNI.sunDir, sun.sunDir);
  og.uniform3fv(OUNI.sunCol, sun.sunCol);
  og.uniform3f(OUNI.lampPos, r.width / 2 - 0.65, 1.45, -r.depth / 2 + 0.65);
  og.uniform3f(OUNI.lampCol, 1.15 * lampOn, 0.82 * lampOn, 0.5 * lampOn);
  og.disable(og.SCISSOR_TEST);
  og.clearColor(0, 0, 0, 0);
  og.clear(og.COLOR_BUFFER_BIT | og.DEPTH_BUFFER_BIT);
  og.enable(og.SCISSOR_TEST);
  const bindAttrs = () => {
    const stride = 9 * 4;
    const attr = (loc, size, off) => { og.enableVertexAttribArray(loc); og.vertexAttribPointer(loc, size, og.FLOAT, false, stride, off * 4); };
    attr(OCC.p, 3, 0); attr(OCC.n, 3, 3); attr(OCC.c, 3, 6);
  };
  // farthest first so nearer avatars' rects repaint last
  for (const rect of rects.slice().sort((a, b) => b.depth - a.depth)) {
    const sx = Math.max(0, Math.floor(rect.x * dpr)), sy = Math.max(0, Math.floor((viewH - rect.y - rect.h) * dpr));
    og.scissor(sx, sy, Math.ceil(rect.w * dpr), Math.ceil(rect.h * dpr));
    og.clear(og.DEPTH_BUFFER_BIT);
    // prime depth at the avatar's plane (invisible)
    const p = rect.person, hw = 0.34;
    const quadV = new Float32Array([
      p.x - hw, 0, p.z, 0, 0, 1, 0, 0, 0,  p.x + hw, 0, p.z, 0, 0, 1, 0, 0, 0,
      p.x + hw, AVATAR_H, p.z, 0, 0, 1, 0, 0, 0,  p.x - hw, 0, p.z, 0, 0, 1, 0, 0, 0,
      p.x + hw, AVATAR_H, p.z, 0, 0, 1, 0, 0, 0,  p.x - hw, AVATAR_H, p.z, 0, 0, 1, 0, 0, 0,
    ]);
    og.bindBuffer(og.ARRAY_BUFFER, primeBuf);
    og.bufferData(og.ARRAY_BUFFER, quadV, og.DYNAMIC_DRAW);
    bindAttrs();
    og.colorMask(false, false, false, false);
    og.depthMask(true); og.depthFunc(og.ALWAYS);
    og.drawArrays(og.TRIANGLES, 0, 6);
    // furniture closer than the avatar now wins the depth test
    og.colorMask(true, true, true, true);
    og.depthFunc(og.LESS);
    og.bindBuffer(og.ARRAY_BUFFER, occBuf);
    bindAttrs();
    og.drawArrays(og.TRIANGLES, 0, occCount);
  }
  og.disable(og.SCISSOR_TEST);
}

/* ---------------- main loop (30fps cap, pauses when hidden) ---------------- */
let lastFrame = 0, lastTick = performance.now();
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.75); // low-memory cap
  viewW = stage.clientWidth; viewH = stage.clientHeight;
  canvas.width = Math.round(viewW * dpr); canvas.height = Math.round(viewH * dpr);
  gl.viewport(0, 0, canvas.width, canvas.height);
  occCanvas.width = canvas.width; occCanvas.height = canvas.height;
  if (og) og.viewport(0, 0, occCanvas.width, occCanvas.height);
}
window.addEventListener("resize", resize);

function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden || now - lastFrame < 33) return;
  const dt = Math.min((now - lastTick) / 1000, 0.1);
  lastFrame = now; lastTick = now;
  const r = room();
  if (r.cycle) {
    r.time = (r.time + dt * r.cycleSpeed * 0.05) % 24; // full day ≈ 8min at speed 1
    if (document.activeElement !== $("rTime")) { $("rTime").value = r.time; $("timeVal").textContent = fmtTime(r.time); }
  }
  $("clock").textContent = "🕐 " + fmtTime(r.time);
  // gentle wander
  for (const p of r.people) {
    if (p.tx === undefined && Math.random() < dt * 0.05) {
      const spot = freeSpot(r);
      p.tx = spot.x; p.tz = spot.z;
    }
    if (p.tx !== undefined) {
      const dx = p.tx - p.x, dz = p.tz - p.z, dist = Math.hypot(dx, dz);
      const step = Math.min(dist, dt * 0.85); // walking pace ~0.85 m/s
      if (dist > 1e-6) { p.x += (dx / dist) * step; p.z += (dz / dist) * step; }
      if (dist < 0.06) { delete p.tx; delete p.tz; }
      else if (p.stuckAt && Math.hypot(p.x - p.stuckAt.x, p.z - p.stuckAt.z) < 0.01) {
        p.stuckTime = (p.stuckTime || 0) + dt;
        if (p.stuckTime > 1.2) { delete p.tx; delete p.tz; p.stuckTime = 0; } // blocked: give up, pick a new spot later
      } else p.stuckTime = 0;
      p.stuckAt = { x: p.x, z: p.z };
    }
  }
  separatePeople(r);
  for (const p of r.people) resolveCollisions(r, p);
  refreshTextures(); buildGeometry(); computeMVP();
  const sun = sunState(r.time);
  const lampOn = r.lamps && r.furniture.lamp ? clamp(1 - sun.day * 1.5, 0, 1) : 0;
  gl.clearColor(sun.skyTop[0] * 0.4, sun.skyTop[1] * 0.4, sun.skyTop[2] * 0.4, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.uniformMatrix4fv(UNI.mvp, false, mvp);
  gl.uniform3fv(UNI.amb, sun.amb);
  gl.uniform3fv(UNI.sunDir, sun.sunDir);
  gl.uniform3fv(UNI.sunCol, sun.sunCol);
  gl.uniform3f(UNI.lampPos, r.width / 2 - 0.65, 1.45, -r.depth / 2 + 0.65);
  gl.uniform3f(UNI.lampCol, 1.15 * lampOn, 0.82 * lampOn, 0.5 * lampOn);
  gl.uniform3fv(UNI.skyTop, sun.skyTop);
  gl.uniform3fv(UNI.skyBot, sun.skyBot);
  gl.uniform2fv(UNI.sunUv, sun.sunUv);
  gl.uniform1f(UNI.night, sun.night);
  gl.bindBuffer(gl.ARRAY_BUFFER, geoBuf);
  const stride = 13 * 4;
  const attr = (loc, size, off) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off * 4); };
  attr(LOC.p, 3, 0); attr(LOC.n, 3, 3); attr(LOC.uv, 2, 6); attr(LOC.c, 4, 8); attr(LOC.t, 1, 12);
  gl.drawArrays(gl.TRIANGLES, 0, geoCount);
  // project avatars
  const occRects = [];
  for (const p of r.people) {
    const rec = mounted.get(p.id);
    if (!rec) continue;
    const feet = project(p.x, 0, p.z), head = project(p.x, AVATAR_H * FIGURE_PAD, p.z);
    if (!feet || !head) { rec.el.style.display = "none"; continue; }
    const h = clamp(feet.y - head.y, 60, viewH * 0.92);
    rec.el.style.display = "";
    rec.el.style.left = feet.x + "px";
    rec.el.style.top = feet.y + "px";
    rec.el.style.zIndex = Math.round(1000 - feet.depth * 10);
    const w = Math.round(h * 0.62);
    occRects.push({ x: feet.x - w / 2, y: feet.y - h, w, h, depth: feet.depth, person: p });
    if (rec.fig.dataset.w !== String(w)) {
      rec.fig.dataset.w = String(w);
      rec.fig.style.width = w + "px"; rec.fig.style.height = Math.round(h) + "px";
    }
  }
  drawOcclusion(r, sun, lampOn, occRects);
}

resize();
renderRooms();
syncEditor();
mountRoom();
requestAnimationFrame(frame);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
