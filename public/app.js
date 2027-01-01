import {
  createEngine, autodesign, buildNavGrid, findPath, CATALOG, catalogByType,
  toFloorceryProject, fromFloorceryProject, furniturePlacements, AVATAR_H,
} from "./engine.js";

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

/* ---------------- home layout (autodesign) ---------------- */
let layoutSeed = 7;
try { layoutSeed = JSON.parse(localStorage.getItem("sona-rooms-seed") || "7"); } catch {}
let layout = autodesign(rooms, layoutSeed);
let nav = buildNavGrid(rooms, layout);
const worldOf = (r, lx, lz) => {
  const p = layout.placed.get(r.id);
  return { x: p.x + p.w / 2 + lx, z: p.z + p.d / 2 + lz };
};
function roomAt(wx, wz) {
  for (const r of rooms) {
    const p = layout.placed.get(r.id);
    if (wx >= p.x && wx <= p.x + p.w && wz >= p.z && wz <= p.z + p.d) return r;
  }
  return null;
}
function migratePeople() {
  for (const r of rooms) for (const p of r.people) {
    if (p.wx === undefined) {
      const w = worldOf(r, p.x || 0, p.z || 0);
      p.wx = w.x; p.wz = w.z;
    }
    p.homeRoomId = p.homeRoomId || r.id;
  }
}
migratePeople();
const allPeople = () => rooms.flatMap((r) => r.people.map((p) => ({ ...p, _room: r })));
function freeSpotIn(r) {
  const p = layout.placed.get(r.id);
  for (let tries = 0; tries < 30; tries++) {
    const wx = p.x + 0.6 + Math.random() * (p.w - 1.2);
    const wz = p.z + 0.6 + Math.random() * (p.d - 1.2);
    const gx = Math.floor(wx / nav.cell), gz = Math.floor(wz / nav.cell);
    if (!nav.blocked[gz * nav.gw + gx]) return { wx, wz };
  }
  return { wx: p.x + p.w / 2, wz: p.z + p.d / 2 };
}

/* ---------------- engine ---------------- */
const engine = createEngine($("gl"), {
  onAvatarTap: (personId) => {
    const found = allPeople().find((p) => p.id === personId);
    if (!found) return;
    const person = found._room.people.find((p) => p.id === personId);
    playClip(person, "GenericWave");
    say(person, greetings[Math.floor(Math.random() * greetings.length)]);
  },
});
function rebuildHome(focus = false) {
  layout = autodesign(rooms, layoutSeed);
  nav = buildNavGrid(rooms, layout);
  engine.setHome(rooms, layout, activeId);
  if (focus) engine.focusRoom(layout.placed.get(activeId));
  $("layoutInfo").textContent =
    `${rooms.length} rooms connected · ${layout.doors.length} doorways · home ${layout.bounds.w.toFixed(1)}×${layout.bounds.d.toFixed(1)} m`;
}

