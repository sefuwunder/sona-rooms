/* Sona Rooms engine v2 — three.js renderer speaking Floorcery's design
   language (github.com/kafk3d/floorcery, MIT):
   - millimetre units in the project model, metres in the scene
   - Wall {id,start,end,thickness,height,type}, Room {id,name,poly,mat,use}
   - Furniture {id,type,cx,cy,w,d,h,rot,elev,color,catalogItemId,modelAssetId}
   - readable ids (sofa-otter), a furniture catalog repository with real
     dimensions, doors/windows as openings in walls
   Rooms are connected into one home by an autodesign layout algorithm
   (shelf packing + adjacency spanning tree -> doors on shared walls),
   and avatars live in the scene as billboards with true depth. */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export const AVATAR_H = 1.72;
export const ROOM_H = 2.7;
const MM = 1000;

/* ---------- furniture catalog repository (Floorcery-shaped) ---------- */
export const CATALOG = [
  { id: "sofa-lounge", type: "sofa", name: "Lounge sofa", w: 1960, d: 820, h: 920, modelAssetId: "loungeSofa", source: "Kenney Furniture Kit", license: "CC0", color: "#b04a3f" },
  { id: "armchair-lounge", type: "armchair", name: "Lounge armchair", w: 980, d: 820, h: 920, modelAssetId: "loungeChair", source: "Kenney Furniture Kit", license: "CC0", color: "#b04a3f" },
  { id: "chair-rounded", type: "chair", name: "Rounded chair", w: 400, d: 400, h: 910, modelAssetId: "chairRounded", source: "Kenney Furniture Kit", license: "CC0", color: "#8c6647" },
  { id: "table-round", type: "table", name: "Round table", w: 1600, d: 1390, h: 730, modelAssetId: "tableRound", source: "Kenney Furniture Kit", license: "CC0", color: "#7a5636" },
  { id: "bookcase-closed", type: "shelf", name: "Bookcase", w: 800, d: 500, h: 1700, modelAssetId: "bookcaseClosed", source: "Kenney Furniture Kit", license: "CC0", color: "#6b4a30" },
  { id: "side-table-drawers", type: "sideTable", name: "Side table with drawers", w: 1070, d: 440, h: 770, modelAssetId: "sideTableDrawers", source: "Kenney Furniture Kit", license: "CC0", color: "#7a5636" },
  { id: "lamp-floor-round", type: "lamp", name: "Floor lamp", w: 300, d: 350, h: 1720, modelAssetId: "lampRoundFloor", source: "Kenney Furniture Kit", license: "CC0", color: "#e8d9a0" },
  { id: "rug-rectangle", type: "rug", name: "Rug", w: 3140, d: 1840, h: 20, modelAssetId: "rugRectangle", source: "Kenney Furniture Kit", license: "CC0", color: "#9e4a3a", walkable: true },
  { id: "plant-potted", type: "plant", name: "Potted plant", w: 420, d: 480, h: 1310, modelAssetId: "pottedPlant", source: "Kenney Furniture Kit", license: "CC0", color: "#3d7a44" },
  { id: "radio-table", type: "radio", name: "Radio", w: 630, d: 200, h: 460, modelAssetId: "radio", source: "Kenney Furniture Kit", license: "CC0", color: "#5a6b6b", elev: 740 },
  { id: "tv-wall", type: "tv", name: "Wall TV", w: 1800, d: 90, h: 1000, modelAssetId: null, source: "built-in", license: "—", color: "#14181c", elev: 850, wallMounted: true },
  { id: "art-framed", type: "art", name: "Framed art", w: 1200, d: 60, h: 900, modelAssetId: null, source: "built-in", license: "—", color: "#4d3826", elev: 1100, wallMounted: true },
];
export const catalogByType = Object.fromEntries(CATALOG.map((c) => [c.type, c]));

