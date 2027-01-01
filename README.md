# Darr Ki Raat — Raaz Mahal | V0.1
Independent horror-comedy stealth game by CRiMiNaL786. Original character performances recorded by Amaan and processed for this version. No affiliation with any person, party, government body or other game.
## GitHub update
1. Back up the current repository. Extract the contents of this ZIP and upload them into the existing repository root, replacing matching files. Keep all other existing files, including models, original music, ambience, art, CSS, and other JS.
2. Replace all five existing voice files: patrol1.mp3, giveup1.mp3, chase1.mp3, pose1.mp3, caught1.mp3. Add the seven additional MP3s. The new voice loader has explicit versioned URLs and no fallbacks to older clips.
3. Remove any separately uploaded older copies of those five recordings from the repository root or audio/ (e.g. .m4a alternates), if present. The pre-update APK and release contain older clips; update/withdraw those separately once this web build is verified.
4. Reload the Pages site after publication. Test entry, intro door line, patrol, chase, investigate, safe room, snap, capture and ending. Skip/mute should stop speech. Do not publish a replacement APK until the web game is approved.
5. Repository name/URL and saved-game keys retained for compatibility. A later explicit repo rename can be done after testing. Internal model paths intentionally unchanged.
## Voice assignments
- audio/patrol1.mp3 — Dostman, patrol, Angena gatram… nyayena rajyam…
- audio/patrol2.mp3 — Dostman, patrol2, Dost kahan ho?
- audio/patrol3.mp3 — Dostman, patrol3, Itni raat ko…
- audio/chase1.mp3 — Dostman, chase, Amaan, ruko!
- audio/extra_white.mp3 — Dostman, chase2, Abe o safed kapde…
- audio/giveup1.mp3 — Dostman, giveup, Zyada se zyada…
- audio/safe1.mp3 — Dostman, safe, Safe room se bahar aao!
- audio/search1.mp3 — Dostman, search, Kahan chupe ho?
- audio/extra_sajjan.mp3 — Dostman, search2, Iss sajjan ko…
- audio/pose1.mp3 — Dostman, pose, Ek minute, pose karne de!
- audio/caught1.mp3 — Dostman, caught, Amaan pakda gaya!
- audio/amaan_gate.mp3 — Amaan, amaan_gate, Darwaza band kar diya…

The new MP3s are derived entirely from the 12 user-supplied recordings (not the older third-party speech recordings), with pitch, light EQ, noise reduction, and volume normalization. Dostman has a deeper voice with a subtle room echo; Amaan has a brighter voice. Subtitle snippets are based on recording filenames, not a verified full transcript. Original music and character meshes are preserved; this is a voice and rebranding update, not a redesigned model or legal clearance.

## V0.1.5 — secondary garment rig
The original shipped GLBs retain their 20-joint body/face rigs and animation clips. `js/cloth-rig.js` adds six runtime garment joints to Amaan and eight to Dostman, with tapered skin weights, damped spring motion, acceleration/turn response, and bounded offsets. It animates loose kurta fabric, shirt/waistcoat sides, sleeves and trousers without replacing the characters, materials, voice assets or motion clips. The same rig runs in gameplay, the character lab, and cinematics. This is mobile-oriented secondary motion, not a full collision-based textile solver.

Verification: with Three.js r160 installed, run `node tests/cloth-rig.mjs` to load both real GLBs, check bind-pose preservation and normalized skin weights, exercise all existing clips, verify garment-only motion and clone isolation, and test settling and low-frame-rate/teleport handling.

## V0.1.6 — motion & expression rig
Added model-specific real-time analytic two-bone leg IK, world-space foot contact locking on the flat palace floor, adapted stride and cadence, synchronized walk/run phase transitions, pelvis/shoulder counter-rotation, head tracking, and two eyebrow joints per character. The facial layer derives animated eyebrow, jaw, eye gaze, squint/blink and speaking motion from gameplay context; the character lab provides manual expression previews. This is procedural, mocap-style movement from the existing clips, not newly recorded optical motion capture. Original GLBs, gameplay speed, navigation, collision, voice/music, materials and cloth physics are retained.

