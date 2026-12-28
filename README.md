# Mann Ki Raat — Tamasha Mahal v2.8

## Install on GitHub Pages
Unzip and copy the contents into the root of your existing MannKiRaat repository, preserving all folders and replacing matching files. Commit and let GitHub Pages deploy. Keep any additional existing voice packs, audio or custom assets. Do not delete your repository or replace it wholesale. The two original v2.7 GLB character models and their character-lab preview files are included unchanged, so reinstalling the runtime is straightforward. No source Blender files are overwritten. The game still uses the original CDN imports and must be served through HTTP(S), not opened directly with file://.

## Changes
- Four previously awkward southern zones become Guest Lounge, Records Archive, Maintenance Workshop and Control Annex, with furniture, real entrances and exits, hiding tables, name plaques and new CCTV feeds.
- Both original safe rooms, the north exit and all four mission items retained. Camera coverage expands to 23 feeds; consoles in two rooms.
- New cinematic live-engine menu; original, newly generated horror-comedy theme, low-key ambience and four isolated footstep samples. The music-volume control is separate from global mute. Continue past the disclaimer to enable browser audio; no external audio service or API key required.
- Footfalls generate actual positional AI events. Running has greater acoustic range than walking; closed doors damp sound; room floors influence it. Mitraman investigates the last location he heard, not the player's current position without new evidence. Safe rooms and hiding suppress player footsteps.
- Local, fictional interactive chat with Editor, Mummy, News Group and Insider. Type a message or choose a quick reply; contacts respond based on mission objectives, location, stamina, threat and photo count when relevant. Simulated typing, unread badges, milestone and timed messages. The game pauses while reading the phone as before. No internet chat, personal messages or real people are connected.
- Existing stamina lockout, third-person rig, doors, hiding, live CCTV and mission loop retained.

## Included map
previews/map_2_8.png renders the actual 41x41 grid and highlights the four remodeled spaces.

## Tests performed
JavaScript module syntax and HTML DOM ID checks; map navigation and prop collision; all 26 door geometry/collision checks, 25 exit-safe hiding locations, all 4 grounded objectives, 23 CCTV camera positions, stamina release/recovery, actual Three.js r160 geometry construction and camera ray tests. New sound propagation, investigation and context-aware chat tests passed. Game audio files decoded and were checked for duration. No full browser or Android playthrough was possible in this environment; verify mobile menu, actual audio playback/mix and performance on your phone after deployment.

Optional test commands: node tests/map.cjs; node tests/doors.cjs; node tests/hiding.cjs; node tests/grounded-items.cjs; node tests/cctv-stamina.cjs; node tests/stealth-chat.mjs. Real scene tests need @napi-rs/canvas and three@0.160.0.