const ID_WORDS = ["otter","heron","lynx","comet","badger","falcon","puffin","beaver","bison","koala","lemur","llama","panda","raven","robin","swift","wren","finch","lark","owl","hawk","eagle","crane","stork","ibis","kiwi","gecko","iguana","newt","toad","frog","trout","pike","perch","carp","tuna","squid","orca","seal","walrus","narwhal","dolphin","whale","shark","manta","crab","lobster","oyster","clam","urchin","moose","elk","deer","hare","rabbit","mole","vole","shrew","hedgehog","ferret","mink","stoat","marten","fox","wolf","bear","tiger","lion","puma","jaguar","ocelot","cheetah","zebra","giraffe"];
export function readableId(type, taken = new Set()) {
  for (const w of ID_WORDS) {
    const id = `${type}-${w}`;
    if (!taken.has(id)) { taken.add(id); return id; }
  }
  let n = 2;
  while (taken.has(`${type}-${n}`)) n++;
  const id = `${type}-${n}`; taken.add(id); return id;
}
const roomUse = (name) =>
  /studio|office|desk/i.test(name) ? "office" :
  /cabin|bed/i.test(name) ? "bedroom" :
  /kitchen/i.test(name) ? "kitchen" : "living";

/* ---------- autodesign: pack rooms into a connected home ----------
   Shelf packing by area (seeded order), then doors are chosen as a
   maximum-overlap spanning tree over room adjacencies, so every room
   is reachable through doorways on shared walls. */
function seededRand(seed) {
  let s = (seed >>> 0) || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
export function autodesign(rooms, seed = 7) {
  const rand = seededRand(seed);
  const items = rooms.map((r) => ({ id: r.id, w: r.width, d: r.depth, area: r.width * r.depth, jitter: rand() }));
  items.sort((a, b) => b.area * (0.7 + b.jitter * 0.6) - a.area * (0.7 + a.jitter * 0.6));
  const totalArea = items.reduce((s, i) => s + i.area, 0);
  const rowWidth = Math.max(...items.map((i) => i.w), Math.sqrt(totalArea) * 1.35);
  const placed = new Map();
  let x = 0, z = 0, rowDepth = 0;
  for (const it of items) {
    if (x > 0 && x + it.w > rowWidth + 0.01) { x = 0; z += rowDepth; rowDepth = 0; }
    placed.set(it.id, { x, z, w: it.w, d: it.d });
    x += it.w; rowDepth = Math.max(rowDepth, it.d);
  }
  const bounds = { w: Math.max(...[...placed.values()].map((p) => p.x + p.w)), d: z + rowDepth };
  // adjacencies with shared-wall overlap
  const adj = [];
  const list = [...placed.entries()];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const [idA, a] = list[i], [idB, b] = list[j];
    const eps = 0.02;
    if (Math.abs(a.x + a.w - b.x) < eps || Math.abs(b.x + b.w - a.x) < eps) {
      const lo = Math.max(a.z, b.z), hi = Math.min(a.z + a.d, b.z + b.d);
      if (hi - lo >= 1.1) adj.push({ a: idA, b: idB, overlap: hi - lo, vertical: true, at: Math.abs(a.x + a.w - b.x) < eps ? a.x + a.w : b.x + b.w, lo, hi });
    }
    if (Math.abs(a.z + a.d - b.z) < eps || Math.abs(b.z + b.d - a.z) < eps) {
      const lo = Math.max(a.x, b.x), hi = Math.min(a.x + a.w, b.x + b.w);
      if (hi - lo >= 1.1) adj.push({ a: idA, b: idB, overlap: hi - lo, vertical: false, at: Math.abs(a.z + a.d - b.z) < eps ? a.z + a.d : b.z + b.d, lo, hi });
    }
  }
  // maximum spanning tree (Prim) -> doorways
  const doors = [];
  if (list.length > 1) {
    const inTree = new Set([list[0][0]]);
    while (inTree.size < list.length) {
      const cand = adj.filter((e) => inTree.has(e.a) !== inTree.has(e.b)).sort((p, q) => q.overlap - p.overlap)[0];
      if (!cand) break;
      const mid = (cand.lo + cand.hi) / 2;
      doors.push({
        a: cand.a, b: cand.b, vertical: cand.vertical,
        x: cand.vertical ? cand.at : mid, z: cand.vertical ? mid : cand.at,
        width: 0.92, height: 2.05,
      });
      inTree.add(inTree.has(cand.a) ? cand.b : cand.a);
    }
  }
  return { placed, doors, bounds, seed };
}

