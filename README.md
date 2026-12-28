# Mann Ki Raat 3.0 — The Night Campaign
## Install over the working 2.9 game
1. Extract this ZIP. Upload its files to the same paths in the existing repository root; replace matching files and add the new ones. Do not delete any other files.
2. Replace: index.html, css/game.css, js/game.js, js/phone-dialogue.js.
3. Add: js/campaign.js, js/tracker.js, audio/mkr30_chai.mp3.
4. Commit and let GitHub Pages rebuild. Refresh the page (the updated modules and CSS carry 3.0 version keys).
5. Keep the existing models, art, other JS modules, music/footsteps and every existing voice recording, especially patrol1 and giveup1. These are not included or altered in this patch.
## Campaign
| Chapter | Objective |
|---|---|
| 1 — Chai Pe Charcha | Original four items, then brew chai at the Canteen stove for eight uninterrupted seconds. |
| 2 — Breaking News | Photograph the Archive and Private Office records, then upload at the Control Annex (15 s). |
| 3 — Andhera Mahal | Blackout with CCTV offline. Collect three fuses, repair the generator (7 s). |
| 4 — Chori Ka Chakkar | Retrieve the office key, then open the evidence case in the Guest Lounge (4 s). |
| 5 — Operation Jasoos | Observe Mitraman on an actual CCTV feed for 1.6 s, then successfully SNAP him. |
| 6 — Ek Aakhri Sawaal | Collect microphone, tripod and camera battery; set up the Press Hall recorder, then accumulate 15 s of recording while Mitraman is present in that room. You may hide or move away. |
| 7 — Network Gaya! | Phone messaging unavailable; recover cable and cell, repair the Control Annex radio (9 s). |
| 8 — Mummy Ka Phone | Find a charger, charge at Guest Lounge (8 s), open phone and tap CALL MUMMY. This is a fictional text-based in-game call sequence. |
| 9 — Saboot Mitao | Recover both evidence copies and transmit them (8 s) within 150 seconds of active gameplay. |
| 10 — Bhaag Amaan Bhaag | Obtain gate key from Generator Room, then escape via North Gate while Mitraman is on high alert. |
## Gameplay
Every chapter unlocks the next; continue immediately in the same mansion. Progress saves in localStorage on that browser/device (with a session-only fallback when storage is unavailable). A capture or time-out restarts the active chapter from its entry spawn. Previously unlocked missions can be replayed from Chapters. Time and photos at victory are for the current session since the last retry/start, not a persistent all-time total.
The compass, HUD, pause map and phone task advice track the current objectives. Timed interactions start with USE (E), require staying nearby, and cancel when you walk away, use CANCEL, hide, open a menu or use CCTV. Mission 5 photos use the existing SNAP button; chapter 2 document photos can be taken with USE or SNAP without spending stun charges.
Mitraman records only valid sightings and audible events; successive observations estimate movement direction. He investigates the projected path, last known position and nearby reachable cells. Sprinting and noisy work travel around corners through the acoustic route, ordinary closed doors attenuate sound, and safe rooms keep him out. The last mission raises detection and running speed. The canteen bell and lounge radio are optional noise distractions with a cooldown. They do not reveal Amaan's exact hidden location.
## Verification
All modules parse. All 10 chapters and 22 gated stages passed campaign tests. Full source runtime exercised with real Three.js r160 geometry, mock DOM/audio/renderer, scripted objective interactions including original items, timed cancellation, CCTV sighting projection, SNAP, Press Hall recording, blackout, network/battery gates, checkpoint and escape. All 24 stations were grounded and accessible; all 1,601 map centerline edges, 26 doors, 25 hiding spots, 23 camera feeds and original four items passed geometry/logic tests. Stamina, audio state, phone and acoustic tests passed. The new original 8-second chai sound decodes; it has a quiet tail. Live Android play, actual rendered WebGL visual quality and audible review were not available in this environment. Please test on your device after upload.