Motion validation with Three.js r160: `node tests/motion-rig.mjs` exercises both shipped rigs at slow walking, full-speed walking and sprint, tests foot contact drift, ground penetration, exact limb lengths, sharp turns, 15–60 fps, teleport recovery, phase transitions, speech and cinematic clone isolation. `node tests/cloth-rig.mjs` verifies the previous cloth rig still works with the new animation stack.

## V0.1.7 — adaptive rendering, HD characters & palace staff
Graphics defaults to Auto (mobile Low, desktop Medium). Auto adjusts resolution downward during sustained slow frames and restores gradually; the previous default Medium migrates once to Auto. Low keeps depth fog and the original models; Medium adds a three-sample height-fog approximation, while High uses six samples and adds genuine subdivided, skin-weighted geometry to nearby Amaan and Dostman (roughly 4x original triangle counts). HD is generated lazily and reverts to the original meshes outside the near range or at lower quality. The GLBs, face designs, clothing, cloth joints, gameplay, original music and recordings remain unchanged. The haze integrates a simple height-density field and approximates torch scattering; it is not a shadowed ray-marched volume.

Static mansion geometry now uses spatial instancing and shared furnishing batches; fogged Low view distance is limited while CCTV retains its previous view range. Minimap base is cached, HUD updates are throttled, repeat enemy paths are cached, and paused/phone/menu rendering is reduced. Chai attendant (Canteen), Archivist (Records Archive) and Caretaker (Maintenance Workshop) roam on checked local paths, stop when Dostman is nearby, and offer optional text hints via USE/TALK. They are neutral, non-blocking and do not change the campaign or enemy detection.

Tests: `node tests/graphics-detail.mjs` verifies adaptive settings, shader variants, topology, original vertex preservation and interpolated rig weights on both real GLBs; `node tests/performance-scene.cjs` verifies culling workload, static/dynamic geometry, NPC routes, existing doors, hiding and CCTV. Three.js r160 is required. Android FPS varies by device; High is intentionally optional.

## V0.1.8 — Night lighting and staff
Mobile High retains PBR materials and uses two fog samples, the shipped rigged hero meshes and adaptive resolution (0.70–1.25 pixel ratio on high-DPI touch devices). Desktop High retains subdivision. Mobile Medium and Low also adapt. The game now culls off-camera Dostman rendering and removes the camera dust. Medium and High use cool shadows and warm highlights, with haze fading into the scene background. The torch has a narrower cone and less close-range fill. Both settings views use one vertical scroll area each.

Noor (Canteen), Iqbal (Archive) and Bheema (Workshop) are costumed palace staff. They walk, face Amaan when speaking, react defensively to danger and have rotating Hinglish hints. Dialogue is text only. Staff assets load in the background. Missing models disable their own conversation prompt.

Staff model credits: Kay Lousberg, KayKit Adventurers, CC0 1.0. [Original pack](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0/tree/672074b73ba276876a19e8816ecdc5241817ab47). Rogue, Mage and Barbarian have been repacked with embedded textures and only Idle, Walking_A, Interact and Block retained.

## V0.1.9 — Solid furniture and mission access
The 15 original detailed props (canteen counters, printing press and paper stacks, library bookshelves/clock/desk, press hall podium and tripod) now register their rendered world-space footprints in the existing collision spatial hash. Amaan, Dostman and the palace staff cannot walk through them; the third-person camera retracts along a checked segment. The existing hide actions still allow deliberate entry under eligible tables or into cupboards.

Dostman's route planner now uses a static 1 m navigation lattice including furniture and open-door clearances, with short cached waypoints; live doors still require opening and safe rooms stay excluded. NPC body clearance increased. No mission objectives, durations, character models, graphics profiles, or saved-game keys changed. Mission 1's four pickups and 8-second chai task, mission 9's copies and upload, all 24 station approaches and the mission 6 recorder approach are tested in the actual Three.js scene. See `node tests/performance-scene.cjs` (Three.js r160).