/* ---------- Floorcery project export / import (mm) ---------- */
export function furniturePlacements(r) {
  const W = r.width, D = r.depth;
  return {
    sofa: [-W / 2 + 0.55, 0.9, Math.PI / 2], armchair: [W / 2 - 1.15, 1.95, -0.65],
    chair: [-1.35, 1.55, 2.75], table: [0, 0.3, Math.PI / 2],
    sideTable: [-W / 2 + 0.55, -1.35, Math.PI / 2], shelf: [W / 2 - 0.32, 1.2, -Math.PI / 2],
    lamp: [W / 2 - 0.65, -D / 2 + 0.65, 0], plant: [-W / 2 + 0.55, -D / 2 + 0.55, 0],
    rug: [0, 0.3, 0], radio: [0.38, 0.28, -0.4], tv: [0, -D / 2 + 0.14, 0], art: [-W / 2 + 0.06, -0.9, Math.PI / 2],
  };
}
export function toFloorceryProject(rooms, layout) {
  const taken = new Set();
  const walls = [], roomList = [], furniture = [], doors = [], windows = [];
  for (const r of rooms) {
    const p = layout.placed.get(r.id);
    const x0 = Math.round(p.x * MM), y0 = Math.round(p.z * MM);
    const x1 = Math.round((p.x + p.w) * MM), y1 = Math.round((p.z + p.d) * MM);
    roomList.push({ id: r.id, name: r.name, poly: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], mat: r.floor, use: roomUse(r.name) });
    const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    for (let i = 0; i < 4; i++) {
      const [sx, sy] = corners[i], [ex, ey] = corners[(i + 1) % 4];
      walls.push({ id: readableId("wall", taken), start: { x: sx, y: sy }, end: { x: ex, y: ey }, thickness: 120, height: ROOM_H * MM, type: "partition", loadBearing: false });
    }
    const places = furniturePlacements(r);
    for (const [type, on] of Object.entries(r.furniture)) {
      if (!on || !catalogByType[type]) continue;
      const c = catalogByType[type], [lx, lz, rot] = places[type];
      furniture.push({
        id: readableId(type, taken), type, name: c.name,
        cx: Math.round((p.x + p.w / 2 + lx) * MM), cy: Math.round((p.z + p.d / 2 + lz) * MM),
        w: c.w, d: c.d, h: c.h, rot: Math.round(rot * 180 / Math.PI), elev: c.elev || 0,
        color: c.color, catalogItemId: c.id, modelAssetId: c.modelAssetId,
      });
    }
    for (let i = 0; i < r.windows; i++) {
      const ww = 1050 * r.winSize, cx = x0 + (x1 - x0) * (i + 1) / (r.windows + 1);
      windows.push([Math.round(cx - ww / 2), y0, Math.round(ww), 120]);
    }
  }
  for (const d of layout.doors) {
    doors.push({
      rect: d.vertical
        ? [Math.round(d.x * MM) - 60, Math.round((d.z - d.width / 2) * MM), 120, Math.round(d.width * MM)]
        : [Math.round((d.x - d.width / 2) * MM), Math.round(d.z * MM) - 60, Math.round(d.width * MM), 120],
      h: [0, 0], c: [0, 0], o: [0, 0], len: Math.round(d.width * MM), height: Math.round(d.height * MM),
      name: `${d.a} ↔ ${d.b}`,
    });
  }
  return {
    app: "sona-rooms", floorceryCompatible: true, version: 2, units: "mm",
    architecture: { ceilingHeight: ROOM_H * MM, wallSegments: walls, rooms: roomList, doors, windows },
    furniture, catalog: CATALOG,
  };
}
export function fromFloorceryProject(json) {
  const arch = json.architecture || {};
  const rooms = (arch.rooms || []).map((fr, i) => {
    const xs = fr.poly.map((p) => p[0] / MM), ys = fr.poly.map((p) => p[1] / MM);
    const w = Math.max(...xs) - Math.min(...xs), d = Math.max(...ys) - Math.min(...ys);
    const furniture = {};
    for (const f of json.furniture || []) {
      const cx = f.cx / MM, cy = f.cy / MM;
      if (cx >= Math.min(...xs) && cx <= Math.max(...xs) && cy >= Math.min(...ys) && cy <= Math.max(...ys) && catalogByType[f.type])
        furniture[f.type] = true;
    }
    return {
      id: fr.id || `room-${i}`, name: fr.name || `Room ${i + 1}`,
      floor: ["oak","walnut","tile","carpet","concrete"].includes(fr.mat) ? fr.mat : "oak",
      wall: "#e8e2d4", accent: "#7d9b8a", finish: "flat", windows: 2, winSize: 1.1,
      width: Math.round(w * 2) / 2, depth: Math.round(d * 2) / 2,
      time: 10.5, cycle: true, cycleSpeed: 0.6, lamps: true, modelStyle: "kenney",
      furniture: { sofa: false, table: false, rug: false, lamp: false, plant: false, shelf: false, tv: false, art: false, armchair: false, chair: false, sideTable: false, radio: false, ...furniture },
      people: [],
    };
  });
  return rooms;
}

