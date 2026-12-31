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