/* ---------------- avatars (360sona runtime -> in-scene billboard) ---------------- */
const mounted = new Map(); // personId -> {host, rt, bubble, bubbleTimer, shotTimer}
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
async function refreshShot(person, rec) {
  if (!rec.rt) return;
  try {
    let shot = null;
    if (rec.rt.shot) shot = await rec.rt.shot("full");
    if (!shot && rec.rt.snapshot) shot = await rec.rt.snapshot();
    if (typeof shot === "string" && shot.startsWith("data:")) engine.setAvatarTexture(person.id, shot);
    else if (shot instanceof Blob) engine.setAvatarTexture(person.id, URL.createObjectURL(shot));
    else if (shot && shot.toDataURL) engine.setAvatarTexture(person.id, shot.toDataURL());
  } catch {}
}
async function mountPerson(person) {
  if (mounted.has(person.id)) return;
  const host = document.createElement("div");
  host.className = "runtime-host";
  document.body.appendChild(host);
  const rec = { host, rt: null, bubble: null, bubbleTimer: 0, shotTimer: 0 };
  mounted.set(person.id, rec);
  if (typeof SonaRuntime === "undefined") return;
  try {
    rec.rt = new SonaRuntime(host);
    await rec.rt.ready;
    const manifest = await manifestFor(person);
    if (manifest) await rec.rt.avatar(manifest);
    else await rec.rt.starter(person.gender || 1);
    await refreshShot(person, rec);
    rec.shotTimer = setInterval(() => refreshShot(person, rec), 25000);
  } catch (e) {
    console.warn("avatar load failed", person.name, e);
  }
}
function mountAll() {
  const ids = new Set();
  for (const r of rooms) for (const p of r.people) { ids.add(p.id); mountPerson(p); }
  for (const [id, rec] of mounted) if (!ids.has(id)) {
    clearInterval(rec.shotTimer);
    try { rec.rt && rec.rt.destroy && rec.rt.destroy(); } catch {}
    rec.host.remove();
    if (rec.bubble) rec.bubble.remove();
    mounted.delete(id);
  }
  renderPeople();
}
function playClip(person, clip) {
  const rec = mounted.get(person.id);
  if (rec && rec.rt && rec.rt.play)
    rec.rt.play(clip).then(() => setTimeout(() => refreshShot(person, rec), 700)).catch(() => {});
}
const greetings = ["Hi there!", "Hey! Good to see you.", "Hello hello 👋", "Nice room, right?", "Pull up a chair.", "Come see the other rooms!"];
function say(person, text, logIt = true) {
  const rec = mounted.get(person.id);
  if (rec) {
    if (!rec.bubble) {
      rec.bubble = document.createElement("div");
      rec.bubble.className = "bubble";
      $("avatars").appendChild(rec.bubble);
    }
    rec.bubble.textContent = text;
    rec.bubble.style.display = "";
    clearTimeout(rec.bubbleTimer);
    rec.bubbleTimer = setTimeout(() => { if (rec.bubble) rec.bubble.style.display = "none"; }, 4200);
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
  const navEl = $("rooms"); navEl.innerHTML = "";
  for (const r of rooms) {
    const b = document.createElement("button");
    b.textContent = r.name;
    b.className = r.id === activeId ? "active" : "";
    b.onclick = () => {
      activeId = r.id; save(); renderRooms(); syncEditor(); renderPeople();
      engine.focusRoom(layout.placed.get(r.id));
    };
    navEl.appendChild(b);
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
    const here = roomAt(p.wx, p.wz);
    row.querySelector(".grow").textContent = p.name + (here && here.id !== r.id ? ` · in ${here.name}` : "");
    row.querySelector('[data-a="wave"]').onclick = () => playClip(p, "GenericWave");
    row.querySelector('[data-a="rename"]').onclick = () => {
      const name = prompt("Name", p.name);
      if (name) { p.name = name.slice(0, 24); save(); mountAll(); }
    };
    row.querySelector('[data-a="remove"]').onclick = () => {
      r.people = r.people.filter((x) => x.id !== p.id); save(); mountAll();
    };
    list.appendChild(row);
  }
  const sel = $("chatAs"); sel.innerHTML = "";
  for (const p of r.people) {
    const o = document.createElement("option"); o.value = p.id; o.textContent = p.name; sel.appendChild(o);
  }
}
function addPerson(person) {
  const r = room();
  if (r.people.length >= MAX_PEOPLE) { alert("This room holds " + MAX_PEOPLE + " avatars (keeps memory light). Remove someone first."); return; }
  r.people.push(Object.assign(freeSpotIn(r), person));
  save(); mountAll();
}
$("addRandom").onclick = () => {
  const names = ["Alex", "Blair", "Casey", "Devon", "Emery", "Finley", "Gray", "Harper", "Indigo", "Jules", "Kai", "Logan"];
  addPerson({ id: uid(), name: names[Math.floor(Math.random() * names.length)], kind: "seed", seed: "guest-" + uid() });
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
  const r = room(), people = r.people;
  people.forEach((p, i) => {
    const a = (i / Math.max(people.length, 1)) * Math.PI * 2;
    const w = worldOf(r, Math.cos(a) * 1.7, 0.3 + Math.sin(a) * 1.25);
    p.path = findPath(nav, { x: p.wx, z: p.wz }, w) || [w];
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
  save(); renderRooms(); syncEditor(); rebuildHome(true); mountAll();
};
$("deleteRoom").onclick = () => {
  if (rooms.length === 1) { alert("Keep at least one room."); return; }
  if (!confirm("Delete " + room().name + "?")) return;
  rooms = rooms.filter((r) => r.id !== activeId);
  activeId = rooms[0].id;
  migratePeople();
  save(); renderRooms(); syncEditor(); rebuildHome(true); mountAll();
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
    const c = catalogByType[f];
    const label = document.createElement("label");
    label.title = c ? `${c.name} · ${c.w}×${c.d}×${c.h} mm · ${c.source} (${c.license})` : f;
    label.innerHTML = `<input type="checkbox"> ${c ? c.name : f} <span class="muted">${c ? Math.round(c.w / 10) / 100 + "×" + Math.round(c.d / 10) / 100 + " m" : ""}</span>`;
    const box = label.querySelector("input");
    box.checked = !!r.furniture[f];
    box.onchange = () => { r.furniture[f] = box.checked; save(); rebuildHome(); };
    furn.appendChild(label);
  }
}
let rebuildTimer = 0;
const bind = (id, fn) => $(id).addEventListener("input", (e) => {
  fn(room(), e.target); save();
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => rebuildHome(), 180);
});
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

/* home / autodesign / Floorcery interchange */
$("autodesign").onclick = () => {
  layoutSeed = Math.floor(Math.random() * 1e9);
  try { localStorage.setItem("sona-rooms-seed", JSON.stringify(layoutSeed)); } catch {}
  for (const r of rooms) for (const p of r.people) { delete p.path; Object.assign(p, freeSpotIn(r)); }
  rebuildHome();
  engine.focusHome(layout);
  save();
};
$("viewHome").onclick = () => engine.focusHome(layout);
$("exportFloorcery").onclick = () => {
  const blob = new Blob([JSON.stringify(toFloorceryProject(rooms, layout), null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "sona-home.floorcery.json";
  a.click();
  URL.revokeObjectURL(a.href);
};
$("importFloorcery").onclick = () => $("importFile").click();
$("importFile").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const imported = fromFloorceryProject(JSON.parse(await file.text()));
    if (!imported.length) throw new Error("no rooms in file");
    rooms = imported; activeId = rooms[0].id;
    migratePeople();
    save(); renderRooms(); syncEditor(); rebuildHome(true); mountAll();
  } catch (err) {
    alert("Import failed: " + err.message);
  }
  e.target.value = "";
});

/* ---------------- movement: wander the connected home ---------------- */
function separatePeople() {
  const people = rooms.flatMap((r) => r.people);
  const min = PERSON_R * 2;
  for (let i = 0; i < people.length; i++) for (let j = i + 1; j < people.length; j++) {
    const a = people[i], b = people[j];
    let dx = b.wx - a.wx, dz = b.wz - a.wz, d = Math.hypot(dx, dz);
    if (d >= min) continue;
    if (d < 1e-6) { dx = 1; dz = 0; d = 1; }
    const push = (min - d) / 2;
    a.wx -= dx / d * push; a.wz -= dz / d * push;
    b.wx += dx / d * push; b.wz += dz / d * push;
  }
}
function tickPeople(dt) {
  for (const r of rooms) for (const p of r.people) {
    if ((!p.path || !p.path.length) && Math.random() < dt * 0.045) {
      // wander: mostly this room, sometimes visit another through the doors
      const targetRoom = Math.random() < 0.45 ? rooms[Math.floor(Math.random() * rooms.length)] : r;
      const spot = freeSpotIn(targetRoom);
      p.path = findPath(nav, { x: p.wx, z: p.wz }, { x: spot.wx, z: spot.wz }) || [];
    }
    if (p.path && p.path.length) {
      const target = p.path[0];
      const dx = target.x - p.wx, dz = target.z - p.wz, dist = Math.hypot(dx, dz);
      const step = Math.min(dist, dt * 0.85);
      if (dist > 1e-6) { p.wx += dx / dist * step; p.wz += dz / dist * step; }
      if (dist < 0.07) p.path.shift();
    }
  }
  separatePeople();
}

/* ---------------- main loop ---------------- */
const stage = $("stage");
function resize() { engine.resize(stage.clientWidth, stage.clientHeight); }
window.addEventListener("resize", resize);
let lastFrame = 0, lastTick = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden || now - lastFrame < 33) return;
  const dt = Math.min((now - lastTick) / 1000, 0.1);
  lastFrame = now; lastTick = now;
  const r = room();
  if (r.cycle) {
    r.time = (r.time + dt * r.cycleSpeed * 0.05) % 24;
    if (document.activeElement !== $("rTime")) { $("rTime").value = r.time; $("timeVal").textContent = fmtTime(r.time); }
  }
  $("clock").textContent = "🕐 " + fmtTime(r.time);
  tickPeople(dt);
  engine.setPeople(rooms.flatMap((rm) => rm.people));
  engine.setTimeOfDay(r.time, rooms);
  engine.render();
  // speech bubbles follow their avatar
  for (const rm of rooms) for (const p of rm.people) {
    const rec = mounted.get(p.id);
    if (!rec || !rec.bubble || rec.bubble.style.display === "none") continue;
    const s = engine.project(p.wx, AVATAR_H + 0.55, p.wz);
    if (!s) { rec.bubble.style.visibility = "hidden"; continue; }
    rec.bubble.style.visibility = "";
    rec.bubble.style.left = s.x + "px";
    rec.bubble.style.top = s.y + "px";
  }
}

resize();
renderRooms();
syncEditor();
rebuildHome(true);
mountAll();
requestAnimationFrame(frame);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