/* ---------- pathfinding over the connected home (grid A*) ---------- */
export function buildNavGrid(rooms, layout) {
  const cell = 0.25;
  const gw = Math.ceil(layout.bounds.w / cell), gd = Math.ceil(layout.bounds.d / cell);
  const blocked = new Uint8Array(gw * gd).fill(1);
  const idx = (gx, gz) => gz * gw + gx;
  for (const r of rooms) {
    const p = layout.placed.get(r.id);
    const places = furniturePlacements(r);
    for (let gz = 0; gz < gd; gz++) for (let gx = 0; gx < gw; gx++) {
      const wx = (gx + 0.5) * cell, wz = (gz + 0.5) * cell;
      if (wx < p.x + 0.3 || wx > p.x + p.w - 0.3 || wz < p.z + 0.3 || wz > p.z + p.d - 0.3) continue;
      let hit = false;
      for (const [type, on] of Object.entries(r.furniture)) {
        if (!on || !catalogByType[type] || catalogByType[type].walkable || catalogByType[type].wallMounted || type === "radio") continue;
        const c = catalogByType[type], [lx, lz, rot] = places[type];
        const fx = p.x + p.w / 2 + lx, fz = p.z + p.d / 2 + lz;
        const hw = (Math.abs(Math.sin(rot)) > 0.7 ? c.d : c.w) / MM / 2 + 0.24;
        const hd = (Math.abs(Math.sin(rot)) > 0.7 ? c.w : c.d) / MM / 2 + 0.24;
        if (Math.abs(wx - fx) < hw && Math.abs(wz - fz) < hd) { hit = true; break; }
      }
      if (!hit) blocked[idx(gx, gz)] = 0;
    }
  }
  // carve doorways
  for (const d of layout.doors) {
    for (let gz = 0; gz < gd; gz++) for (let gx = 0; gx < gw; gx++) {
      const wx = (gx + 0.5) * cell, wz = (gz + 0.5) * cell;
      const along = d.vertical ? Math.abs(wz - d.z) : Math.abs(wx - d.x);
      const across = d.vertical ? Math.abs(wx - d.x) : Math.abs(wz - d.z);
      if (along < d.width / 2 && across < 0.45) blocked[idx(gx, gz)] = 0;
    }
  }
  return { cell, gw, gd, blocked };
}
export function findPath(nav, from, to) {
  const { cell, gw, gd, blocked } = nav;
  const toCell = (p) => {
    let cx = Math.floor(p.x / cell), cz = Math.floor(p.z / cell);
    if (!blocked[cz * gw + cx]) return [cx, cz];
    for (let rad = 1; rad < 12; rad++)
      for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
        const nx = cx + dx, nz = cz + dz;
        if (nx >= 0 && nz >= 0 && nx < gw && nz < gd && !blocked[nz * gw + nx]) return [nx, nz];
      }
    return [cx, cz];
  };
  const [sx, sz] = toCell(from), [tx, tz] = toCell(to);
  const key = (x, z) => z * gw + x;
  const open = [[0, sx, sz]], came = new Map(), gScore = new Map([[key(sx, sz), 0]]);
  const h = (x, z) => Math.hypot(x - tx, z - tz);
  let guard = 0;
  while (open.length && guard++ < 20000) {
    open.sort((a, b) => a[0] - b[0]);
    const [, cx, cz] = open.shift();
    if (cx === tx && cz === tz) {
      const path = [];
      let k = key(cx, cz);
      while (k !== undefined) { path.push({ x: (k % gw + 0.5) * cell, z: (Math.floor(k / gw) + 0.5) * cell }); k = came.get(k); }
      return path.reverse();
    }
    for (const [dx, dz] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]) {
      const nx = cx + dx, nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= gw || nz >= gd || blocked[key(nx, nz)]) continue;
      const g = gScore.get(key(cx, cz)) + Math.hypot(dx, dz);
      if (g < (gScore.get(key(nx, nz)) ?? Infinity)) {
        gScore.set(key(nx, nz), g); came.set(key(nx, nz), key(cx, cz));
        open.push([g + h(nx, nz), nx, nz]);
      }
    }
  }
  return null;
}

