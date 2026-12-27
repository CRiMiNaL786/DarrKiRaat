# Mann Ki Raat 2.7 — CCTV & Movement Update

This replacement patch is based on the existing deployed 2.6 Tamasha Mahal. It keeps the complete map, room decorations, doors, hiding places, four mission items, voice system, phone and settings.

## Install in GitHub
1. Extract this ZIP.
2. In the existing MannKiRaat repository, replace the six required runtime files **in their matching folders**:
   - index.html
   - css/game.css
   - js/game.js
   - js/characters.js
   - models/amaan.glb
   - models/mitraman.glb
3. Also upload character-lab.html and the four images in previews/ if you want the updated Character Lab.
4. Do not delete the existing audio/ folder, any custom voices, textures, other files, or repository settings. The source/ folder contains optional editable Blender files and generation scripts; tests/ contains optional development tests. They are not required for GitHub Pages gameplay.
5. Commit, allow GitHub Pages to redeploy, then reload (or open in an incognito tab). The runtime CSS, JS, and both GLB URLs have the 2.7 cache-busting version.

## CCTV — how to use
Open the map and find SECURITY ROOM in the south-center wing. Open the room door and approach any of the three monitor desks at the back. The USE / HIDE button changes to VIEW CCTV (E on PC).
- 19 fixed live 3D feeds: 7 corridors/galleries + 12 public rooms. Safe rooms intentionally have no cameras.
- Select a feed directly, or use previous/next arrows (left/right on PC). EXIT, E, or Esc returns to Amaan.
- Cameras use the same rendered scene and actual moving Mitraman, rather than static screenshots or a map tracker. There is one rendered feed at a time, not 19 concurrent renderers.
- Amaan stays at the console, movement is locked, and stamina recovers. Mission time, patrol, chase, and capture remain active. Mitraman can catch the player while monitoring. The game does not pause.
- A separate sensor exposure is applied only during the camera render; it does not increase the player's torch or alter normal room lighting.

## Movement
- Real sprint state determines speed, animation, footsteps, stamina drain, and Mitraman's hearing range.
- Zero stamina latches exhaustion: even holding RUN for a long time will not produce repeated burst-sprinting. Release RUN and recover to 35% before a new sprint. The button shows RECOVER, RELEASE, or SPRINT as appropriate.
- Amaan has distinct tired walk / recovery animations. Walking remains available when exhausted. Amaan retains 6.8 game units/sec sprint and 3.9 walk speed.
- Mitraman patrols normally at 2.75, and chases at 5.65 game units/sec with a deeper forward lean, bent swinging elbows, lifted knees and faster run cycle. He is still slower than Amaan's full sprint. Chasing and door navigation are preserved.
- Both characters are original stylized meshes with matching proportions/texture style, individually shaped hands, face bones, 20-joint skeletons, embedded textures and blended motion. Amaan has a short dark beard, white reporter shirt, dark trousers, watch, ID and compact camera. Mitraman retains his established vest, beard and spectacles.
- Amaan's 8 clips: Idle, Walk, Run, RecoverWalk, Recover, LookAround, Speak, Flash.
- Mitraman's 9 clips: Idle, Walk, Run, LookAround, Speak, PoseNamaste, PoseWave, PoseVictory, Attack.
- Eye-bone lookup handles Three.js's sanitized glTF bone names, restoring runtime blinking. Existing voice/audio and jaw motion are retained; not phoneme-level lip sync.

## Validation
Passed:
  node tests/cctv-stamina.cjs
  node tests/map.cjs
  node tests/doors.cjs
  node tests/hiding.cjs
  node tests/grounded-items.cjs
  python tests/validate_mitraman.py
  node --input-type=module --check < js/game.js
  node --input-type=module --check < js/characters.js

The real Three.js r160 scene was constructed and inspected using its actual transforms and raycaster (optional test tests/three-scene.cjs, requires Three.js and @napi-rs/canvas). 19 valid feeds have open initial sightlines, console tile centers are reachable, 862 walkable centers, 1375 unobstructed centerline edges, 18 working doors, 19 hiding spots, 4 grounded objectives. Both models were also loaded into Three.js's actual GLTFLoader/AnimationMixer and tested in their respective animation states. The standing character previews were rendered in Blender and inspected.

The browser wrapper in the test environment has no working Chromium executable, so live WebGL and Android device performance have not been verified. Please test the camera controls, exhaustion and chase on your phone after uploading. The ZIP does not modify or push to GitHub.