## V0.2 — Horror & Immersion
The mission HUD defaults to a single concise objective line after 4.2 seconds. Tap it to restore the full objective, room and direction, or enter another room to reveal them again. Danger indicators remain visible during pursuit or suspicion, and timed mission progress is never hidden. The minimap is smaller and remains independently toggleable. A full stamina meter fades away; warnings and partial stamina remain visible. Phone notices now appear below the upper-right utility buttons for 2.8 seconds; complete messages remain in the phone.

Central corridors use textured timber ceiling panels, shallow instanced joists and antique lantern cages. A 256×256 shared diffuse illumination atlas, generated once from the palace lamp positions and wall visibility, gives visible warm pools even beyond the two recycled real-time lights. It is an approximate static light field, not ray-traced shadows, and stays disabled during the blackout chapter. Ambient fill is reduced, the torch is narrower, and occasional creaks reuse the original sound engine. The layout, campaign, save keys, original characters, music, staff and collision boundaries remain unchanged. Existing adaptive resolution, quality tiers and two-light budget are preserved; the new shader adds a texture sample and the wooden details add a small number of instanced parts.

Rollback reference: V0.1.9 commit `c5575b4a466c4bb642407362490416bfdecce197`. Revert V0.2 rather than rewriting branch history if the previous presentation is preferred.
Verification: `node tests/immersion-hud.cjs`, `node tests/performance-scene.cjs` and the existing test suite. Mobile-size WebGL browser QA checks the collapsed/reopened HUD, minimap toggle, message timeout and blackout. Actual Android performance remains device-dependent.

## V0.2.1 — Sharp High graphics
High previously adapted down to just 0.70 drawing-buffer pixels per CSS pixel on touch devices, causing pronounced upscaling and staircase edges on high-density Android screens. Mobile High now ranges from 1.40–1.85× (clamped to native DPR), Medium from 0.85–1.25×, and Auto/Low keep their previous performance-first range. The renderer requests MSAA edge smoothing, and High uses up to 4× anisotropic color-texture filtering where supported. Medium uses up to 2×. Camcorder scanlines are much fainter on High. The actual 3D drawing-buffer resolution and scale are visible in settings. No map, lighting, HUD behavior or mission logic changes. Sharper High costs additional GPU work; Auto remains the recommended choice if frame rate is more important.


## V0.2.2 — Cinematic color grading
The existing material/fog shader now applies a luminance-dependent display-space grade on every graphics tier: cooler shadow tones, amber highlights, restrained burgundy and a skin-tone protection weight. The grade blends in a crimson cast during pursuit and eases out without flashes. No fullscreen post-process, additional render targets, changes to resolution limits or extra lights. The existing fog/background match, torch contrast and CCTV readability remain intact. The synchronized **Color Grade: Cinematic / Classic** setting is saved with other preferences; Classic retains V0.2.1 shading. Rollback reference: `e68b0e85804796b87f45463dff663fcbb80bd6a4`.

## V0.2.3 — Voice tone update
Eleven Dostman recordings now have a deeper pitch and formants, and Amaan’s gate dialogue has a separately adjusted voice. Playback durations and triggers are preserved. Existing music, missions, graphics, maps and characters remain unchanged. The interview reply remains a cinematic caption pending voice recording.

## V0.2.4 — Intro voice correction
Amaan's interview and gate lines are newly voiced with the same original fictional Hindi voice. His gate line is now “Ye darwaza kisne band kiya?” in both the cinematic and locked-gate interaction. The corridor shot plays a shortened excerpt of the existing Dostman shlok, timed to “The palace is listening.” The intro is 26.6 seconds (1.6 seconds longer to finish the audio), and the outro, missions, character models, other voice clips and music are unchanged. Skipping the intro stops the cue.