/* ---------- three.js scene ---------- */
function canvasTex(draw, w = 256, h = 256) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const FLOORS = {
  oak: ["#b98a5a", "#9a6f45"], walnut: ["#6e4f36", "#543b28"],
  tile: ["#cfd8d4", "#9fb3ac"], carpet: ["#7d8a99", "#66727f"], concrete: ["#a8a8a4", "#8f8f8b"],
};
function floorTexture(kind) {
  const [base, dark] = FLOORS[kind] || FLOORS.oak;
  return canvasTex((g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    if (kind === "tile") {
      g.strokeStyle = dark; g.lineWidth = 3;
      for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * w / 4, 0); g.lineTo(i * w / 4, h); g.stroke(); g.beginPath(); g.moveTo(0, i * h / 4); g.lineTo(w, i * h / 4); g.stroke(); }
    } else if (kind === "carpet" || kind === "concrete") {
      for (let i = 0; i < 2600; i++) { g.fillStyle = Math.random() < 0.5 ? dark : base; g.globalAlpha = 0.25; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
      g.globalAlpha = 1;
    } else {
      const rows = 6;
      for (let rI = 0; rI < rows; rI++) {
        g.fillStyle = rI % 2 ? dark : base; g.globalAlpha = 0.35;
        g.fillRect(0, rI * h / rows, w, h / rows); g.globalAlpha = 1;
        g.strokeStyle = "rgba(60,40,20,.55)"; g.lineWidth = 2;
        g.strokeRect(-2, rI * h / rows, w + 4, h / rows);
        g.beginPath(); const seam = ((rI * 97) % w); g.moveTo(seam, rI * h / rows); g.lineTo(seam, (rI + 1) * h / rows); g.stroke();
        g.strokeStyle = "rgba(80,55,30,.25)"; g.lineWidth = 1;
        for (let i = 0; i < 7; i++) { const y = rI * h / rows + Math.random() * h / rows; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w / 3, y + 3, 2 * w / 3, y - 3, w, y); g.stroke(); }
      }
    }
  });
}
function wallTexture(finish, color) {
  return canvasTex((g, w, h) => {
    g.fillStyle = color; g.fillRect(0, 0, w, h);
    if (finish === "stripes") { g.fillStyle = "rgba(0,0,0,.08)"; for (let x = 0; x < w; x += 32) g.fillRect(x, 0, 14, h); }
    if (finish === "dots") { g.fillStyle = "rgba(0,0,0,.10)"; for (let y = 16; y < h; y += 42) for (let x = 16; x < w; x += 42) { g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); } }
  });
}

