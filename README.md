# Sona Rooms

## Engine v2 (three.js + Floorcery design language)
The renderer is now three.js (vendored, MIT, `public/vendor/three/`) and the
project model speaks [Floorcery](https://github.com/kafk3d/floorcery)'s
design language: millimetre units, `Wall {id,start,end,thickness,height,type}`,
`Room {id,name,poly,mat,use}`, `Furniture {id,type,cx,cy,w,d,h,rot,elev,color,
catalogItemId,modelAssetId}`, readable ids (`sofa-otter`), and a furniture
catalog repository with real dimensions (`CATALOG` in `public/engine.js`).
Export/import Floorcery-shaped JSON from Edit room → Connected home.

Rooms connect into one home via an **autodesign algorithm**: shelf packing by
area (seeded), then doorways chosen as a maximum-overlap spanning tree over
room adjacencies, cut into shared walls. Avatars live in the three.js scene
as billboards (360sona `shot("full")` textures, refreshed periodically, true
depth/occlusion) and wander between rooms through doorways using grid A*
pathfinding around furniture. "✨ Autodesign layout" reshuffles the home;
"⌂ View whole home" frames it.

A low-memory / light-resource 3D room editor PWA where
[360sona](https://360sona.com/devs) avatars meet each other in different rooms.

## Run

```bash
bun server.ts        # http://localhost:3061 (PORT env to change)
```

Any static host works too — serve `public/` over HTTPS (or localhost) and
install it as a PWA. Avatars need network access to 360sona.com.

## What's in it

- **Rooms** — multiple named rooms (Living Room / Studio / Cabin presets),
  create/delete, everything saved in `localStorage`.
- **Meeting** — up to 8 live 360sona avatars per room: random guests
  (`/sona/v1/avatar/random`, plain style), starter avatars, or bring your own
  by pasting a manifest. Avatars wander, gather in a circle, wave/clap, and
  speak with chat bubbles + a room chat log. Tap an avatar to greet it.
- **Editor** — flooring (oak/walnut wood planks, ceramic tile, carpet,
  polished concrete), wall paint + accent wall + finish (flat/stripes/dots),
  window count and size, room width/depth, furniture toggles
  (sofa, table, rug, lamp, plant, shelf with books, TV, art).
- **Day/night cycle** — time slider, auto cycle with speed, sun position and
  sky colours through the windows (dawn/dusk tint, stars at night), lamps
  that take over after dark. Morning/Dusk/Night presets.
- **Camera** — drag to orbit, scroll/pinch to zoom.
- **Realistic furniture models** — editor "Model style" switch: Kenney
  Furniture Kit GLBs (CC0, 3–25 KB each, vendored in `public/models/` with
  licence) for sofa, armchair, chair, round table, bookcase, side table,
  floor lamp, rug, potted plant, and radio, scaled ×2 to avatar-proportional
  metres; or the original zero-download blocks. Extra pieces (armchair,
  chair, side table, radio) are new editor toggles with collision +
  occlusion. Sources surveyed: Kenney (CC0, chosen — tiny, consistent),
  Quaternius (CC0), KayKit (CC0), Poly Pizza (mixed CC0/CC-BY per model),
  Poly Haven (CC0 photoreal but texture-heavy, against the low-memory goal).
- **Collision + proportions** — everything is in metres scaled to the
  ~1.72 m avatar: 2.7 m ceiling, 0.85 m windowsill, 0.74 m tabletop,
  0.45 m sofa seat. Avatars are floor-plane circles that slide around
  furniture AABBs (sofa/table/lamp/plant/shelf), stop at walls, keep
  personal space from each other, and only wander to reachable spots.

## Why it's light

- The room is one hand-rolled WebGL canvas: flat-shaded boxes and procedural
  canvas textures (wood grain, tile, carpet noise). No three.js, no model or
  texture downloads for the room; total app shell ≈ 45 KB.
- Avatars use the official no-key live runtime
  (`https://360sona.com/sona-runtime.js`, transparent figure per guest),
  capped at 8 per room and destroyed on room switch.
- Rendering caps at 30 fps and 1.75× device pixel ratio, pauses when the
  tab is hidden, and the service worker caches only the app shell.

## Notes / limits

- The multi-avatar Renderer SDK (`SonaRenderer`, one canvas, your camera)
  needs a 360sona app id + licence acceptance + registered origins, so this
  uses the no-key live-avatar runtime as projected billboards instead. With
  an app id, swapping the avatar layer to true in-scene 3D is the upgrade path.
- Gamertag lookup and sign-in also need an app id; pasting a manifest works
  today with no key.
- Chat is local to the room/browser (no server, no multiplayer sync yet).
- "Powered by 360sona" badge is shown, per the SDK's free-use condition.
  Fan-made; not affiliated with Microsoft or 360sona.