export function createEngine(canvas, { onAvatarTap } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 200);
  const hemi = new THREE.HemisphereLight(0xdfeaf5, 0x8a7a66, 0.9);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  scene.add(sun); scene.add(sun.target);
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(80, 16, 12),
    new THREE.MeshBasicMaterial({ side: THREE.BackSide, color: 0x9fc4e8, fog: false })
  );
  scene.add(sky);

  let home = new THREE.Group(); scene.add(home);
  let lampLights = [];
  const loader = new GLTFLoader();
  const modelCache = new Map();
  const cam = { yaw: 0.5, pitch: 0.62, dist: 16, target: new THREE.Vector3(4, 0.8, 3) };
  let viewW = 1, viewH = 1;

  const peopleGroup = new THREE.Group(); scene.add(peopleGroup);
  const sprites = new Map(); // personId -> {sprite,label}
  function labelSprite(name) {
    const tex = canvasTex((g, w, h) => {
      g.font = "600 44px system-ui"; g.textAlign = "center";
      const tw = g.measureText(name).width + 36;
      g.fillStyle = "rgba(16,24,20,.72)";
      g.beginPath(); g.roundRect((w - tw) / 2, h / 2 - 34, tw, 68, 34); g.fill();
      g.fillStyle = "#fff"; g.fillText(name, w / 2, h / 2 + 16);
    }, 512, 128);
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    s.scale.set(1.15, 0.29, 1);
    return s;
  }
  function fallbackTex() {
    const tex = canvasTex((g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.fillStyle = "#7d9b8a";
      g.beginPath(); g.arc(w / 2, h * 0.16, w * 0.13, 0, 7); g.fill();
      g.beginPath(); g.roundRect(w * 0.34, h * 0.3, w * 0.32, h * 0.42, 26); g.fill();
      g.fillRect(w * 0.38, h * 0.7, w * 0.09, h * 0.28); g.fillRect(w * 0.53, h * 0.7, w * 0.09, h * 0.28);
    }, 256, 512);
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }
  const fallback = fallbackTex();

  function setPeople(people) {
    const seen = new Set();
    for (const p of people) {
      seen.add(p.id);
      let rec = sprites.get(p.id);
      if (!rec) {
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: fallback, transparent: true }));
        sprite.scale.set(AVATAR_H * 0.56, AVATAR_H, 1);
        sprite.userData.personId = p.id;
        const label = labelSprite(p.name);
        peopleGroup.add(sprite, label);
        rec = { sprite, label };
        sprites.set(p.id, rec);
      }
      rec.sprite.position.set(p.wx, AVATAR_H / 2, p.wz);
      rec.label.position.set(p.wx, AVATAR_H + 0.24, p.wz);
    }
    for (const [id, rec] of sprites) if (!seen.has(id)) {
      peopleGroup.remove(rec.sprite, rec.label);
      sprites.delete(id);
    }
  }
  function setAvatarTexture(id, url) {
    const rec = sprites.get(id);
    if (!rec || !url) return;
    new THREE.TextureLoader().load(url, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      rec.sprite.material.map = tex;
      rec.sprite.material.needsUpdate = true;
    });
  }

  function box(w, h, d, mat, x, y, z, parent = home) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true; m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  /* wall segment with openings: openings = [{from,to,y0,y1}] along length */
  function wallWithOpenings(x0, z0, x1, z1, mat, openings = []) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const ang = Math.atan2(z1 - z0, x1 - x0);
    const group = new THREE.Group();
    group.position.set(x0, 0, z0); group.rotation.y = -ang;
    home.add(group);
    const cuts = openings.slice().sort((a, b) => a.from - b.from);
    let cursor = 0;
    const seg = (from, to, y0, y1) => {
      if (to - from < 0.01 || y1 - y0 < 0.01) return;
      box(to - from, y1 - y0, 0.12, mat, (from + to) / 2, (y0 + y1) / 2, 0, group);
    };
    for (const o of cuts) {
      seg(cursor, o.from, 0, ROOM_H);
      seg(o.from, o.to, 0, o.y0);
      seg(o.from, o.to, o.y1, ROOM_H);
      cursor = Math.max(cursor, o.to);
    }
    seg(cursor, len, 0, ROOM_H);
    return group;
  }

  function loadModel(assetId) {
    if (!modelCache.has(assetId)) {
      modelCache.set(assetId, loader.loadAsync(`models/${assetId}.glb`).catch(() => null));
    }
    return modelCache.get(assetId);
  }

  function setHome(rooms, layout, activeId) {
    scene.remove(home);
    home.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    home = new THREE.Group(); scene.add(home);
    lampLights = [];
    const doorOpenings = new Map(); // roomId -> {side: [openings]}
    for (const d of layout.doors) {
      for (const rid of [d.a, d.b]) {
        const p = layout.placed.get(rid);
        let side, along;
        if (d.vertical) { side = Math.abs(d.x - p.x) < 0.02 ? "west" : "east"; along = d.z - p.z; }
        else { side = Math.abs(d.z - p.z) < 0.02 ? "north" : "south"; along = d.x - p.x; }
        if (!doorOpenings.has(rid)) doorOpenings.set(rid, {});
        (doorOpenings.get(rid)[side] ||= []).push({ from: along - d.width / 2, to: along + d.width / 2, y0: 0, y1: d.height });
      }
    }
    for (const r of rooms) {
      const p = layout.placed.get(r.id);
      const cx = p.x + p.w / 2, cz = p.z + p.d / 2;
      const fTex = floorTexture(r.floor);
      fTex.repeat.set(p.w / 2.2, p.d / 2.2);
      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(p.w, p.d),
        new THREE.MeshStandardMaterial({ map: fTex, roughness: 0.85 })
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(cx, 0, cz);
      floor.receiveShadow = true;
      home.add(floor);
      const wallMat = new THREE.MeshStandardMaterial({ map: wallTexture(r.finish, r.wall), roughness: 0.95 });
      const accentMat = new THREE.MeshStandardMaterial({ map: wallTexture(r.finish, r.accent), roughness: 0.95 });
      const openings = doorOpenings.get(r.id) || {};
      // windows on the north wall (exterior-facing in the layout's top row;
      // interior rooms simply get a lit opening)
      const winOpenings = [];
      const ww = 1.05 * r.winSize, wh = 1.4 * r.winSize;
      for (let i = 0; i < r.windows; i++) {
        const c = p.w * (i + 1) / (r.windows + 1);
        winOpenings.push({ from: c - ww / 2, to: c + ww / 2, y0: 0.85, y1: 0.85 + wh });
      }
      wallWithOpenings(p.x, p.z, p.x + p.w, p.z, accentMat, [...(openings.north || []), ...winOpenings]);
      wallWithOpenings(p.x + p.w, p.z + p.d, p.x, p.z + p.d, wallMat, (openings.south || []).map((o) => ({ ...o, from: p.w - o.to, to: p.w - o.from })));
      wallWithOpenings(p.x, p.z + p.d, p.x, p.z, wallMat, (openings.west || []).map((o) => ({ ...o, from: p.d - o.to, to: p.d - o.from })));
      wallWithOpenings(p.x + p.w, p.z, p.x + p.w, p.z + p.d, wallMat, openings.east || []);
      // baseboards + ceiling slab edge
      const bbMat = new THREE.MeshStandardMaterial({ color: 0xf2ede2, roughness: 0.8 });
      box(p.w, 0.09, 0.03, bbMat, cx, 0.045, p.z + 0.075);
      box(p.w, 0.09, 0.03, bbMat, cx, 0.045, p.z + p.d - 0.075);
      // furniture from the catalog repository
      const places = furniturePlacements(r);
      for (const [type, on] of Object.entries(r.furniture)) {
        if (!on || !catalogByType[type]) continue;
        const c = catalogByType[type], [lx, lz, rot] = places[type];
        const wx = cx + lx, wz = cz + lz, elev = (c.elev || 0) / MM;
        const placeBlock = () => {
          const m = box(c.w / MM, c.h / MM, c.d / MM,
            new THREE.MeshStandardMaterial({ color: c.color, roughness: 0.8 }),
            wx, elev + c.h / MM / 2, wz);
          m.rotation.y = rot;
          if (type === "tv") {
            const screen = box(c.w / MM - 0.16, c.h / MM - 0.16, 0.02,
              new THREE.MeshStandardMaterial({ color: 0x2a4a66, emissive: 0x1a3448, roughness: 0.3 }),
              wx, elev + c.h / MM / 2, wz + 0.06);
            screen.rotation.y = rot;
          }
        };
        if (r.modelStyle === "kenney" && c.modelAssetId) {
          loadModel(c.modelAssetId).then((gltf) => {
            if (!gltf) { placeBlock(); return; }
            const obj = gltf.scene.clone(true);
            obj.scale.setScalar(2); // Kenney half-scale -> metres
            const bb = new THREE.Box3().setFromObject(obj);
            const center = bb.getCenter(new THREE.Vector3());
            obj.position.set(wx - center.x, elev - bb.min.y, wz - center.z);
            const wrap = new THREE.Group();
            wrap.position.set(wx, 0, wz); wrap.rotation.y = rot;
            obj.position.x -= wx; obj.position.z -= wz;
            wrap.add(obj); home.add(wrap);
            obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
          });
        } else placeBlock();
        if (type === "lamp") {
          const pl = new THREE.PointLight(0xffd9a0, 0, 7, 1.6);
          pl.position.set(wx, 1.45, wz);
          home.add(pl);
          lampLights.push({ light: pl, room: r });
        }
      }
    }
    const b = layout.bounds;
    cam.target.set(b.w / 2, 0.8, b.d / 2);
    cam.dist = Math.max(b.w, b.d) * 1.55 + 4;
    sun.position.set(b.w / 2 + 12, 16, b.d / 2 - 8);
    sun.target.position.set(b.w / 2, 0, b.d / 2);
    Object.assign(sun.shadow.camera, { left: -b.w, right: b.w, top: b.d, bottom: -b.d, far: 60 });
    sun.shadow.camera.updateProjectionMatrix();
  }

  function setTimeOfDay(time, rooms) {
    const elev = Math.sin((time - 6) / 12 * Math.PI);
    const day = Math.max(0, Math.min(1, elev * 1.6));
    const dusk = Math.max(0, 1 - Math.abs(elev) * 3.2) * (time > 4 && time < 21 ? 1 : 0);
    hemi.intensity = 0.25 + day * 0.75;
    sun.intensity = day * 1.9;
    sun.color.setHSL(0.1, 0.55 * dusk, 0.72 + day * 0.2);
    const ang = (time - 6) / 12 * Math.PI;
    sun.position.x = cam.target.x + Math.cos(ang) * 18;
    sun.position.y = Math.max(2, Math.sin(ang) * 18);
    sky.material.color.setRGB(0.1 + day * 0.5 + dusk * 0.35, 0.14 + day * 0.55, 0.28 + day * 0.6 - dusk * 0.15);
    for (const { light, room } of lampLights)
      light.intensity = room.lamps && room.furniture.lamp ? Math.max(0, 1 - day * 1.5) * 14 : 0;
  }

  function resize(w, h) {
    viewW = w; viewH = h;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  function render() {
    camera.position.set(
      cam.target.x + Math.sin(cam.yaw) * Math.cos(cam.pitch) * cam.dist,
      cam.target.y + Math.sin(cam.pitch) * cam.dist,
      cam.target.z + Math.cos(cam.yaw) * Math.cos(cam.pitch) * cam.dist
    );
    camera.lookAt(cam.target);
    renderer.render(scene, camera);
  }
  function project(wx, wy, wz) {
    const v = new THREE.Vector3(wx, wy, wz).project(camera);
    if (v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * viewW, y: (-v.y * 0.5 + 0.5) * viewH };
  }
  function focusRoom(placed) {
    cam.target.set(placed.x + placed.w / 2, 0.8, placed.z + placed.d / 2);
    cam.dist = Math.max(placed.w, placed.d) * 1.5 + 3;
  }
  function focusHome(layout) {
    cam.target.set(layout.bounds.w / 2, 0.8, layout.bounds.d / 2);
    cam.dist = Math.max(layout.bounds.w, layout.bounds.d) * 1.55 + 4;
  }

  // orbit / zoom / tap
  let dragging = null, pinchDist = 0, downAt = 0, downPos = null;
  canvas.addEventListener("pointerdown", (e) => {
    dragging = { x: e.clientX, y: e.clientY };
    downAt = performance.now(); downPos = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    cam.yaw -= (e.clientX - dragging.x) * 0.005;
    cam.pitch = Math.max(0.08, Math.min(1.25, cam.pitch + (e.clientY - dragging.y) * 0.004));
    dragging = { x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener("pointerup", (e) => {
    const wasTap = performance.now() - downAt < 300 && downPos &&
      Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) < 6;
    dragging = null;
    if (!wasTap || !onAvatarTap) return;
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects([...sprites.values()].map((s) => s.sprite));
    if (hits.length) onAvatarTap(hits[0].object.userData.personId);
  });
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    cam.dist = Math.max(4, Math.min(60, cam.dist + Math.sign(e.deltaY) * 1.2));
  }, { passive: false });
  canvas.addEventListener("touchmove", (e) => {
    if (e.touches.length === 2) {
      const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      if (pinchDist) cam.dist = Math.max(4, Math.min(60, cam.dist - (d - pinchDist) * 0.03));
      pinchDist = d;
    }
  }, { passive: true });
  canvas.addEventListener("touchend", () => pinchDist = 0);

  return { setHome, setPeople, setAvatarTexture, setTimeOfDay, resize, render, project, focusRoom, focusHome, cam };
}
