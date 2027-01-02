import * as THREE from 'three';
import {CinematicDirector} from './cinematics.js?v=0.2.4-v5';
import {AmaanReporter,supportsReporter,SNAP_LIFT} from './amaan-reporter.js?v=5';
import {replaceBakedCameraAndCurlHands} from './amaan-props.js?v=5';
import {CHAPTERS,STATIONS,Campaign,loadCheckpoint,saveCheckpoint,MODES,normalizeMode} from './campaign.js?v=0.1.1';
import {loadPreferences,savePreferences,CONTROL_IDS,orientation,controlDimensions,effectiveLayout,defaultLayout,clampControl,intersects} from './settings.js?v=0.2.2';
import {EnemyTracker} from './tracker.js?v=3.0';
import {acousticDistance,stepRadius} from './stealth.js?v=2.9';
import {contactReply} from './phone-dialogue.js?v=0.1.1';
import { CharacterAnimator, fitModel, ScareView } from './characters.js?v=0.1.6';
import {AdaptiveResolution,partitionStaticScene,applyTextureClarity} from './render-performance.js?v=0.2.1';
import {CharacterDetail} from './character-detail.js?v=0.1.8-v5';
import {PalaceFog} from './palace-fog.js?v=0.2.2';
import {PalaceNPCs} from './palace-npcs.js?v=0.1.9';
let scareView = null;

    // =========================================================================
    // 0. RUNTIME ERROR BANNER
    // =========================================================================
    const errBanner = document.getElementById('runtime-error-banner');
    const errText = document.getElementById('runtime-error-text');
    function showRuntimeError(msg) {
      errText.textContent = String(msg || 'Unknown error');
      errBanner.classList.remove('hidden');
    }
    window.addEventListener('error', (e) => showRuntimeError(e.message || 'Script error'));
    window.addEventListener('unhandledrejection', (e) => showRuntimeError(e.reason?.message || e.reason || 'Promise rejected'));
    document.getElementById('btn-dismiss-error').addEventListener('click', () => errBanner.classList.add('hidden'));

    // =========================================================================
    // 1. GLOBAL STATE & WEB AUDIO SYNTH SFX ENGINE
    // =========================================================================
    const isTouchCapable = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
    let touchUIEnabled = true;
    let gameState = 'loading';
    let cinematic=null,bootReady=false;
    const campaign=new Campaign(0),campaignStations=new Map();
    let checkpointStorage;try{checkpointStorage=window.localStorage;}catch{}
    const prefs=loadPreferences(checkpointStorage);
    const adaptive=new AdaptiveResolution(prefs.graphics,isTouchCapable,window.devicePixelRatio||1);
    let graphicsTier=adaptive.tier;
    const palaceFog=new PalaceFog(isTouchCapable);
    let palaceNPCs=null;
    function resizeRenderBuffer(){
      if(!renderer)return;
      const w=window.innerWidth,h=window.innerHeight;
      if(!w||!h)return;
      // setPixelRatio already resizes to the last logical dimensions. Avoid
      // reallocating the drawing buffer again when only the render scale changes.
      if(renderer.getPixelRatio()!==adaptive.ratio)renderer.setPixelRatio(adaptive.ratio);
      const logical=renderer.getSize(new THREE.Vector2());
      if(logical.x!==w||logical.y!==h)renderer.setSize(w,h,false);
      const label=renderer.domElement.width+' × '+renderer.domElement.height+' · '+adaptive.ratio.toFixed(2)+'×';
      for(const id of ['menu-render-resolution','pause-render-resolution']){
        const el=document.getElementById(id);if(el)el.textContent=label;
      }
    }
    function filterGameTextures(root=scene){
      if(renderer&&root)applyTextureClarity(root,graphicsTier,renderer.capabilities.getMaxAnisotropy());
    }
    function applyRenderQuality(){
      graphicsTier=adaptive.tier;
      document.body.dataset.graphicsTier=graphicsTier;resizeRenderBuffer();
      applyPalacePBRQuality(graphicsTier);palaceFog.setTier(graphicsTier);filterGameTextures();
      if(camera){camera.far=graphicsTier==='low'?44:isTouchCapable?46:56;camera.updateProjectionMatrix();}
      if(scene?.fog)scene.fog.density=graphicsTier==='low'?.055:.048;
    }
    let mode=prefs.mode,profile=MODES[mode];
    campaign.setMode(mode);touchUIEnabled=prefs.touch;
    let checkpoint=loadCheckpoint(checkpointStorage,mode),checkpointSaved=true;
    const modeSaves=new Map([[mode,checkpoint]]);
    let deaths=0,sessionTime=0,sessionPhotos=0,sessionRun=false;
    let nextAmbientEvent=25,ambientDimUntil=0;
    function savePrefs(){return savePreferences(checkpointStorage,prefs);}
    function selectMode(next){
      if(gameState!=='menu')return;
      next=normalizeMode(next);if(next===mode)return;
      modeSaves.set(mode,checkpoint);mode=next;prefs.mode=next;profile=MODES[mode];campaign.setMode(mode);
      checkpoint=modeSaves.get(mode)||loadCheckpoint(checkpointStorage,mode);modeSaves.set(mode,checkpoint);
      sessionRun=false;savePrefs();syncPreferencesUI();refreshCampaignMenu();
    }
    let campaignSighting=null,recordSignal=false,noiseClock=0,brewAudio=null,callTimer=null;

    class SoundEngine {
      constructor() {
        this.ctx=null;this.muted=prefs.muted;this.mode='disclaimer';this.threat='patrol';this.musicVolume=prefs.music/100;this.effectsVolume=prefs.effects/100;this.gateAudio=null;this.gateBuffers={};this.gateLoading=false;this.gateSource=null;
        this.voiceActive=false;this.musicKind=null;this.musicSource=null;this.musicGain=null;this.musicBuffers={};this.musicRequests={};
        this.musicFallback=null;this.fallbackKind=null;this.stepBuffers=[];this.loadingSteps=false;this.stepIndex=0;
      }
      musicPath(kind){return kind==='chase'?'./audio/mkr29_chase.mp3?v=2.9':'./audio/mkr28_'+kind+'.mp3?v=2.9';}
      initAssets(){
        if(this.ctx&&!this.gateLoading){this.gateLoading=true;
          for(const kind of ['open','close'])fetch('./audio/mkr32_gate_'+kind+'.mp3?v=3.2').then(r=>{if(!r.ok)throw Error('Gate clip missing');return r.arrayBuffer();}).then(b=>this.ctx.decodeAudioData(b)).then(b=>this.gateBuffers[kind]=b).catch(()=>{});
        }
        if(this.ctx){
          for(const kind of ['menu','ambience','chase']){
            if(this.musicRequests[kind])continue;
            this.musicRequests[kind]=fetch(this.musicPath(kind)).then(r=>{
              if(!r.ok)throw Error('Missing music: '+kind);
              return r.arrayBuffer();
            }).then(b=>this.ctx.decodeAudioData(b)).then(b=>{this.musicBuffers[kind]=b;this.syncMusic();}).catch(()=>{this.musicBuffers[kind]=false;this.syncMusic();});
          }
        }
        if(this.ctx&&!this.loadingSteps&&!this.stepBuffers.length){
          this.loadingSteps=true;
          Promise.allSettled([1,2,3,4].map(async i=>{
            const r=await fetch('./audio/mkr28_step'+i+'.wav?v=2.9');if(!r.ok)throw Error('step audio unavailable');
            return this.ctx.decodeAudioData(await r.arrayBuffer());
          })).then(results=>{this.stepBuffers=results.filter(x=>x.status==='fulfilled').map(x=>x.value);});
        }
      }
      setMode(mode){this.mode=mode;if(mode==='menu'||mode==='disclaimer'||mode==='gameover'||mode==='victory')this.threat='patrol';this.syncMusic();}
      setThreat(state){if(state===this.threat)return;this.threat=state;this.syncMusic();}
      setVoiceActive(active){if(this.voiceActive===active)return;this.voiceActive=active;this.syncMusic();}
      setMusicVolume(value){this.musicVolume=Math.max(0,Math.min(1,value));this.syncMusic();}
      stopMusic(){
        if(this.musicSource){
          const src=this.musicSource,gain=this.musicGain,t=this.ctx.currentTime;
          try{gain.gain.cancelScheduledValues(t);gain.gain.setTargetAtTime(0,t,.055);src.stop(t+.26);}catch(e){}
          this.musicSource=null;this.musicGain=null;
        }
        if(this.musicFallback){this.musicFallback.pause();this.fallbackKind=null;}
        this.musicKind=null;
      }
      syncMusic(){
        let kind=['menu','gameover','victory'].includes(this.mode)?'menu':
          this.mode==='playing'&&this.threat==='chase'?'chase':
          ['playing','paused','phone'].includes(this.mode)?'ambience':null;
        if(this.muted||this.musicVolume===0||!kind){this.stopMusic();return;}
        // Keep the quiet bed if the new chase track cannot be downloaded.
        if(kind==='chase'&&this.musicBuffers.chase===false)kind='ambience';
        const volume=(kind==='menu'?.60:kind==='chase'?.46:this.mode==='playing'?.36:.14)*this.musicVolume*(this.voiceActive?.43:1);
        if(this.ctx&&this.musicBuffers[kind]){
          const t=this.ctx.currentTime;
          if(this.musicKind!==kind||!this.musicSource){
            this.stopMusic();
            const src=this.ctx.createBufferSource(),g=this.ctx.createGain();
            src.buffer=this.musicBuffers[kind];src.loop=true;g.gain.value=0;
            src.connect(g);g.connect(this.ctx.destination);src.onended=()=>{try{src.disconnect();g.disconnect();}catch(e){}};src.start();
            this.musicSource=src;this.musicGain=g;this.musicKind=kind;
          }
          this.musicGain.gain.setTargetAtTime(volume,t,.12);
          return;
        }
        if(this.ctx&&this.musicBuffers[kind]!==false){
          // Keep the current track while the desired WebAudio buffer loads.
          return;
        }
        // A single HTMLAudio element is retained for browsers without WebAudio.
        if(!this.musicFallback){this.musicFallback=new Audio();this.musicFallback.loop=true;this.musicFallback.preload='auto';}
        if(this.fallbackKind!==kind){this.stopMusic();this.musicFallback.src=this.musicPath(kind);this.fallbackKind=kind;this.musicKind=kind;}
        this.musicFallback.volume=volume;
        if(this.musicFallback.paused)this.musicFallback.play().catch(()=>{});
      }
      unlock() {
        try {
          if(!this.ctx){
            const AC=window.AudioContext||window.webkitAudioContext;
            if(AC)this.ctx=new AC();
          }
          if(this.ctx&&this.ctx.state==='suspended')this.ctx.resume().then(()=>this.syncMusic()).catch(()=>{});
          this.initAssets();this.syncMusic();
        }catch(e){this.syncMusic();}
      }
      setMuted(m){this.muted=m;if(m)this.stopGate();this.syncMusic();}
      stopGate(){if(this.gateSource){try{this.gateSource.stop();}catch{}this.gateSource=null;}if(this.gateAudio){try{this.gateAudio.pause();this.gateAudio.currentTime=0;}catch{}this.gateAudio=null;}}
      playGate(kind){
        this.stopGate();if(this.muted||!this.effectsVolume)return;
        if(this.ctx&&this.gateBuffers[kind]){try{const n=this.ctx.createBufferSource(),g=this.ctx.createGain();n.buffer=this.gateBuffers[kind];g.gain.value=.85*this.effectsVolume;n.connect(g);g.connect(this.ctx.destination);this.gateSource=n;n.start();return;}catch{}}
        try{const a=new Audio('./audio/mkr32_gate_'+kind+'.mp3?v=3.2');this.gateAudio=a;a.volume=.85*this.effectsVolume;a.play().catch(()=>{if(this.gateAudio===a&&!this.muted)this.playCreak();});}catch{this.playCreak();}
      }
      tone(freq, type, dur, vol = 0.12, endFreq = null) {
        if (this.muted || !this.ctx || this.effectsVolume<=0) return;
        try {
          const t = this.ctx.currentTime;
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = type;
          osc.frequency.setValueAtTime(freq, t);
          if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
          g.gain.setValueAtTime(Math.max(.0001,vol*this.effectsVolume), t);
          g.gain.exponentialRampToValueAtTime(0.001, t + dur);
          osc.connect(g); g.connect(this.ctx.destination);
          osc.start(t); osc.stop(t + dur);
        } catch (e) {}
      }
      playClick() { this.tone(680, 'triangle', 0.05, 0.08, 420); }
      playCreak() { this.tone(175, 'sawtooth', 0.24, 0.06, 90); }
      playFootstep(sprint,vol=.22,source='player',room='central',pan=0){
        if(this.muted||!this.ctx||this.effectsVolume<=0)return;
        if(!this.stepBuffers.length){this.tone(sprint?115:82,'sine',.075,vol*.35,38);return;}
        try{
          const n=this.ctx.createBufferSource(),g=this.ctx.createGain(),filter=this.ctx.createBiquadFilter();
          n.buffer=this.stepBuffers[this.stepIndex++%this.stepBuffers.length];
          n.playbackRate.value=(sprint?1.13:.96)*(.94+Math.random()*.12);
          filter.type='lowpass';filter.frequency.value=source==='enemy'?2500:['lounge','bedroom','theater'].includes(room)?1650:6500;
          g.gain.value=vol*this.effectsVolume;n.connect(filter);filter.connect(g);
          if(this.ctx.createStereoPanner){const stereo=this.ctx.createStereoPanner();stereo.pan.value=Math.max(-1,Math.min(1,pan));g.connect(stereo);stereo.connect(this.ctx.destination);}
          else g.connect(this.ctx.destination);
          n.start();
        }catch(e){}
      }
      playHeartbeat(intensity) { this.tone(58, 'sine', 0.15, 0.06 + intensity * 0.2, 32); }
      playPickupChime() {
        this.tone(523, 'triangle', 0.11, 0.12);
        setTimeout(() => this.tone(659, 'triangle', 0.13, 0.12), 85);
        setTimeout(() => this.tone(784, 'triangle', 0.2, 0.14), 170);
      }
      playSafeChime() {
        this.tone(440, 'sine', 0.14, 0.1);
        setTimeout(() => this.tone(660, 'sine', 0.2, 0.1), 100);
      }
      playChaseSting() { this.tone(185, 'sawtooth', 0.38, 0.16, 72); }
      playCameraShutter(hit) {
        this.tone(1450, 'square', 0.04, 0.11, 280);
        if (hit) setTimeout(() => this.tone(880, 'triangle', 0.22, 0.14, 1320), 60);
      }
      playJumpscare() {
        this.tone(110, 'sawtooth', 0.8, 0.28, 42);
        this.tone(520, 'square', 0.65, 0.22, 130);
        setTimeout(() => this.tone(860, 'sawtooth', 0.4, 0.18, 220), 90);
      }
      playWhatsAppPing() {
        this.tone(920, 'sine', 0.08, 0.09);
        setTimeout(() => this.tone(1240, 'sine', 0.12, 0.09), 75);
      }
    }
    const sound = new SoundEngine();

    // =========================================================================
    // 2. DOSTMAN VOICE ENGINE (Web Audio + HTMLAudio Fallback)
    // =========================================================================
    const VOICE_CONFIG = {
  "patrol": {
    "label": "patrol",
    "speaker": "Dostman",
    "priority": 1,
    "cooldown": 8,
    "spatial": true,
    "expectedPath": "audio/patrol1.mp3",
    "files": [
      "./audio/patrol1.mp3?v=0.2.3"
    ],
    "subtitle": "Angena gatram… nyayena rajyam…",
    "duration": 9.53
  },
  "patrol2": {
    "label": "patrol2",
    "speaker": "Dostman",
    "priority": 1,
    "cooldown": 8,
    "spatial": true,
    "expectedPath": "audio/patrol2.mp3",
    "files": [
      "./audio/patrol2.mp3?v=0.2.3"
    ],
    "subtitle": "Dost kahan ho?",
    "duration": 4.41
  },
  "patrol3": {
    "label": "patrol3",
    "speaker": "Dostman",
    "priority": 1,
    "cooldown": 8,
    "spatial": true,
    "expectedPath": "audio/patrol3.mp3",
    "files": [
      "./audio/patrol3.mp3?v=0.2.3"
    ],
    "subtitle": "Itni raat ko…",
    "duration": 3.5
  },
  "chase": {
    "label": "chase",
    "speaker": "Dostman",
    "priority": 2,
    "cooldown": 6,
    "spatial": true,
    "expectedPath": "audio/chase1.mp3",
    "files": [
      "./audio/chase1.mp3?v=0.2.3"
    ],
    "subtitle": "Amaan, ruko!",
    "duration": 3.53
  },
  "chase2": {
    "label": "chase2",
    "speaker": "Dostman",
    "priority": 2,
    "cooldown": 6,
    "spatial": true,
    "expectedPath": "audio/extra_white.mp3",
    "files": [
      "./audio/extra_white.mp3?v=0.2.3"
    ],
    "subtitle": "Abe o safed kapde…",
    "duration": 3.81
  },
  "giveup": {
    "label": "giveup",
    "speaker": "Dostman",
    "priority": 3,
    "cooldown": 6,
    "spatial": true,
    "expectedPath": "audio/giveup1.mp3",
    "files": [
      "./audio/giveup1.mp3?v=0.2.3"
    ],
    "subtitle": "Zyada se zyada…",
    "duration": 3.5
  },
  "safe": {
    "label": "safe",
    "speaker": "Dostman",
    "priority": 3,
    "cooldown": 6,
    "spatial": true,
    "expectedPath": "audio/safe1.mp3",
    "files": [
      "./audio/safe1.mp3?v=0.2.3"
    ],
    "subtitle": "Safe room se bahar aao!",
    "duration": 4.0
  },
  "search": {
    "label": "search",
    "speaker": "Dostman",
    "priority": 2,
    "cooldown": 8,
    "spatial": true,
    "expectedPath": "audio/search1.mp3",
    "files": [
      "./audio/search1.mp3?v=0.2.3"
    ],
    "subtitle": "Kahan chupe ho?",
    "duration": 4.47
  },
  "search2": {
    "label": "search2",
    "speaker": "Dostman",
    "priority": 2,
    "cooldown": 8,
    "spatial": true,
    "expectedPath": "audio/extra_sajjan.mp3",
    "files": [
      "./audio/extra_sajjan.mp3?v=0.2.3"
    ],
    "subtitle": "Iss sajjan ko…",
    "duration": 3.11
  },
  "pose": {
    "label": "pose",
    "speaker": "Dostman",
    "priority": 4,
    "cooldown": 1.5,
    "spatial": false,
    "expectedPath": "audio/pose1.mp3",
    "files": [
      "./audio/pose1.mp3?v=0.2.3"
    ],
    "subtitle": "Ek minute, pose karne de!",
    "duration": 3.29
  },
  "caught": {
    "label": "caught",
    "speaker": "Dostman",
    "priority": 5,
    "cooldown": 1,
    "spatial": false,
    "expectedPath": "audio/caught1.mp3",
    "files": [
      "./audio/caught1.mp3?v=0.2.3"
    ],
    "subtitle": "Amaan pakda gaya!",
    "duration": 5.88
  },
  "amaan_gate": {
    "label": "amaan_gate",
    "speaker": "Amaan",
    "priority": 1.5,
    "cooldown": 12,
    "spatial": false,
    "expectedPath": "audio/amaan_gate.mp3",
    "files": [
      "./audio/amaan_gate.mp3?v=0.2.4"
    ],
    "subtitle": "Ye darwaza kisne band kiya?",
    "duration": 2.77
  },
  "amaan_reply": {
    "label": "Amaan intro reply",
    "speaker": "Amaan",
    "priority": 1.5,
    "cooldown": 0,
    "spatial": false,
    "expectedPath": "audio/amaan_reply.mp3",
    "files": ["./audio/amaan_reply.mp3?v=0.2.4"],
    "subtitle": "Bas ek interview, phir garma garam chai.",
    "duration": 3.61
  },
  "intro_shlok": {
    "label": "Intro shlok",
    "speaker": "Dostman",
    "priority": 2,
    "cooldown": 0,
    "spatial": true,
    "expectedPath": "audio/intro_shlok.mp3",
    "files": ["./audio/intro_shlok.mp3?v=0.2.4"],
    "subtitle": "",
    "duration": 4.35
  }
};
    const VOICE_GROUPS = {"patrol": ["patrol2", "patrol", "patrol3"], "chase": ["chase", "chase2"], "giveup": ["giveup"], "safe": ["safe", "giveup"], "search": ["search", "search2"], "pose": ["pose"], "caught": ["caught"], "amaan_gate": ["amaan_gate"]};

    class MitramanVoiceEngine {
      constructor() {
        this.masterVol = prefs.voice/100;
        this.activeCategory = null; this.activePriority = 0; this.isPlaying = false;
        this.currentSource = null; this.currentGain = null;
        this.currentAnalyser=null;this.speechSamples=null;this.speechStarted=0;
        this.fallbackAudio = new Audio();
        this.lastPlayed = {}; this.slots = {}; this.groupTurns={}; this.groupLast={};
        Object.keys(VOICE_CONFIG).forEach(cat => {
          this.lastPlayed[cat] = -99;
          this.slots[cat] = { url: null, arrayBuffer: null, audioBuffer: null, sourceType: 'none' };
        });
        this.fallbackAudio.addEventListener('ended', () => this._clearActive());
        this.fallbackAudio.addEventListener('error', () => this._clearActive());
        setTimeout(() => this.probeAll(), 150);
      }
      _clearActive() {
        this.isPlaying = false; this.activeCategory = null; this.activePriority = 0;
        this.currentSource = null; this.currentGain = null;
        this.currentAnalyser=null;this.speechSamples=null;sound.setVoiceActive(false);
      }
      mouthAmount(now=performance.now(),speaker='Dostman'){
        if(!this.isPlaying||sound.muted||this.masterVol<=0||VOICE_CONFIG[this.activeCategory]?.speaker!==speaker)return 0;
        if(this.currentAnalyser&&this.speechSamples){
          this.currentAnalyser.getByteTimeDomainData(this.speechSamples);
          let sum=0;for(const n of this.speechSamples){const a=(n-128)/128;sum+=a*a;}
          const rms=Math.sqrt(sum/this.speechSamples.length);
          return Math.max(0,Math.min(1,(rms-.012)*5.8));
        }
        // HTML audio lacks a decoded analyser; approximate the rhythm, not
        // phonemes, only while an actual voice clip is playing.
        const t=Math.max(0,(now-this.speechStarted)*.001);
        return Math.max(0,Math.sin(t*21)*.48+Math.sin(t*13.7)*.30+.18);
      }
      unlock() {
        sound.unlock();
        Object.keys(this.slots).forEach(cat => {
          const s = this.slots[cat];
          if (s.arrayBuffer && !s.audioBuffer && sound.ctx) this._decodeSlot(cat);
        });
      }
      async _decodeSlot(cat) {
        const s = this.slots[cat];
        if (!s.arrayBuffer || !sound.ctx) return;
        try { s.audioBuffer = await sound.ctx.decodeAudioData(s.arrayBuffer.slice(0)); }
        catch (e) { s.audioBuffer = null; }
      }
      async probeAll() {
        await Promise.all(Object.entries(VOICE_CONFIG).map(async ([cat,cfg])=>{
          for (const url of cfg.files) {
            try {
              const res=await fetch(url);
              if(!res.ok || (res.headers.get('content-type')||'').toLowerCase().includes('text/html'))continue;
              const buf=await res.arrayBuffer();
              if(buf.byteLength<=256)continue;
              this.slots[cat]={url,arrayBuffer:buf,audioBuffer:null,sourceType:'github'};
              if(sound.ctx)await this._decodeSlot(cat);
              return;
            } catch(e){}
          }
          this.slots[cat]={url:null,arrayBuffer:null,audioBuffer:null,sourceType:'none'};
        }));
      }
      computeVolume(cat, dist) {
        if (sound.muted || this.masterVol <= 0) return 0;
        const cfg = VOICE_CONFIG[cat];
        if (!cfg || !cfg.spatial) return this.masterVol;
        if (dist <= 4) return this.masterVol;
        if (dist >= 24) return 0.12 * this.masterVol;
        return (1 - ((dist - 4) / 20) * 0.88) * this.masterVol;
      }
      updateSpatialVolume(dist) {
        if (!this.isPlaying || !this.activeCategory) return;
        const vol = Math.max(0, Math.min(1, this.computeVolume(this.activeCategory, dist)));
        if (this.currentGain && sound.ctx) this.currentGain.gain.setTargetAtTime(vol, sound.ctx.currentTime, 0.04);
        else this.fallbackAudio.volume = vol;
      }
      play(cat, dist = 0, forceTest = false) {
        const cfg = VOICE_CONFIG[cat], slot = this.slots[cat];
        if (sound.muted || this.masterVol<=0 || !cfg || !slot || !slot.url) return false;
        const now = performance.now() / 1000;
        if (!forceTest) {
          if (this.isPlaying && cfg.priority <= this.activePriority) return false;
          if (now - (this.lastPlayed[cat] || -99) < cfg.cooldown) return false;
        }
        sound.unlock(); this.stop();
        this.lastPlayed[cat] = now; this.activeCategory = cat; this.activePriority = cfg.priority; this.isPlaying = true;
        this.speechStarted=performance.now();sound.setVoiceActive(true);
        const vol = Math.max(0, Math.min(1, forceTest ? this.masterVol : this.computeVolume(cat, dist)));

        if (sound.ctx && slot.audioBuffer) {
          try {
            if (sound.ctx.state === 'suspended') sound.ctx.resume();
            const src = sound.ctx.createBufferSource();
            src.buffer = slot.audioBuffer;
            const gain = sound.ctx.createGain();
            gain.gain.value = vol;
            const analyser=sound.ctx.createAnalyser();analyser.fftSize=256;analyser.smoothingTimeConstant=.25;
            src.connect(analyser);analyser.connect(gain);gain.connect(sound.ctx.destination);
            this.currentAnalyser=analyser;this.speechSamples=new Uint8Array(analyser.fftSize);
            src.onended = () => { if (this.currentSource === src) this._clearActive(); };
            this.currentSource = src; this.currentGain = gain;
            src.start(0); return true;
          } catch (e) {}
        }
        try {
          this.fallbackAudio.src = slot.url; this.fallbackAudio.currentTime = 0; this.fallbackAudio.volume = vol;
          const p = this.fallbackAudio.play();
          if (p && p.catch) p.catch(() => this._clearActive());
          return true;
        } catch (e) { this._clearActive(); return false; }
      }
      playLine(group,dist=0){
        const choices=VOICE_GROUPS[group]||[group], now=performance.now()/1000;
        if(now-(this.groupLast[group]??-99)<(VOICE_CONFIG[choices[0]]?.cooldown??1))return false;
        const cursor=this.groupTurns[group]??0;
        for(let i=0;i<choices.length;i++){
          const idx=(cursor+i)%choices.length,cat=choices[idx],cfg=VOICE_CONFIG[cat];
          if(this.play(cat,dist)){
            this.groupTurns[group]=idx+1;this.groupLast[group]=now;
            showSubtitle(cfg.subtitle,cfg.speaker,cfg.duration);
            return true;
          }
        }
        return false;
      }
      resetLines(){this.groupLast={};this.groupTurns={};}
      stop() {
        if (this.currentSource) { try { this.currentSource.stop(); } catch (e) {} }
        try { this.fallbackAudio.pause(); this.fallbackAudio.currentTime = 0; } catch (e) {}
        this._clearActive();
      }
    }
    const voiceEngine = new MitramanVoiceEngine();

    // =========================================================================
    // 3. CRISP 512x512 PROCEDURAL TEXTURES & SCARY JUMPSCARE PORTRAIT
    // =========================================================================
    function makeHorrorWallTex() {
      const c = document.createElement('canvas'); c.width = 512; c.height = 512;
      const g = c.getContext('2d');
      const grad = g.createLinearGradient(0, 0, 0, 290);
      grad.addColorStop(0, '#a89f8c');
      grad.addColorStop(0.2, '#d6cebc');
      grad.addColorStop(0.85, '#c6bda8');
      grad.addColorStop(1, '#988f7b');
      g.fillStyle = grad; g.fillRect(0, 0, 512, 290);
      for (let i = 0; i < 500; i++) {
        g.fillStyle = i % 2 ? 'rgba(60,50,38,0.06)' : 'rgba(255,250,235,0.05)';
        g.fillRect((i * 73) % 512, (i * 41) % 280, 14, 6);
      }
      g.fillStyle = '#3b2415'; g.fillRect(0, 0, 512, 24);
      g.fillStyle = '#c99b45'; g.fillRect(0, 24, 512, 6);
      g.fillStyle = '#d4a13e'; g.fillRect(0, 286, 512, 10);
      g.fillStyle = '#4e2f1b'; g.fillRect(0, 296, 512, 216);
      for (let x = 0; x < 512; x += 64) {
        g.fillStyle = '#3b2213'; g.fillRect(x, 296, 6, 216);
        g.strokeStyle = '#684027'; g.lineWidth = 3; g.strokeRect(x + 12, 314, 44, 168);
        g.strokeStyle = '#2d180d'; g.lineWidth = 2; g.strokeRect(x + 16, 318, 36, 160);
      }
      g.fillStyle = '#24130a'; g.fillRect(0, 492, 512, 20);
      // Fine worn plaster pores and subtle walnut grain complement the normal map.
      for(let i=0;i<1300;i++){
        const x=(i*73.137)%512,y=32+(i*137.41)%250;
        g.fillStyle=i%2?'rgba(50,42,35,.045)':'rgba(255,249,230,.05)';g.fillRect(x,y,1+(i%3),1);
      }
      for(let x=1;x<512;x+=2){
        const a=Math.sin(x*.51)*.055+Math.sin(x*1.91)*.04;
        g.fillStyle=a>0?`rgba(220,164,99,${a})`:`rgba(21,12,8,${-a})`;g.fillRect(x,298,1,193);
      }
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    function makeFloorTex(mode) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 256;
      const g = c.getContext('2d');
      if (mode === 'canteen') {
        g.fillStyle = '#3c424d'; g.fillRect(0, 0, 256, 256);
        g.fillStyle = '#8b9098'; g.fillRect(0, 0, 128, 128); g.fillRect(128, 128, 128, 128);
        g.strokeStyle = '#1f232a'; g.lineWidth = 5;
        g.strokeRect(2, 2, 124, 124); g.strokeRect(130, 2, 124, 124);
        g.strokeRect(2, 130, 124, 124); g.strokeRect(130, 130, 124, 124);
      } else if (mode === 'carpet') {
        g.fillStyle = '#7a151a'; g.fillRect(0, 0, 256, 256);
        g.fillStyle = '#e5b24c'; g.fillRect(10, 0, 10, 256); g.fillRect(236, 0, 10, 256);
        g.fillStyle = '#a81f24'; g.fillRect(26, 0, 204, 256);
        g.strokeStyle = 'rgba(229,178,76,0.4)'; g.lineWidth = 3;
        g.strokeRect(36, 8, 184, 240);
      } else if (mode === 'stone') {
        g.fillStyle = '#262930'; g.fillRect(0, 0, 256, 256);
        g.fillStyle = '#323640'; g.fillRect(2, 2, 124, 124); g.fillRect(130, 130, 124, 124);
        g.strokeStyle = '#17191f'; g.lineWidth = 4; g.strokeRect(0, 0, 256, 256);
      } else if (mode === 'safe') {
        g.fillStyle = '#065f46'; g.fillRect(0, 0, 256, 256);
        g.fillStyle = '#059669'; g.fillRect(0, 0, 128, 128); g.fillRect(128, 128, 128, 128);
        g.strokeStyle = '#34d399'; g.lineWidth = 4; g.strokeRect(4, 4, 248, 248);
      } else {
        g.fillStyle = '#472c1b'; g.fillRect(0, 0, 256, 256);
        for (let y = 0; y < 256; y += 32) {
          g.fillStyle = y % 64 ? '#593722' : '#3b2416';
          g.fillRect(0, y, 256, 30);
        }
      }
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    function makeCupboardTex() {
      // Subtle, deterministic walnut grain. No icon, instruction or luminous sign.
      const c = document.createElement('canvas'); c.width = 128; c.height = 256;
      const g = c.getContext('2d');
      g.fillStyle = '#765331'; g.fillRect(0, 0, 128, 256);
      for (let x = 0; x < 128; x++) {
        const grain = Math.sin(x * .38) * .11 + Math.sin(x * 1.31) * .045 + Math.cos(x * .065) * .08;
        g.fillStyle = grain > 0 ? `rgba(225,185,125,${grain})` : `rgba(32,14,6,${-grain})`;
        g.fillRect(x, 0, 1, 256);
      }
      for (let i = 0; i < 38; i++) {
        const x=(i*37.71)%128, y=(i*83.9)%256;
        g.fillStyle='rgba(43,25,13,.12)'; g.fillRect(x,y,.6,14+(i%6)*12);
      }
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    function makePosterTex(line1, line2, line3, code, bg = '#dfd6bf', fg = '#1c1917', accent = '#991b1b') {
      const c = document.createElement('canvas'); c.width = 512; c.height = 320;
      const g = c.getContext('2d');
      g.fillStyle = bg; g.fillRect(0, 0, 512, 320);
      g.strokeStyle = accent; g.lineWidth = 10; g.strokeRect(12, 12, 488, 296);
      g.fillStyle = accent; g.font = 'bold 34px Inter, sans-serif'; g.textAlign = 'center';
      g.fillText(line1, 256, 82);
      g.fillStyle = fg; g.font = 'bold 34px Inter, sans-serif';
      g.fillText(line2, 256, 152);
      g.font = 'italic 25px Inter, sans-serif';
      g.fillText(line3, 256, 208);
      g.fillStyle = fg; g.globalAlpha = 0.65;
      g.font = 'bold 18px JetBrains Mono, monospace';
      g.fillText(code, 256, 276);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    function makePlaqueTex(title, sub, bg = '#12292d', border = '#d4a13e', fg = '#f5e6c8') {
      const c = document.createElement('canvas'); c.width = 512; c.height = 140;
      const g = c.getContext('2d');
      g.fillStyle = bg; g.fillRect(0, 0, 512, 140);
      g.strokeStyle = border; g.lineWidth = 10; g.strokeRect(6, 6, 500, 128);
      g.fillStyle = fg; g.font = '900 42px Inter, sans-serif'; g.textAlign = 'center';
      g.fillText(title, 256, 68, 475);
      g.fillStyle = '#e5b24c'; g.font = 'bold 22px JetBrains Mono, monospace';
      g.fillText(sub, 256, 110, 475);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    function makeBookshelfTex() {
      const c = document.createElement('canvas'); c.width = 256; c.height = 256;
      const g = c.getContext('2d');
      g.fillStyle = '#361f12'; g.fillRect(0, 0, 256, 256);
      const colors = ['#991b1b', '#1d4ed8', '#047857', '#b45309', '#6d28d9', '#c2410c'];
      for (let row = 0; row < 4; row++) {
        const sy = 14 + row * 60;
        g.fillStyle = '#160c07'; g.fillRect(10, sy, 236, 48);
        let x = 14;
        while (x < 236) {
          const bw = 11 + ((x * 7 + row * 13) % 9);
          const bh = 36 + ((x * 3 + row * 5) % 10);
          g.fillStyle = colors[(x + row) % colors.length];
          g.fillRect(x, sy + 48 - bh, bw - 2, bh);
          x += bw;
        }
        g.fillStyle = '#593722'; g.fillRect(6, sy + 48, 244, 8);
      }
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    function makeNewspaperBundleTex() {
      const c = document.createElement('canvas'); c.width = 256; c.height = 256;
      const g = c.getContext('2d');
      for (let y = 0; y < 256; y += 32) {
        g.fillStyle = (y / 32) % 2 === 0 ? '#e2dbcc' : '#b89a74';
        g.fillRect(0, y, 256, 30);
        g.fillStyle = '#4a3d30'; g.fillRect(0, y + 30, 256, 2);
      }
      g.fillStyle = '#5c4028'; g.fillRect(122, 0, 12, 256);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    // 512x512 Painted Horror-Caricature Portrait (for Organic Sculpted Head & Jumpscare)
    function drawMitramanFaceCanvas(canvas, intense = false) {
      const w = canvas.width, h = canvas.height;
      const g = canvas.getContext('2d');
      const bg = g.createRadialGradient(w * 0.5, h * 0.45, w * 0.08, w * 0.5, h * 0.5, w * 0.62);
      bg.addColorStop(0, intense ? '#e6d8cc' : '#e2c2a8');
      bg.addColorStop(0.65, intense ? '#a69285' : '#bf977a');
      bg.addColorStop(1, '#5e4435');
      g.fillStyle = bg; g.fillRect(0, 0, w, h);

      // Forehead lines
      g.strokeStyle = intense ? 'rgba(130, 25, 25, 0.55)' : 'rgba(85, 50, 35, 0.32)';
      g.lineWidth = w * 0.01;
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        g.moveTo(w * 0.28, h * (0.24 + i * 0.035));
        g.quadraticCurveTo(w * 0.5, h * (0.26 + i * 0.035), w * 0.72, h * (0.24 + i * 0.035));
        g.stroke();
      }

      // Sunken eye sockets
      g.fillStyle = 'rgba(25, 10, 10, 0.78)';
      g.beginPath(); g.ellipse(w * 0.36, h * 0.45, w * 0.095, h * 0.06, 0.12, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.ellipse(w * 0.64, h * 0.45, w * 0.095, h * 0.06, -0.12, 0, Math.PI * 2); g.fill();

      // Glowing eerie eyes
      [0.36, 0.64].forEach(ex => {
        const eg = g.createRadialGradient(w * ex, h * 0.45, 2, w * ex, h * 0.45, w * 0.06);
        eg.addColorStop(0, '#ffffff');
        eg.addColorStop(0.3, intense ? '#ff2a2a' : '#f97316');
        eg.addColorStop(0.7, '#991b1b');
        eg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = eg;
        g.beginPath(); g.arc(w * ex, h * 0.45, w * 0.06, 0, Math.PI * 2); g.fill();
      });

      // Furrowed white-grey brows
      g.strokeStyle = '#e5e7eb'; g.lineWidth = w * 0.028; g.lineCap = 'round';
      g.beginPath(); g.moveTo(w * 0.22, h * 0.36); g.lineTo(w * 0.45, h * 0.41); g.stroke();
      g.beginPath(); g.moveTo(w * 0.78, h * 0.36); g.lineTo(w * 0.55, h * 0.41); g.stroke();

      // Sinister toothy grin
      g.fillStyle = '#180808';
      g.beginPath(); g.ellipse(w * 0.5, h * 0.68, w * 0.15, h * (intense ? 0.075 : 0.045), 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#f8f4e6';
      for (let t = -3; t <= 3; t++) {
        g.fillRect(w * (0.484 + t * 0.036), h * 0.65, w * 0.028, h * 0.034);
        if (intense) g.fillRect(w * (0.484 + t * 0.036), h * 0.695, w * 0.028, h * 0.03);
      }

      if (intense) {
        // Extra beard framing for full-screen jumpscare
        g.fillStyle = '#e5e7eb';
        g.beginPath(); g.arc(w * 0.5, h * 0.85, w * 0.38, 0, Math.PI); g.fill();
      }
    }

    function makeMitramanFaceTex() {
      const c = document.createElement('canvas'); c.width = 512; c.height = 512;
      drawMitramanFaceCanvas(c, false);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    function makeKurtaJacketTex() {
      const c = document.createElement('canvas'); c.width = 512; c.height = 512;
      const g = c.getContext('2d');
      // Upper charcoal-saffron Nehru vest
      g.fillStyle = '#3b2b23'; g.fillRect(0, 0, 512, 330);
      // Subtle cloth folds
      for (let x = 0; x < 512; x += 24) {
        g.fillStyle = x % 48 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.04)';
        g.fillRect(x, 0, 12, 330);
      }
      // Saffron lapel trim & vertical button placket
      g.fillStyle = '#c2410c'; g.fillRect(246, 0, 20, 330);
      g.fillStyle = '#e5e7eb';
      for (let y = 55; y < 300; y += 52) {
        g.beginPath(); g.arc(256, y, 6, 0, Math.PI * 2); g.fill();
      }
      // Pocket square
      g.fillStyle = '#f59e0b'; g.fillRect(170, 95, 34, 16);
      // Lower cream kurta skirt
      g.fillStyle = '#ede7da'; g.fillRect(0, 330, 512, 182);
      for (let x = 0; x < 512; x += 28) {
        g.fillStyle = 'rgba(120,100,80,0.12)'; g.fillRect(x, 330, 10, 182);
      }
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    // =========================================================================
    // 4. 41x41 RAAZ MAHAL MAP & ROOM DEFINITIONS
    // =========================================================================
    const TILE = 4.0;
    const WALL_H = 4.2;
    const MAP = [
      "11111111111111111111E11111111111111111111",
      "1SSSSSS1110000000011011000000001110000001",
      "1SSSSSS1110W000000110110W0000001110000001",
      "1SSSSSS1110000000011011000000001110000001",
      "1SSSSSS1110000000011011000000001110000001",
      "1SSSSSS0110000000011011000000001110000001",
      "11111110111110111111011111011111100000001",
      "11111110000000000000000000000000001111111",
      "11111110000000000000000000000000001111111",
      "11111110011111111111011111111111001111111",
      "11111110013333331111211114444441001111111",
      "100000100133W33311112111144W4441001111111",
      "10000010013333331111211114444441001000001",
      "10000010003333330000200004444440001000001",
      "10000010013333331111211114444441001000001",
      "10000000011111111111211111111111001000001",
      "10000010015555551111211116666661001000001",
      "10000010015555551111211116666661000000001",
      "10000010015555551111M1111666W661001000001",
      "10000010005555550000200006666660001000001",
      "11111110015555551111211116666661001000001",
      "11111110015555551111211116666661001000001",
      "11111110011111111111211111111111001000001",
      "10000010011111111111211111111111001000001",
      "10W00010010000000111211100000001001111111",
      "10000010000000000000200000000000001000001",
      "10000000010000000111211100000001001000001",
      "10000010010000000111211100000001000000001",
      "10000010010000000111W11100000001001000001",
      "10000010010000000111P11100000001001000001",
      "10000010010000000111211100000001000000001",
      "11111110011111111111011111111111001000001",
      "11111110000000000000000000000000001111111",
      "11111110000000000000000000000000001111111",
      "11111111011111111111011111110111101111111",
      "10000000000001110000000001000001101ZZZZZ1",
      "10000000000001110W0000000100000110ZZZZZZ1",
      "1000000000000111000000000000000111ZZZZZZ1",
      "1000000000000111000000000100000111ZZZZZZ1",
      "1000000000000111000000000100000111ZZZZZZ1",
      "11111111111111111111111111111111111111111"
    ];
    const ROWS = MAP.length;
    const COLS = MAP[0].length;

    const ROOMS = {
      central: {
        id: 'central', name: 'CENTRAL CORRIDOR', icon: '🏛️', mapColor: '#45151a',
        desc: 'Narrow marble corridors connecting the mansion rooms.'
      },
      canteen: {
        id: 'canteen', name: 'CANTEEN', icon: '☕', mapColor: '#1f4247',
        desc: 'Tea counters · Serving racks · Grab Chai patti & Doodh!'
      },
      print: {
        id: 'print', name: 'PRINT ROOM', icon: '📰', mapColor: '#1d3b38',
        desc: 'Rotating printing press · Archive stacks · Grab Press Tape!'
      },
      library: {
        id: 'library', name: 'GRAND LIBRARY', icon: '📚', mapColor: '#4a2e1b',
        desc: 'Bookcases · Grandfather clock · Grab Adrak!'
      },
      press: {
        id: 'press', name: 'PRESS HALL', icon: '🎙️', mapColor: '#1e293b',
        desc: 'Velvet VIP seating · Podium · Blinking news camera'
      },
      safe_chai: {
        id: 'safe_chai', name: 'CHAI SAFE ROOM', icon: '🛡️', mapColor: '#047857',
        desc: 'Dostman blocked · Stamina 2.5×!'
      },
      safe_nocam: {
        id: 'safe_nocam', name: 'NO-CAMERA SAFE ROOM', icon: '🛡️', mapColor: '#047857',
        desc: 'Dostman blocked · Stamina 2.5×!'
      }
    };

    Object.assign(ROOMS, {"safe_chai": {"id": "safe_chai", "name": "CHAI SAFE ROOM", "icon": "🛡️", "mapColor": "#047857", "desc": "Dostman blocked · Stamina 2.5×!"}, "bedroom": {"id": "bedroom", "name": "ROYAL BEDROOM", "icon": "🛏️", "mapColor": "#57405c", "desc": "Carved royal bed · Velvet rug · Private wardrobe"}, "office": {"id": "office", "name": "PRIVATE OFFICE", "icon": "🗝️", "mapColor": "#66513a", "desc": "Confidential files · Brass desk · Hiding cupboard"}, "theater": {"id": "theater", "name": "THEATER", "icon": "🎭", "mapColor": "#633447", "desc": "Velvet curtains · Faded royal auditorium"}, "kitchen": {"id": "kitchen", "name": "KITCHEN", "icon": "🍳", "mapColor": "#465b52", "desc": "Steel stove · Sink · Utensil racks"}, "storage": {"id": "storage", "name": "STORAGE ROOM", "icon": "📦", "mapColor": "#62533d", "desc": "Stacked supplies · Archive shelves · Hiding cupboard"}, "generator": {"id": "generator", "name": "GENERATOR ROOM", "icon": "⚡", "mapColor": "#625b35", "desc": "Power cabinets · Warning lamps · Industrial machinery"}, "security": {"id": "security", "name": "SECURITY ROOM", "icon": "📹", "mapColor": "#344e64", "desc": "Live CCTV consoles · Archive cabinets"}, "courtyard": {"id": "courtyard", "name": "ROYAL COURTYARD", "icon": "🌿", "mapColor": "#36583d", "desc": "Open-air moonlit garden · Planters · Benches · Fountain"}, "safe_nocam": {"id": "safe_nocam", "name": "NO-CAMERA SAFE ROOM", "icon": "🛡️", "mapColor": "#047857", "desc": "Dostman blocked · Stamina 2.5×!"}});
    Object.assign(ROOMS,{
      lounge:{id:'lounge',name:'GUEST LOUNGE',icon:'🛋️',mapColor:'#704c60',desc:'Velvet seating, tea tables and two marked entrances'},
      archive:{id:'archive',name:'RECORDS ARCHIVE',icon:'🗃️',mapColor:'#605747',desc:'Document cabinets, reading desks and two entrances'},
      workshop:{id:'workshop',name:'MAINTENANCE',icon:'🛠️',mapColor:'#4b6461',desc:'Tool racks, workbenches and electrical cabinets'},
      annex:{id:'annex',name:'CONTROL ANNEX',icon:'📡',mapColor:'#505f78',desc:'Radio desks, equipment racks; connects to Security'}
    });
    const ROOM_BOUNDS = [["library", 10, 10, 14, 16], ["press", 10, 24, 14, 30], ["canteen", 16, 10, 21, 16], ["print", 16, 24, 21, 30], ["safe_chai", 1, 1, 5, 6], ["bedroom", 1, 10, 5, 17], ["office", 1, 23, 5, 30], ["theater", 1, 34, 6, 39], ["kitchen", 11, 1, 19, 5], ["storage", 23, 1, 30, 5], ["generator", 35, 1, 39, 12], ["security", 35, 16, 39, 24], ["courtyard", 12, 35, 23, 39], ["safe_nocam", 35, 34, 39, 39], ["lounge", 24, 10, 30, 16], ["archive", 24, 24, 30, 30], ["workshop", 25, 35, 31, 39], ["annex", 35, 26, 39, 30]];
    function getRoomByCell(r,c) {
      for (const [id,r1,c1,r2,c2] of ROOM_BOUNDS) if(r>=r1 && r<=r2 && c>=c1 && c<=c2) return ROOMS[id];
      if(r===13&&c>=17&&c<=19)return ROOMS.library;
      if(r===13&&c>=21&&c<=23)return ROOMS.press;
      if(r===19&&c>=17&&c<=19)return ROOMS.canteen;
      if(r===19&&c>=21&&c<=23)return ROOMS.print;
      if(r===25&&c>=17&&c<=19)return ROOMS.lounge;
      if(r===25&&c>=21&&c<=23)return ROOMS.archive;
      if(r===37&&c===25)return ROOMS.annex;
      return ROOMS.central;
    }

    // [room, insideRow, insideColumn, outwardRow, outwardColumn].
    // One proper doorway per entrance; four inner doors sit at the corridor mouth.
    const DOOR_LAYOUT = [
      ['library',13,19,0,1],['library',13,10,0,-1],
      ['press',13,21,0,-1],['press',13,30,0,1],
      ['canteen',19,19,0,1],['canteen',19,10,0,-1],
      ['print',19,21,0,-1],['print',19,30,0,1],
      ['safe_chai',5,6,0,1],['bedroom',5,13,1,0],['office',5,26,1,0],
      ['theater',6,34,0,-1],['kitchen',15,5,0,1],['storage',26,5,0,1],
      ['generator',35,8,-1,0],['security',35,20,-1,0],
      ['courtyard',17,35,0,-1],['safe_nocam',36,34,0,-1],
      ['lounge',25,19,0,1],['lounge',25,10,0,-1],
      ['archive',25,21,0,-1],['archive',25,30,0,1],
      ['workshop',27,35,0,-1],['workshop',30,35,0,-1],
      ['annex',35,28,-1,0],['annex',37,25,0,-1]
    ];
    const CCTV_FEEDS = [
      ['North gallery',7,20,7,13],['Entry corridor',3,20,8,20],
      ['Central north',10,20,18,20],['Central south',30,20,23,20],
      ['West gallery',12,8,21,8],['East gallery',12,32,21,32],
      ['South gallery',32,20,32,13],
      ['Grand library',10,10,13,14],['Press hall',10,30,13,27],
      ['Canteen',16,10,19,14],['Print room',16,30,19,27],
      ['Royal bedroom',1,10,4,14],['Private office',1,30,4,26],
      ['Theater',1,39,5,36],['Kitchen',11,1,16,3],
      ['Storage room',23,1,28,3],['Generator room',35,1,38,7],
      ['Security room',39,24,36,20],['Royal courtyard',12,39,18,37],
      ['Guest lounge',24,10,29,14],['Records archive',24,30,29,26],
      ['Maintenance',25,39,30,37],['Control annex',39,30,36,26]
    ];
    const CCTV_CONSOLES=[[39,18],[39,20],[39,22],[39,26],[39,28],[39,30]];
    const roomDoors=[];
    const DOOR_HALF_OPENING=1.20, DOOR_LEAF_WIDTH=1.185, DOOR_DEPTH=.115;
    function gridToWorld(r, c, out) {
      out.x = (c - COLS * 0.5 + 0.5) * TILE;
      out.z = (r - ROWS * 0.5 + 0.5) * TILE;
      return out;
    }
    function worldToGrid(x, z, out) {
      out.c = Math.floor(x / TILE + COLS * 0.5);
      out.r = Math.floor(z / TILE + ROWS * 0.5);
      return out;
    }
    function isWall(r, c) {
      if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return true;
      return MAP[r][c] === '1';
    }
    function isSafeCell(r, c) {
      if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return false;
      const ch = MAP[r][c];
      return ch === 'S' || ch === 'Z';
    }
    function collidesWall(x, z, rad = 0.5, blocksEnemySafe = false, plannedDoors = false) {
      const cMin = Math.floor((x - rad) / TILE + COLS * 0.5);
      const cMax = Math.floor((x + rad) / TILE + COLS * 0.5);
      const rMin = Math.floor((z - rad) / TILE + ROWS * 0.5);
      const rMax = Math.floor((z + rad) / TILE + ROWS * 0.5);
      for (let r = rMin; r <= rMax; r++) {
        for (let c = cMin; c <= cMax; c++) {
          if (isWall(r, c)) return true;
          if (blocksEnemySafe && isSafeCell(r, c)) return true;
          const objects=palaceObstacles.get(r*COLS+c);
          if(objects) for(const o of objects){
            const dx=x-Math.max(o.x0,Math.min(x,o.x1)),dz=z-Math.max(o.z0,Math.min(z,o.z1));
            if(dx*dx+dz*dz<rad*rad)return true;
          }
        }
      }
      return roomDoors.some(d=>doorLeafHits(d,x,z,rad,plannedDoors?Math.PI/2:d.angle));
    }
    function hasLOS(x1, z1, x2, z2) {
      // Closed and moving door leaves interrupt sight as well as movement.
      if(roomDoors.some(d=>doorBlocksSegment(d,x1,z1,x2,z2)))return false;
      const dx = x2 - x1, dz = z2 - z1;
      const dist = Math.hypot(dx, dz);
      const steps = Math.ceil(dist / 0.75);
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const c = Math.floor((x1 + dx * t) / TILE + COLS * 0.5);
        const r = Math.floor((z1 + dz * t) / TILE + ROWS * 0.5);
        if (isWall(r, c)) return false;
      }
      return true;
    }

    // 2D Grid BFS Pathfinding
    const bfsVisited = new Int32Array(ROWS * COLS);
    const bfsParent = new Int32Array(ROWS * COLS);
    const bfsQueue = new Int32Array(ROWS * COLS);
    let bfsStamp = 1, bfsLastKey = -1, bfsLastResult = null;
    function getNextStepBFS(sr, sc, tr, tc) {
      if (sr === tr && sc === tc) return null;
      const key=((sr*COLS+sc)*ROWS+tr)*COLS+tc;if(key===bfsLastKey)return bfsLastResult;
      bfsLastKey=key;bfsLastResult=null;
      bfsStamp++;
      let head = 0, tail = 0;
      const startIdx = sr * COLS + sc, targetIdx = tr * COLS + tc;
      bfsQueue[tail++] = startIdx; bfsVisited[startIdx] = bfsStamp; bfsParent[startIdx] = -1;
      const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
      let found = false;
      while (head < tail) {
        const curr = bfsQueue[head++];
        if (curr === targetIdx) { found = true; break; }
        const cr = (curr / COLS) | 0, cc = curr % COLS;
        for (let i = 0; i < 4; i++) {
          const nr = cr + dirs[i][0], nc = cc + dirs[i][1];
          if (!isWall(nr, nc) && !isSafeCell(nr, nc)) {
            const nIdx = nr * COLS + nc;
            if (bfsVisited[nIdx] !== bfsStamp) {
              bfsVisited[nIdx] = bfsStamp; bfsParent[nIdx] = curr; bfsQueue[tail++] = nIdx;
            }
          }
        }
      }
      if (!found) return null;
      let cur = targetIdx;
      while (bfsParent[cur] !== startIdx && bfsParent[cur] !== -1) cur = bfsParent[cur];
      return bfsLastResult={ r: (cur / COLS) | 0, c: cur % COLS };
    }

    // Furniture-aware route field. Build once after the world and all stations.
    // Open-door footprints are used for planning only; actual leaves still
    // obstruct movement, and requestEnemyDoor opens them when approached.
    let enemyNav=null;
    function buildEnemyNavigation(){
      const width=COLS*TILE+1,height=ROWS*TILE+1,x0=-COLS*TILE*.5,z0=-ROWS*TILE*.5;
      const size=width*height,links=new Uint8Array(size),open=new Uint8Array(size);
      const point=i=>({x:x0+i%width,z:z0+Math.floor(i/width)});
      const clear=(x,z,rad=.51)=>!collidesWall(x,z,rad,true,true);
      for(let i=0;i<size;i++){const p=point(i);open[i]=+clear(p.x,p.z);}
      const dirs=[1,-1,width,-width];
      const line=(a,b,rad=.51)=>{
        const steps=Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/.2);
        for(let j=0;j<=steps;j++){
          const t=j/Math.max(1,steps);if(!clear(a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t,rad))return false;
        }
        return true;
      };
      for(let i=0;i<size;i++)if(open[i]){
        const p=point(i),c=i%width,r=Math.floor(i/width);
        for(let k=0;k<4;k++){
          if((k===0&&c===width-1)||(k===1&&c===0)||(k===2&&r===height-1)||(k===3&&r===0))continue;
          const j=i+dirs[k];if(open[j]&&line(p,point(j)))links[i]|=1<<k;
        }
      }
      const distance=new Int32Array(size),queue=new Int32Array(size);
      let previousGoal=-1;
      function nearest(x,z,mustConnect=false){
        const c=Math.round(x-x0),r=Math.round(z-z0);let best=-1,d=Infinity;
        for(let rr=Math.max(0,r-4);rr<=Math.min(height-1,r+4);rr++)for(let cc=Math.max(0,c-4);cc<=Math.min(width-1,c+4);cc++){
          const i=rr*width+cc;if(!open[i]||!links[i])continue;
          const p=point(i),dd=(x-p.x)**2+(z-p.z)**2;
          if(dd<d&&(!mustConnect||line({x,z},p,.45))){d=dd;best=i;}
        }
        return best;
      }
      function field(goal){
        if(goal===previousGoal)return;previousGoal=goal;distance.fill(-1);
        let head=0,tail=0;queue[tail++]=goal;distance[goal]=0;
        while(head<tail){
          const i=queue[head++];
          for(let k=0;k<4;k++)if(links[i]&(1<<k)){
            const j=i+dirs[k];if(distance[j]!==-1)continue;
            distance[j]=distance[i]+1;queue[tail++]=j;
          }
        }
      }
      function target(x,z){if(clear(x,z))return {x,z};const i=nearest(x,z);return i>=0?point(i):{x,z};}
      function computeStep(x,z,gx,gz){
        const a={x,z},b=target(gx,gz);
        if(Math.hypot(b.x-x,b.z-z)<8&&line(a,b,.45))return b;
        const start=nearest(x,z,true),goal=nearest(b.x,b.z);
        if(start<0||goal<0)return a;
        field(goal);
        if(distance[start]<0)return a;
        let i=start,best=point(i);
        // Look ahead along the distance gradient to avoid stair-step walking.
        for(let n=0;n<6&&distance[i]>0;n++){
          let next=i;
          for(let k=0;k<4;k++)if(links[i]&(1<<k)){
            const j=i+dirs[k];if(distance[j]===distance[i]-1){next=j;break;}
          }
          if(next===i)break;
          const candidate=point(next);if(!line(a,candidate,.45))break;
          best=candidate;i=next;
        }
        if(i===goal&&line(a,b,.45))return b;
        return best;
      }
      let cached=null;
      function step(x,z,gx,gz,now=performance.now()){
        // Reuse a short, verified straight segment between navigation updates.
        if(cached&&now>=cached.time&&now-cached.time<220&&
          Math.hypot(x-cached.x,z-cached.z)<1.6&&
          Math.hypot(gx-cached.gx,gz-cached.gz)<1.4&&
          Math.hypot(x-cached.step.x,z-cached.step.z)>.16)return cached.step;
        const next=computeStep(x,z,gx,gz);
        cached={x,z,gx,gz,time:now,step:next};return next;
      }
      enemyNav={step,target,reset:()=>{cached=null;}};
    }

    // =========================================================================
    // 5. IN-GAME SMARTPHONE (WHATSAPP & NEWS EDITOR)
    // =========================================================================
    const phoneState = {
      activeChat: 'editor', unreadTotal: 0, eventsSent: {}, pending:{}, turns:{}, epoch:0,
      chats: {
        editor: {
          name: 'Chief News Editor', sub: 'TRP Boss · online', avatar: '📺', unread: 0, messages: [],
          replies: ['What should I collect next?', 'Dostman is chasing me!', 'Where is CCTV?']
        },
        group: {
          name: 'Breaking News Group 🔥', sub: 'Raju, Pinky, Producer', avatar: '🗞️', unread: 0, messages: [],
          replies: ['Where should I go?', 'He heard me running!', 'Keep the studio live!']
        },
        mummy: {
          name: 'Mummy ❤️', sub: 'last seen just now', avatar: '👩‍👦', unread: 0, messages: [],
          replies: ['Mummy, I am scared!', 'I am tired...', 'Miss you Mummy ❤️']
        },
        insider: {
          name: 'Unknown Insider 🕵️', sub: 'encrypted chat', avatar: '🕶️', unread: 0, messages: [],
          replies: ['Who is this?!', 'Thanks for the tip!', 'Where is the Press Tape?']
        }
      }
    };

    let phoneToastTimer = null;
    function phoneTime(){const now=new Date();return `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;}
    function getChatContext(){
      const remaining=activeCampaignTargets();
      const nearest=remaining.slice().sort((a,b)=>Math.hypot(player.x-a.x,player.z-a.z)-Math.hypot(player.x-b.x,player.z-b.z))[0];
      return {missionTask:campaign.task?.text||'Mission complete',missionTitle:campaign.chapter.title,missionNumber:campaign.index+1,count:Math.max(0,(campaign.task?.ids.length||0)-campaign.pending.length),remaining:remaining.map(i=>i.label),nearest:nearest?.label||'',room:ROOMS[player.currentRoomId]?.name||'the corridor',stamina:player.stamina,hidden:player.isHidden,inSafe:player.inSafeRoom,chased:enemy?.state==='chase',suspicious:enemy?.state==='investigate',photos:player.photosSnapped};
    }
    function sendPhoneMessage(chatId,txt){
      const chat=phoneState.chats[chatId],text=String(txt||'').trim().slice(0,200);
      if(campaign.offline||campaign.lowPhone||!chat||!text||phoneState.pending[chatId])return false;
      chat.messages.push({sender:'Amaan',text,time:phoneTime(),fromMe:true});
      const epoch=phoneState.epoch,turn=phoneState.turns[chatId]||0;
      phoneState.turns[chatId]=turn+1;sound.playClick();
      // Independent reply timers per contact; old mission replies never leak into a restart.
      phoneState.pending[chatId]=setTimeout(()=>{
        if(epoch!==phoneState.epoch)return;
        delete phoneState.pending[chatId];
        if(campaign.offline||campaign.lowPhone){if(gameState==='phone')renderPhoneUI();return;}
        const reply=contactReply(chatId,text,getChatContext(),turn);
        pushPhoneMessage(chatId,chatId==='group'?'News Group':chat.name,reply);
      },900+Math.min(1100,text.length*11)+(turn%3)*130);
      renderPhoneUI();return true;
    }
    function tickPhone(){
      if(campaign.offline||campaign.lowPhone)return;
      const t=player.elapsedTime;
      if(t>=45)triggerPhoneEvent('checkin_45','editor','Chief News Editor','Reporter, status? Send me a message if you need the next objective.');
      if(t>=95)triggerPhoneEvent('checkin_95','mummy','Mummy ❤️','Beta, sab theek? Ghar ka khana thanda ho raha hai. Message kar dena ❤️');
      if(t>=170)triggerPhoneEvent('checkin_170','insider','Unknown Insider 🕵️','South wing has a second CCTV console in the Control Annex. The two safe rooms are camera-free.');
      if(t>=260)triggerPhoneEvent('checkin_260','group','Producer','Studio is still on air. Amaan, give us a progress update!');
      if(player.exhausted)triggerPhoneEvent('first_exhaustion','mummy','Mummy ❤️','Bhaagte bhaagte thak gaya? Beta, rest karo. Release RUN and recover first.');
    }
    function pushPhoneMessage(chatId, sender, text, silent = false) {
      const chat = phoneState.chats[chatId];
      if (!chat||(!silent&&(campaign.offline||campaign.lowPhone))) return;
      const now = new Date();
      const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      chat.messages.push({ sender, text, time: timeStr, fromMe: false });
      if (gameState !== 'phone' || phoneState.activeChat !== chatId) {
        chat.unread++; phoneState.unreadTotal++; updateMsgBadge();
      }
      if (!silent) {
        sound.playWhatsAppPing();
        const toast = document.getElementById('phone-toast');
        document.getElementById('phone-toast-sender').textContent = sender;
        document.getElementById('phone-toast-text').textContent = text;
        toast.dataset.chat=chatId;
        if(gameState==='playing'&&!cctvActive){
          toast.classList.remove('hidden','notice-in');void toast.offsetWidth;toast.classList.add('notice-in');
        }
        clearTimeout(phoneToastTimer);
        phoneToastTimer = setTimeout(() => toast.classList.add('hidden'), 2800);
      }
      if (gameState === 'phone') renderPhoneUI();
    }
    function triggerPhoneEvent(key, chatId, sender, text) {
      if (phoneState.eventsSent[key]) return;
      phoneState.eventsSent[key] = true;
      pushPhoneMessage(chatId, sender, text);
    }
    function updateMsgBadge() {
      const b = document.getElementById('msg-badge');
      if (phoneState.unreadTotal > 0) { b.textContent = phoneState.unreadTotal > 9 ? '9+' : phoneState.unreadTotal; b.classList.remove('hidden'); }
      else b.classList.add('hidden');
    }
    function renderPhoneUI() {
      const cur=phoneState.chats[phoneState.activeChat];
      if(cur.unread>0){phoneState.unreadTotal=Math.max(0,phoneState.unreadTotal-cur.unread);cur.unread=0;updateMsgBadge();}
      const tabsEl=document.getElementById('phone-chat-tabs');tabsEl.replaceChildren();
      const names={editor:'Editor',group:'Group',mummy:'Mummy',insider:'Insider'};
      for(const [id,c] of Object.entries(phoneState.chats)){
        const btn=document.createElement('button');btn.type='button';btn.className='chat-tab'+(id===phoneState.activeChat?' selected':'');
        btn.textContent=c.avatar+' '+names[id]+(c.unread?' ('+c.unread+')':'');btn.setAttribute('aria-pressed',String(id===phoneState.activeChat));
        btn.onclick=()=>{phoneState.activeChat=id;renderPhoneUI();};tabsEl.appendChild(btn);
      }
      const pending=Boolean(phoneState.pending[phoneState.activeChat]);const blocked=campaign.offline||campaign.lowPhone;
      document.getElementById('phone-active-name').textContent=cur.name;
      document.getElementById('phone-active-sub').textContent=campaign.offline?'NO SIGNAL':campaign.lowPhone?'BATTERY EMPTY':pending?'typing…':'Available · fictional contact';
      document.getElementById('phone-active-avatar').textContent=cur.avatar;
      const msgEl=document.getElementById('phone-messages');msgEl.replaceChildren();
      for(const m of cur.messages){
        const wrap=document.createElement('div'),bubble=document.createElement('div'),sender=document.createElement('div'),body=document.createElement('div'),time=document.createElement('div');
        wrap.className='chat-message'+(m.fromMe?' sent':' received');
        bubble.className='chat-bubble';sender.className='chat-sender';sender.textContent=m.sender;
        body.className='chat-body';body.textContent=m.text;time.className='chat-time';time.textContent=m.time+(m.fromMe?'  ✓✓':'');
        if(!m.fromMe)bubble.append(sender);bubble.append(body,time);wrap.append(bubble);msgEl.append(wrap);
      }
      if(pending){const typing=document.createElement('div');typing.className='chat-typing';typing.textContent='● ● ●  typing…';msgEl.append(typing);}
      msgEl.scrollTop=msgEl.scrollHeight;
      const repEl=document.getElementById('phone-quick-replies');repEl.replaceChildren();
      for(const txt of cur.replies){
        const b=document.createElement('button');b.type='button';b.className='chat-quick';b.textContent=txt;b.disabled=pending||blocked;
        b.onclick=()=>sendPhoneMessage(phoneState.activeChat,txt);repEl.append(b);
      }
      document.getElementById('phone-send').disabled=pending||blocked;
      document.getElementById('phone-compose-input').disabled=blocked;
      const call=document.getElementById('btn-phone-call');call.classList.toggle('hidden',campaign.task?.kind!=='call');if(!callTimer)call.textContent='☎ CALL MUMMY';
    }
    function resetPhone() {
      clearTimeout(phoneToastTimer);document.getElementById('phone-toast').classList.add('hidden');
      for(const timer of Object.values(phoneState.pending))clearTimeout(timer);
      phoneState.epoch++;phoneState.pending={};phoneState.turns={};phoneState.activeChat='editor';
      phoneState.unreadTotal = 0; phoneState.eventsSent = {};
      document.getElementById('phone-compose-input').value='';
      Object.values(phoneState.chats).forEach(c => { c.messages = []; c.unread = 0; });
      pushPhoneMessage('editor', 'Chief News Editor', 'Mission '+(campaign.index+1)+': '+campaign.chapter.brief, true);
      pushPhoneMessage('insider', 'Unknown Insider 🕵️', 'TIP Amaan: Tap 📸 SNAP while facing Dostman to stun him into photo-posing for '+profile.stun+'s!', true);
      pushPhoneMessage('mummy', 'Mummy ❤️', 'Amaan beta, Canteen mein chai ₹10 ki hai, par Dostman se bach ke rehna! ☕', true);
      pushPhoneMessage('group', 'Cameraman Raju', 'Break sight, then hide inside ordinary cupboards or underneath tables. Keep that torch off!', true);
      pushPhoneMessage('group', 'Cameraman Raju', 'Security Room has live CCTV. Walk up to the monitors and press USE to find Dostman. Stay alert — the game does not pause!', true);
      pushPhoneMessage('insider','Unknown Insider 🕵️','Running echoes around corners. Walk if you want to stay unnoticed. Rooms have real doors which reduce noise.',true);
      updateMsgBadge();
    }

    // =========================================================================
    // 6. SCENE, WIDE & DENSE TORCH LIGHTING, MANSION & SCULPTED 3D RIGS
    // =========================================================================
    let scene, camera, renderer, hemiLight, torchSpot, torchCore, gltfLoader = null;
    const reporterBeamPoint=new THREE.Vector3();
    let cctvActive=false, cctvIndex=0, cctvCamera=null;
    let recLedMesh = null, clockPendulum = null;
    const pressGearWheels = [];

    const player = {
      x: 0, z: 0, y: 1.65, spawnX: 0, spawnZ: 0,
      yaw: 0, pitch: 0, stamina: 100, battery: 100,
      sprinting: false, exhausted: false, releasedRun: true,
      flashlightOn: true, cameraMode: '1p',
      flashCharges: 3, flashRechargeTimer: 0,
      isHidden: false, hiddenSpot: null, hiddenExit: null,
      inSafeRoom: false, currentRoomId: 'central',
      bobTime: 0, stepTimer: 0, wasMoving:false,
      photosSnapped: 0, elapsedTime: 0
    };

    const keys = {};
    const missionItems = [];
    const hideSpots = [];
    // Eight natural wall-backed locations. MAP and its old W markers remain unchanged
    // for mission navigation; actual furniture is placed independently.
    const CUPBOARD_LAYOUT = [
      [2,10,'W','walnut'], [2,23,'W','walnut'],
      [14,11,'S','walnut'], [11,30,'E','darkwood'],
      [17,30,'E','metal'], [24,1,'W','darkwood'],
      [28,20,'W','darkwood'], [36,16,'W','metal']
    ];
    let exitGate = null;
    let enemy = null;
    let footstepSerial=0,lastFootstep=null;

    const _tmpW = { x: 0, z: 0 };
    const _tmpG1 = { r: 0, c: 0 };
    const _tmpG2 = { r: 0, c: 0 };

    const PATROL_POINTS = [[18, 20], [13, 13], [7, 13], [3, 13], [7, 26], [3, 26], [5, 36], [17, 37], [19, 27], [27,37], [28,27], [27,13], [26,8], [26,3], [37,8], [37,20], [37,28], [29,20], [19, 13], [15, 3]];
    const SUBTITLES_PATROL = [
      "Amaan beta, aur koi sawaal?",
      "Chai thandi ho rahi hai Amaan!",
      "Dosto... camera idhar ghumaao!",
      "Sawaal poochna mehenga padega..."
    ];
    const SUBTITLES_SAFEROOM = [
      "Bahar aao Amaan, bas ek scripted sawaal!",
      "Safe room mein chhupna cheating hai Amaan!",
      "Dost, phir milenge!"
    ];
    const SUBTITLES_POSING = [
      "Amaan! Left profile se lo, best angle aayega! 📸",
      "Smile please! Thumbnail viral hona chahiye! ✨",
      "Camera dekha nahi ki pose ready! Namaste! 🙏"
    ];

    // DOM Cache
    const elContainer = document.getElementById('game-container');
    const elDisclaimer = document.getElementById('screen-disclaimer');
    const elMenu = document.getElementById('screen-menu');
    const elHud = document.getElementById('hud');
    const elPause = document.getElementById('screen-pause');
    const elPhone = document.getElementById('screen-phone');
    const elGameOver = document.getElementById('screen-gameover');
    const elVictory = document.getElementById('screen-victory');
    const elHowTo = document.getElementById('modal-howto');
    const elTimer = document.getElementById('hud-timer');
    const elChecklist = document.getElementById('hud-checklist');
    const elCompassArrow = document.getElementById('compass-arrow');
    const elCompassLabel = document.getElementById('compass-label');
    const elRoomName = document.getElementById('hud-room-name');
    const elStaminaBar = document.getElementById('hud-stamina-bar');
    const elStaminaPct = document.getElementById('hud-stamina-pct');
    const elStaminaLabel = document.getElementById('stamina-label');
    const elHiddenBadge = document.getElementById('hud-hidden-badge');
    const elSafeBanner = document.getElementById('safe-room-banner');
    const elPosingBanner = document.getElementById('posing-banner');
    const elPrompt = document.getElementById('interact-prompt');
    const elToast = document.getElementById('status-toast');
    const elDanger = document.getElementById('danger-vignette');
    const elSafeVignette = document.getElementById('safe-vignette');
    const elHideOverlay = document.getElementById('hide-overlay');
    const elCamFlash = document.getElementById('camera-flash-overlay');
    const elShutterFrame = document.getElementById('shutter-frame');
    const elJumpscare = document.getElementById('jumpscare-overlay');
    const elSubBox = document.getElementById('subtitle-box');
    const elSubText = document.getElementById('subtitle-text');
    const elSignalBars = document.getElementById('signal-bars').children;
    const elSignalStatus = document.getElementById('signal-status');
    const elTouchControls = document.getElementById('touch-controls');
    const elTouchUse = document.getElementById('touch-use');
    const elUseBtnLabel = document.getElementById('use-btn-label');
    const elTouchSnap = document.getElementById('touch-snap');
    const elTouchTorch = document.getElementById('touch-torch');
    const elTorchSub = document.getElementById('torch-btn-sub');
    const elTouchRun = document.getElementById('touch-run');
    const minimapCtx = document.getElementById('minimap').getContext('2d');
    const fullMapCtx = document.getElementById('full-map-canvas').getContext('2d');

    let toastTimer = null, subTimer = null;
    function showToast(msg) {
      elToast.textContent = msg; elToast.classList.remove('hidden');
      clearTimeout(toastTimer); toastTimer = setTimeout(() => elToast.classList.add('hidden'), 2400);
    }
    function showSubtitle(text,speaker='Dostman',duration=3.2) {
      document.getElementById('subtitle-speaker').textContent=speaker+': ';
      elSubText.textContent = text; elSubBox.classList.remove('hidden');
      clearTimeout(subTimer); subTimer = setTimeout(() => elSubBox.classList.add('hidden'), Math.max(1800,duration*1000));
    }
    function formatTime(s) {
      const m = Math.floor(s / 60), sec = Math.floor(s % 60), ms = Math.floor((s % 1) * 100);
      return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}:${String(ms).padStart(2, '0')}`;
    }

    function syncTouchUIButtons() {
      const show = touchUIEnabled && gameState === 'playing' && !cctvActive;
      elTouchControls.classList.toggle('hidden', !show);
      const label = touchUIEnabled ? '🕹️ Touch: ON' : '🕹️ Touch: OFF';
      document.getElementById('btn-menu-touch').textContent = label;
      document.getElementById('btn-pause-touch').textContent = label;
    }

    // =========================================================================
    // 7. SCULPTED NON-ROBLOX 3D AMAAN CHARACTER (Lathe + Capsule + Sphere)
    // =========================================================================
    class AmaanCharacter {
      constructor() {
        this.root = new THREE.Group();
        this.sculptedGroup = new THREE.Group();
        this.glbGroup = new THREE.Group();
        this.glbGroup.visible = false;
        this.root.add(this.sculptedGroup, this.glbGroup);
        this.hasGLB = false;
        this.useGLB = false;
        this.parts = null;
        this.camLed = null;
        this.animPhase = 0;
        this.animator = null;
        this.reporter = null;
      }
      init() {
        scene.add(this.root);
        this.buildSculptedRig();
      }
      buildSculptedRig() {
        this.sculptedGroup.clear();
        const jacketMat = new THREE.MeshPhongMaterial({ color: 0x1e3a5f, shininess: 22, specular: 0x222222 });
        const hoodieMat = new THREE.MeshPhongMaterial({ color: 0x27272a, shininess: 12 });
        const jeansMat = new THREE.MeshPhongMaterial({ color: 0x1f2937, shininess: 10 });
        const shoeMat = new THREE.MeshPhongMaterial({ color: 0xf8fafc, shininess: 28 });
        const skinMat = new THREE.MeshPhongMaterial({ color: 0xd9a17a, shininess: 18 });
        const hairMat = new THREE.MeshPhongMaterial({ color: 0x171717, shininess: 25 });
        const badgeMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
        const darkMat = new THREE.MeshPhongMaterial({ color: 0x18181b, shininess: 35 });

        // Tailored Bomber Jacket Torso via LatheGeometry
        const torsoPts = [
          new THREE.Vector2(0.01, 0.0),
          new THREE.Vector2(0.18, 0.02),
          new THREE.Vector2(0.21, 0.25),
          new THREE.Vector2(0.24, 0.50),
          new THREE.Vector2(0.17, 0.62),
          new THREE.Vector2(0.08, 0.65)
        ];
        const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 16), jacketMat);
        torso.scale.set(1.15, 1.0, 0.72);
        torso.position.y = 0.86;

        // Hoodie collar + headphones around neck
        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.035, 8, 16), hoodieMat);
        collar.rotation.x = Math.PI * 0.5; collar.position.y = 1.48;

        // Glowing PRESS · AMAAN Lanyard Badge
        const badge = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.02), badgeMat);
        badge.position.set(0.09, 1.24, 0.175);

        // Organic Sculpted Head & Swept Hair
        const headGroup = new THREE.Group(); headGroup.position.y = 1.64;
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.155, 16, 14), skinMat);
        head.scale.set(0.92, 1.08, 0.96);
        const hairTop = new THREE.Mesh(new THREE.SphereGeometry(0.162, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
        hairTop.position.set(0, 0.025, -0.015); hairTop.rotation.x = -0.15;
        const hairSweep = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.14, 6, 10), hairMat);
        hairSweep.rotation.z = Math.PI * 0.45; hairSweep.position.set(0.02, 0.14, 0.07);
        const eyeGeo = new THREE.SphereGeometry(0.018, 8, 8);
        const eyeL = new THREE.Mesh(eyeGeo, darkMat); eyeL.position.set(-0.055, 0.02, 0.135);
        const eyeR = eyeL.clone(); eyeR.position.x = 0.055;
        headGroup.add(head, hairTop, hairSweep, eyeL, eyeR);

        // Articulated Capsule Legs & Sneakers
        const makeLeg = (sx) => {
          const hip = new THREE.Group(); hip.position.set(sx * 0.12, 0.88, 0);
          const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.32, 6, 10), jeansMat); thigh.position.y = -0.22;
          const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.32, 6, 10), jeansMat); calf.position.y = -0.60;
          const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.12, 6, 10), shoeMat);
          shoe.rotation.x = Math.PI * 0.5; shoe.position.set(0, -0.82, 0.05);
          hip.add(thigh, calf, shoe);
          return hip;
        };
        const legL = makeLeg(-1), legR = makeLeg(1);

        // Articulated Capsule Arms + Handheld Camcorder/DSLR in Right Hand
        const makeArm = (sx, withCam) => {
          const sh = new THREE.Group(); sh.position.set(sx * 0.27, 1.40, 0);
          const shoulderBall = new THREE.Mesh(new THREE.SphereGeometry(0.082, 10, 10), jacketMat);
          const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.24, 6, 10), jacketMat); upper.position.y = -0.18;
          const forearm = new THREE.Group(); forearm.position.y = -0.34;
          const lower = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.22, 6, 10), jacketMat); lower.position.y = -0.15;
          const hand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), skinMat); hand.position.y = -0.30;
          forearm.add(lower, hand);
          if (withCam) {
            const camBody = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.22), darkMat); camBody.position.set(0, -0.30, 0.14);
            const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.08, 12), darkMat);
            lens.rotation.x = Math.PI * 0.5; lens.position.set(0, -0.30, 0.27);
            const led = new THREE.Mesh(new THREE.SphereGeometry(0.015, 6, 6), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
            led.position.set(0.045, -0.26, 0.25);
            this.camLed = led;
            forearm.add(camBody, lens, led);
            forearm.rotation.x = -0.75;
          }
          sh.add(shoulderBall, upper, forearm);
          return { sh, forearm };
        };
        const armL = makeArm(-1, false);
        const armR = makeArm(1, true);

        this.sculptedGroup.add(torso, collar, badge, headGroup, legL, legR, armL.sh, armR.sh);
        this.parts = { legL, legR, armL, armR, headGroup };
      }
      attachGLB(gltf, label) {
        const reporterStats=supportsReporter(gltf.scene)?replaceBakedCameraAndCurlHands(gltf.scene):null;
        const fitted = fitModel(gltf.scene, 1.75);
        if (this.animator) this.animator.dispose();
        this.glbGroup.clear();
        this.glbGroup.position.y = 0;
        this.glbGroup.add(fitted);
        this.animator = new CharacterAnimator(gltf.scene, gltf.animations);
        this.reporter=reporterStats?new AmaanReporter(gltf.scene,this.glbGroup,this.animator,reporterStats):null;
        this.detail?.dispose();this.detail=new CharacterDetail(gltf.scene);
        this.animator.play('Idle');
        this.hasGLB = true;
        this.useGLB = true;
        this.syncRigVisibility(label);
      }
      syncRigVisibility(label = 'GLB') {
        this.sculptedGroup.visible = !this.useGLB;
        this.glbGroup.visible = this.useGLB;
      }
      updateAnim(dt, moving, sprinting, now, actualSpeed=0) {
        if (this.camLed) this.camLed.visible = Math.floor(now / 450) % 2 === 0;
        if (this.useGLB && this.animator && this.animator.actions.size) {
          this.glbGroup.position.y = 0;
          const tired=gameState==='playing'&&player.exhausted;
          const state=moving?(sprinting?'Run':tired&&this.animator.find('RecoverWalk')?'RecoverWalk':'Walk'):tired&&this.animator.find('Recover')?'Recover':'Idle';
          if(this.reporter){
            const playing=gameState==='playing',look=playing?Math.atan2(Math.sin(player.yaw+Math.PI-this.root.rotation.y),Math.cos(player.yaw+Math.PI-this.root.rotation.y))*.65:0;
            this.reporter.tick(dt,state,actualSpeed,{tired,torch:playing&&player.flashlightOn&&!player.isHidden&&!cctvActive,look,pitch:playing?player.pitch*.24:0,expression:playing&&enemy?.state==='chase'?'fear':tired?'tired':sprinting?'effort':undefined,speech:voiceEngine.mouthAmount(now,'Amaan')});return;
          }
          this.animator.update(dt,state,moving?Math.max(.65,Math.min(1.55,actualSpeed/(sprinting?5.6:3.2))):1,{speed:actualSpeed,expression:gameState==='playing'&&enemy?.state==='chase'?'fear':tired?'tired':sprinting?'effort':undefined,lookYaw:gameState==='playing'?Math.atan2(Math.sin(player.yaw+Math.PI-this.root.rotation.y),Math.cos(player.yaw+Math.PI-this.root.rotation.y))*.65:0,lookPitch:gameState==='playing'?player.pitch*.24:0});
          this.animator.updateFace(dt,voiceEngine.mouthAmount(now,'Amaan'));
          return;
        }
        if (moving) {
          this.animPhase += dt * (sprinting ? 14 : 9);
          const bob = Math.abs(Math.sin(this.animPhase)) * (sprinting ? 0.065 : 0.035);
          this.sculptedGroup.position.y = bob;
          this.glbGroup.position.y = bob;
          if (this.parts) {
            const sw = Math.sin(this.animPhase) * (sprinting ? 0.68 : 0.42);
            this.parts.legL.rotation.x = sw; this.parts.legR.rotation.x = -sw;
            this.parts.armL.sh.rotation.x = -sw * 0.7;
            this.parts.armR.sh.rotation.x = -0.35 + sw * 0.2;
          }
        } else {
          this.sculptedGroup.position.y *= 0.85;
          this.glbGroup.position.y *= 0.85;
          if (this.parts) {
            this.parts.legL.rotation.x *= 0.85; this.parts.legR.rotation.x *= 0.85;
            this.parts.armL.sh.rotation.x *= 0.85;
          }
        }
      }
    }
    const amaanChar = new AmaanCharacter();

    async function initGLTFLoaders(report) {
      const progress={amaan:0,mitraman:0},status={amaan:'loading',mitraman:'loading'};
      const emit=()=>report(55+Math.floor((progress.amaan+progress.mitraman)*21), 'Character models · '+(status.amaan==='loading'?'Amaan loading':status.amaan==='ready'?'Amaan ready':'Amaan fallback')+' / '+(status.mitraman==='loading'?'Dostman loading':status.mitraman==='ready'?'Dostman ready':'Dostman fallback'));
      const timeout=(p,ms)=>new Promise(resolve=>{const id=setTimeout(()=>resolve(null),ms);p.then(v=>{clearTimeout(id);resolve(v);},()=>{clearTimeout(id);resolve(null);});});
      const mod=await timeout(import('three/addons/loaders/GLTFLoader.js'),12000);
      if(!mod?.GLTFLoader){progress.amaan=progress.mitraman=1;status.amaan=status.mitraman='fallback';emit();return status;}
      gltfLoader=new mod.GLTFLoader();
      const tryLoad=(url,name,ms)=>new Promise(resolve=>{
        let done=false,timer;
        const finish=value=>{if(done)return;done=true;clearTimeout(timer);resolve(value);};
        timer=setTimeout(()=>finish(null),ms);
        try{gltfLoader.load(url,g=>finish(g),e=>{
          if(done||!e.lengthComputable||!e.total)return;
          progress[name]=Math.max(progress[name],Math.min(.97,e.loaded/e.total));emit();
        },()=>finish(null));}catch(e){finish(null);}
      });
      const run=async(name,paths,attach)=>{
        let use=false;
        for(let i=0;i<paths.length&&!use;i++){
          const g=await tryLoad(paths[i],name,i===0?20000:3500);
          if(g)try{attach(g);use=true;}catch(e){console.warn('Character fallback',name,e);}
        }
        status[name]=use?'ready':'fallback';progress[name]=1;emit();
      };
      emit();
      await Promise.all([
        run('amaan',['./models/amaan.glb?v=2.7','./amaan_mann_ki_raat_lowpoly.glb','./models/amaan_mann_ki_raat_lowpoly.glb'],g=>amaanChar.attachGLB(g,'Mahal Reporter GLB')),
        run('mitraman',['./models/mitraman.glb?v=2.7','./mitraman.glb'],g=>attachMitramanGLB(g,'Royal Caricature GLB'))
      ]);
      return status;
    }

    function toggleCameraMode() {
      cancelCameraAction();amaanChar.reporter?.reset();
      player.cameraMode = player.cameraMode === '1p' ? '3p' : '1p';
      document.getElementById('btn-hud-cam').textContent = player.cameraMode.toUpperCase();
      document.getElementById('btn-pause-cam').textContent = `📷 View: ${player.cameraMode.toUpperCase()}`;
      sound.playClick();
    }

    // =========================================================================
    // 8. SCENE INIT, WIDE & DENSE TORCH, MANSION & SCULPTED 3D DOSTMAN
    // =========================================================================
    function initThree(report=null) {
      scene = new THREE.Scene();
      scene.background = new THREE.Color(0x0a0f1f);
      // Reduced fog density so Dostman & corridors are clearly visible in torchlight
      scene.fog = new THREE.FogExp2(0x0a0f1f, graphicsTier==='low'?.055:.048);

      camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, graphicsTier==='low'?44:isTouchCapable?46:56);
      camera.up.set(0, 1, 0);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(0, 0, 0, 'YXZ');
      scene.add(camera);

      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
      renderer.shadowMap.enabled = false;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = prefs.brightness/100;
      document.body.dataset.graphicsTier=graphicsTier;resizeRenderBuffer();
      elContainer.appendChild(renderer.domElement);

      // 1) Base HemisphereLight for dim silhouette navigation even with torch OFF
      hemiLight = new THREE.HemisphereLight(0x536aa6, 0x2b1d12, 0.72);
      scene.add(hemiLight);

      // Narrow torch with gentler falloff to protect highlights at talking distance.
      torchSpot = new THREE.SpotLight(0xfff1d0, 19, 29.5, 0.50, 0.70, 1.02);
      torchSpot.position.set(0.06, -0.06, 0);
      torchSpot.target.position.set(0, -0.08, -1);
      camera.add(torchSpot);
      camera.add(torchSpot.target);

      // 3) INNER DENSE CORE PointLight (offset 0.8 units in front of camera for rich near-field illumination)
      torchCore = new THREE.PointLight(0xffe9be, 1.15, 5, 1.7);
      torchCore.position.set(0, -0.05, -0.8);
      camera.add(torchCore);

      const phases=[
        [18,'Constructing the mansion',()=>buildInstancedMansion()],
        [32,'Preparing rooms and furnishings',()=>{buildDetailedRooms();dressPalace();}],
        [44,'Installing doors and security cameras',()=>{buildCupboards();buildRoomDoors();buildCCTV();sanitizeHideSpots();buildImmersionLightMap();partitionStaticScene(THREE,scene,[exitGate.door.parent,...missionItems.flatMap(t=>[t.mesh,t.support]),...roomDoors.flatMap(d=>d.leaves.map(l=>l.hinge)),recLedMesh,clockPendulum,...pressGearWheels]);}],
        [55,'Preparing missions and character rigs',()=>{buildCampaignStations();buildEnemyNavigation();buildMitraman();amaanChar.init();palaceNPCs=new PalaceNPCs({scene,roomBounds:ROOM_BOUNDS,gridToWorld,collidesWall,hasLOS});}]
      ];
      const finalize=()=>{
        drawMitramanFaceCanvas(document.getElementById('jumpscare-canvas'), true);
        window.addEventListener('resize', () => {
          camera.aspect = window.innerWidth / window.innerHeight;
          camera.updateProjectionMatrix();
          resizeRenderBuffer();applyControlLayout();
        });
      };
      // The synchronous route is reserved for no-renderer geometry/unit tests.
      if(!report){for(const p of phases)p[2]();finalize();return;}
      return (async()=>{
        for(const [done,label,build] of phases){
          report(null,label);await loadingFrame();build();report(done,label);await loadingFrame();
        }
        finalize();
        const models=await initGLTFLoaders(report);
        palaceFog.register(scene);palaceFog.setTier(graphicsTier);filterGameTextures();
        if(gltfLoader)void palaceNPCs.load(gltfLoader,model=>{palaceFog.register(model);filterGameTextures(model);});
        report(99,'Finalizing scenes');await loadingFrame();
        return models;
      })();
    }
    const loadingTips=[
      'Walk quietly. Dostman can hear running footsteps.',
      'Break line of sight before hiding under a table or inside a cupboard.',
      'Use the security cameras to spot Dostman from a distance.',
      'Save your SNAP charges for close encounters.',
      'The North Gate opens only in the final chapter.'
    ];
    let loadingPercent=0;
    function loadingFrame(){return new Promise(resolve=>{let fired=false;const finish=()=>{if(fired)return;fired=true;resolve();};requestAnimationFrame(()=>requestAnimationFrame(finish));setTimeout(finish,180);});}
    function reportLoading(percent,label){
      if(Number.isFinite(percent))loadingPercent=Math.max(loadingPercent,Math.min(100,percent));
      document.getElementById('loading-status').textContent=label;
      document.getElementById('loading-percent').textContent=loadingPercent+'%';
      document.getElementById('loading-fill').style.width=loadingPercent+'%';
      document.getElementById('loading-progress').setAttribute('aria-valuenow',String(loadingPercent));
      document.getElementById('loading-tip').textContent=loadingTips[Math.min(loadingTips.length-1,Math.floor(loadingPercent/21))];
    }
    async function bootGame(){
      if(bootReady)return;
      try{
        reportLoading(4,'Starting the 3D engine');await loadingFrame();
        syncTouchUIButtons();const result=await initThree(reportLoading);
        try{prepareCinematic();}catch(e){console.warn('Cinematic preload unavailable',e);}
        bootReady=true;
        reportLoading(100,result?.amaan==='fallback'||result?.mitraman==='fallback'?'Ready · fallback model active':'Ready');
        document.getElementById('loading-retry').classList.add('hidden');
        await loadingFrame();document.getElementById('screen-loading').classList.add('hidden');
        setScreen('disclaimer');animate();
      }catch(e){
        console.error('Game loading failed',e);
        reportLoading(null,'Unable to start 3D graphics. Reload and try again.');
        document.getElementById('loading-retry').classList.remove('hidden');
      }
    }


    // Fixed live cameras use the existing renderer and actual world state.
    function buildCCTV(){
      cctvCamera=new THREE.PerspectiveCamera(78,camera.aspect,.075,56);
      const shell=new THREE.MeshStandardMaterial({color:0x292e31,roughness:.7});
      const panel=new THREE.MeshStandardMaterial({color:0x8d9189,roughness:.65});
      const lens=new THREE.MeshStandardMaterial({color:0x203f47,roughness:.22,metalness:.6});
      const led=new THREE.MeshBasicMaterial({color:0x78ffb3});
      const box=new THREE.BoxGeometry(.30,.20,.43),glass=new THREE.CylinderGeometry(.095,.095,.07,12);
      const rod=new THREE.CylinderGeometry(.035,.035,.55,8),base=new THREE.BoxGeometry(.28,.09,.27);
      CCTV_FEEDS.forEach(([name,r,c,tr,tc],i)=>{
        const from=gridToWorld(r,c,{}),to=gridToWorld(tr,tc,{});
        const dx=to.x-from.x,dz=to.z-from.z,len=Math.hypot(dx,dz);
        const x=from.x-.78*dx/len,z=from.z-.78*dz/len;
        const group=new THREE.Group();group.position.set(x,3.55,z);
        group.rotation.y=Math.atan2(dx,dz);
        const housing=new THREE.Mesh(box,shell);group.add(housing);
        const face=new THREE.Mesh(new THREE.BoxGeometry(.26,.17,.045),panel);face.position.z=.23;group.add(face);
        const optic=new THREE.Mesh(glass,lens);optic.rotation.x=Math.PI/2;optic.position.z=.275;group.add(optic);
        const pilot=new THREE.Mesh(new THREE.SphereGeometry(.024,8,6),led);pilot.position.set(.10,.062,.265);group.add(pilot);
        const support=new THREE.Mesh(rod,shell);support.position.y=.35;group.add(support);
        const mount=new THREE.Mesh(base,panel);mount.position.y=.64;group.add(mount);
        if(name==='Royal courtyard'){
          // Exterior camera on a tall post rather than a floating ceiling bracket.
          const post=new THREE.Mesh(new THREE.CylinderGeometry(.06,.085,3.55,10),shell);
          post.position.set(0,-1.775,-.36);group.add(post);
          const bracket=new THREE.Mesh(new THREE.BoxGeometry(.09,.09,.42),shell);
          bracket.position.set(0,0,-.23);group.add(bracket);
          support.visible=false;mount.visible=false;
        }
        scene.add(group);
      });
      const select=document.getElementById('cctv-select');
      CCTV_FEEDS.forEach(([name],i)=>{
        const opt=document.createElement('option');opt.value=String(i);
        opt.textContent=String(i+1).padStart(2,'0')+' · '+name;select.appendChild(opt);
      });
      select.addEventListener('change',()=>selectCCTV(Number(select.value)));
      document.getElementById('cctv-prev').addEventListener('click',()=>selectCCTV(cctvIndex-1));
      document.getElementById('cctv-next').addEventListener('click',()=>selectCCTV(cctvIndex+1));
      document.getElementById('cctv-close').addEventListener('click',()=>closeCCTV(true));
    }
    function selectCCTV(index){
      cctvIndex=(index+CCTV_FEEDS.length)%CCTV_FEEDS.length;
      const [name,r,c,tr,tc]=CCTV_FEEDS[cctvIndex],from=gridToWorld(r,c,{}),to=gridToWorld(tr,tc,{});
      const dx=to.x-from.x,dz=to.z-from.z,len=Math.hypot(dx,dz);
      // Lens lies in front of its own housing, with no view through walls.
      cctvCamera.position.set(from.x-.42*dx/len,3.53,from.z-.42*dz/len);
      // Aim toward the first half of each area to keep feet and nearby people in view.
      const range=Math.min(12,len);
      cctvCamera.lookAt(from.x+range*dx/len,1.05,from.z+range*dz/len);
      document.getElementById('cctv-name').textContent=name.toUpperCase();
      document.getElementById('cctv-count').textContent='CAM '+String(cctvIndex+1).padStart(2,'0')+' / '+CCTV_FEEDS.length;
      document.getElementById('cctv-select').value=String(cctvIndex);
      sound.playClick();
    }
    function canUseCCTV(){
      if((typeof campaign!=='undefined'&&campaign.blackout)||player.isHidden)return false;
      const g=worldToGrid(player.x,player.z,{});
      if(!['security','annex'].includes(getRoomByCell(g.r,g.c).id))return false;
      return CCTV_CONSOLES.some(([r,c])=>{
        const w=gridToWorld(r,c,{});
        return Math.hypot(player.x-w.x,player.z-w.z)<2.3&&hasLOS(player.x,player.z,w.x,w.z);
      });
    }
    function clearMovement(){
      for(const key of Object.keys(keys))keys[key]=false;
      releaseJoystick();touchRunning=false;lookTouchId=null;mouseDown=false;
      player.sprinting=false;player.releasedRun=true;
    }
    function openCCTV(){
      if(gameState!=='playing'||!canUseCCTV()||cctvActive)return;
      cctvActive=true;clearMovement();selectCCTV(cctvIndex);
      triggerPhoneEvent('first_cctv','editor','Chief News Editor','Nice! Monitor the live cameras, then leave the desk before Dostman comes around.');
      document.body.classList.add('cctv-active');
      document.getElementById('screen-cctv').classList.remove('hidden');
      if(document.pointerLockElement)document.exitPointerLock();
      syncTouchUIButtons();
    }
    function closeCCTV(relock=false){
      if(!cctvActive)return;
      cctvActive=false;clearMovement();
      document.body.classList.remove('cctv-active');
      document.getElementById('screen-cctv').classList.add('hidden');
      syncTouchUIButtons();
      if(relock&&gameState==='playing')requestLock();
    }
    function drawCCTV(now=0){
      const aspect=camera.aspect;
      // Vertical phones get a wider vertical FOV; landscape retains a wide monitor view.
      const fov=aspect<1?Math.min(103,2*Math.atan(Math.tan(35*Math.PI/180)/aspect)*180/Math.PI):78;
      if(cctvCamera.aspect!==aspect||cctvCamera.fov!==fov){cctvCamera.aspect=aspect;cctvCamera.fov=fov;cctvCamera.updateProjectionMatrix();}
      const old=hemiLight.intensity,sky=hemiLight.color.getHex(),ground=hemiLight.groundColor.getHex(),fogDensity=scene.fog.density;
      scene.fog.density=.034;
      // Low-light sensor exposure is render-only. It never changes the player's torch.
      hemiLight.intensity=1.55;hemiLight.color.setHex(0xb4c9d0);hemiLight.groundColor.setHex(0x6b7777);
      try{renderPalace(cctvCamera,now,true);}finally{hemiLight.intensity=old;hemiLight.color.setHex(sky);hemiLight.groundColor.setHex(ground);scene.fog.density=fogDensity;}
      document.getElementById('cctv-time').textContent=formatTime(player.elapsedTime);

    }

    // RAAZ MAHAL — palace restoration pass. Geometry is built once and
    // instanced by room and material; only two reusable practical lights run at once.
    const palaceObstacles = new Map();
    const palaceFixtures = [];
    let palaceLights = [];
    const palaceTheme = {
      central:['#4b4140','#24262b','marble',0x8b6438],
      library:['#674533','#35251f','wood',0x875c32],
      press:['#434b56','#1e2935','marble',0x536a83],
      canteen:['#646e6b','#343b39','check',0x36867e],
      print:['#484e48','#252b29','industrial',0x556a5b],
      bedroom:['#67413a','#38272b','wood',0x985846],
      office:['#554034','#302923','wood',0x977044],
      theater:['#572b39','#241c29','wood',0x8c3445],
      kitchen:['#626762','#303e3b','check',0x5e9d94],
      storage:['#5b5145','#2c2926','industrial',0x776747],
      generator:['#5c5948','#2b2e2b','industrial',0x9e8043],
      security:['#3a4654','#242b35','industrial',0x577e9b],
      courtyard:['#52604b','#333d36','pavers',0x647851],
      safe_chai:['#39634d','#173426','wood',0x4eaa78],
      safe_nocam:['#35594e','#19352f','check',0x59b99c],
      lounge:['#604553','#32262e','wood',0xa57b70],
      archive:['#5c5348','#2d2925','wood',0x987e58],
      workshop:['#546862','#292f30','industrial',0x74877a],
      annex:['#4f5e70','#272e38','industrial',0x6c86a6]
    };
    // Original procedural PBR surface library. Maps are linear data, not sRGB
    // color textures. Each surface family shares its normal and packed R/M map.
    const palacePBRMaps=new Map();
    const palacePBRMaterials=[];
    let palaceReflection=null;
    const palacePBRProfiles={
      wall:      {rough:.80,metal:0,scale:.82,packedMetal:true,size:256,reflect:.08},
      marble:    {rough:.48,metal:0,scale:.46,reflect:.12},
      wood:      {rough:.62,metal:0,scale:.68},
      check:     {rough:.46,metal:0,scale:.55,reflect:.10},
      industrial:{rough:.73,metal:.14,scale:.68,packedMetal:true,reflect:.14},
      pavers:    {rough:.86,metal:0,scale:.90},
      carpet:    {rough:.94,metal:0,scale:.52},
      door:      {rough:.60,metal:0,scale:.72,size:256},
      walnut:    {rough:.60,metal:0,scale:.68},
      cloth:     {rough:.94,metal:0,scale:.44},
      metal:     {rough:.46,metal:.72,scale:.30,reflect:.32},
      painted:   {rough:.70,metal:.18,scale:.28,reflect:.12},
      ceramic:   {rough:.38,metal:0,scale:.10,reflect:.12},
      matte:     {rough:.84,metal:0},
      paper:     {rough:.96,metal:0},
      ceiling:   {rough:.94,metal:0},
      plaster:   {rough:.88,metal:0,scale:.46}
    };
    const clampPBR=(v,lo=0,hi=1)=>Math.max(lo,Math.min(hi,v));
    // Periodic integer-frequency noise avoids obvious seams at the UV boundary.
    function pbrGrain(u,v){
      return .48*Math.sin(2*Math.PI*(19*u+11*v))+.30*Math.sin(2*Math.PI*(37*u-23*v))+.22*Math.sin(2*Math.PI*(61*u+43*v));
    }
    function pbrGroove(t,count,halfWidth){
      const f=t*count-Math.floor(t*count);
      return 1-clampPBR(Math.min(f,1-f)/halfWidth);
    }
    function pbrRectRim(x,y,l,t,w,h,thick){
      if(x<l-thick||x>l+w+thick||y<t-thick||y>t+h+thick)return 0;
      const distance=Math.min(Math.abs(x-l),Math.abs(x-l-w),Math.abs(y-t),Math.abs(y-t-h));
      return 1-clampPBR(distance/thick);
    }
    function palaceSurfaceSample(kind,u,v){
      // Canvas albedo is top-down; DataTexture is uploaded bottom-up.
      const y=1-v,n=pbrGrain(u,y),tau=2*Math.PI;
      let height=.006*n,rough=.8,metal=0;
      if(kind==='wall'){
        const yy=y*512,xx=u*512;
        if(yy>=296){
          const seam=pbrGroove(u,8,.057),x=xx%64;
          const panel=pbrRectRim(x,yy,12,314,44,168,2.8);
          const inset=pbrRectRim(x,yy,16,318,36,160,2.2);
          height=.018*Math.sin(tau*(67*u+.10*Math.sin(tau*3*y)))+.004*n-.055*seam+.040*panel-.020*inset;
          rough=.59+.09*n;
        }else{
          height=.007*n+.005*Math.sin(tau*(9*u+5*y));
          rough=.86+.06*n;
        }
        if((yy>=24&&yy<30)||(yy>=286&&yy<296)){
          height=.025+.004*n;rough=.38+.06*n;metal=.58;
        }
        if(yy<24||yy>492){height=.016+.004*n;rough=.7;}
      }else if(kind==='wood'){
        // Existing boards: 32px courses with staggered 128px end joins.
        const row=Math.floor(y*8);
        const seam=Math.max(pbrGroove(y,8,.045),pbrGroove(u+(row%2?.25:0),2,.018));
        const grain=Math.sin(tau*(62*y+.55*Math.sin(tau*3*u)))+.3*Math.sin(tau*(91*y+2*u));
        height=.008*grain+.003*n-.055*seam;rough=.56+.18*seam+.06*n;
      }else if(kind==='marble'||kind==='check'||kind==='pavers'||kind==='industrial'){
        const tiles=kind==='industrial'?2:4;
        const groove=Math.max(pbrGroove(u,tiles,.038),pbrGroove(y,tiles,.038));
        const veins=Math.sin(tau*(5*u+7*y+.9*Math.sin(tau*(2*u-y))));
        if(kind==='marble'){height=.003*n+.003*veins-.047*groove;rough=.43+.10*Math.abs(veins)+.35*groove+.035*n;}
        if(kind==='check'){height=.004*n-.052*groove;rough=.40+.38*groove+.045*n;}
        if(kind==='pavers'){height=.015*n+.008*veins-.065*groove;rough=.83+.11*groove+.045*n;}
        if(kind==='industrial'){height=.012*n-.045*groove;rough=.72+.15*groove+.08*n;metal=.20*(1-groove);}
      }else if(kind==='door'){
        const xx=u*256,yy=y*640;
        const rim=Math.max(...[[31,35,194,250],[31,307,194,128],[31,457,194,148]].map(([l,t,w,h])=>pbrRectRim(xx,yy,l,t,w,h,4)));
        const inset=Math.max(...[[44,48,168,224],[44,320,168,102],[44,470,168,122]].map(([l,t,w,h])=>pbrRectRim(xx,yy,l,t,w,h,3)));
        height=.008*Math.sin(tau*(67*u+.12*Math.sin(tau*y*2)))+.004*n+.036*rim-.028*inset;
        rough=.54+.12*Math.abs(n)+.12*rim;
      }else if(kind==='walnut'){
        height=.012*Math.sin(tau*(37*u+.33*Math.sin(tau*2*y)))+.006*Math.sin(tau*(61*u+3*y))+.002*n;
        rough=.57+.09*n;
      }else if(kind==='carpet'||kind==='cloth'){
        const threads=Math.sin(tau*42*u)*Math.sin(tau*42*y);
        height=.011*threads+.003*n;rough=.91+.055*threads+.025*n;
      }else if(kind==='metal'||kind==='painted'){
        const brush=Math.sin(tau*(57*y+2*u))*.6+.4*n;
        height=.0035*brush;rough=(kind==='metal'?.43:.68)+.12*brush;metal=kind==='metal'?.72:.18;
      }else if(kind==='plaster'){
        height=.009*n+.005*Math.sin(tau*(9*u+7*y));rough=.87+.07*n;
      }else if(kind==='ceramic'){
        height=.0015*n;rough=.35+.055*n;
      }
      return [height,clampPBR(rough,.20,.99),clampPBR(metal)];
    }
    function palaceDataTexture(data,width,height){
      const tex=new THREE.DataTexture(data,width,height,THREE.RGBAFormat,THREE.UnsignedByteType);
      tex.colorSpace=THREE.NoColorSpace;tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
      tex.magFilter=THREE.LinearFilter;tex.minFilter=THREE.LinearMipmapLinearFilter;
      tex.generateMipmaps=true;tex.flipY=false;tex.needsUpdate=true;
      return tex;
    }
    function palaceSurfaceMaps(kind){
      if(palacePBRMaps.has(kind))return palacePBRMaps.get(kind);
      const profile=palacePBRProfiles[kind],size=profile.size||128;
      const heightField=new Float32Array(size*size),packed=new Uint8Array(size*size*4),normal=new Uint8Array(size*size*4);
      for(let y=0;y<size;y++)for(let x=0;x<size;x++){
        const i=y*size+x,[height,rough,metal]=palaceSurfaceSample(kind,(x+.5)/size,(y+.5)/size);
        heightField[i]=height;
        // Three.js reads roughness from G, metalness from B. R is unused.
        packed[i*4]=255;packed[i*4+1]=Math.round(rough*255);packed[i*4+2]=Math.round(metal*255);packed[i*4+3]=255;
      }
      for(let y=0;y<size;y++)for(let x=0;x<size;x++){
        const i=y*size+x;
        const dx=(heightField[y*size+(x+1)%size]-heightField[y*size+(x+size-1)%size])*3.5;
        const dy=(heightField[((y+1)%size)*size+x]-heightField[((y+size-1)%size)*size+x])*3.5;
        const len=Math.hypot(dx,dy,1);
        normal[i*4]=Math.round((.5-.5*dx/len)*255);
        normal[i*4+1]=Math.round((.5-.5*dy/len)*255);
        normal[i*4+2]=Math.round((.5+.5/len)*255);normal[i*4+3]=255;
      }
      const result={normal:palaceDataTexture(normal,size,size),packed:palaceDataTexture(packed,size,size)};
      palacePBRMaps.set(kind,result);return result;
    }
    // Low-intensity procedural reflection for polished surfaces only; never
    // change scene.environment (which would relight the existing character models).
    function palaceReflectionMap(){
      if(palaceReflection)return palaceReflection;
      const w=128,h=64,data=new Uint8Array(w*h*4);
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const u=(x+.5)/w,v=(y+.5)/h,top=Math.pow(Math.max(0,Math.sin(Math.PI*v)),2);
        const warm=Math.pow(Math.max(0,Math.cos(2*Math.PI*(u-.20))),18)*top;
        const cool=Math.pow(Math.max(0,Math.cos(2*Math.PI*(u-.72))),22)*top;
        const i=(y*w+x)*4;
        data[i]=Math.round(14+60*warm+22*cool);data[i+1]=Math.round(13+46*warm+33*cool);
        data[i+2]=Math.round(15+28*warm+48*cool);data[i+3]=255;
      }
      const t=new THREE.DataTexture(data,w,h,THREE.RGBAFormat,THREE.UnsignedByteType);
      t.colorSpace=THREE.NoColorSpace;t.mapping=THREE.EquirectangularReflectionMapping;
      t.wrapS=THREE.RepeatWrapping;t.wrapT=THREE.ClampToEdgeWrapping;
      t.minFilter=t.magFilter=THREE.LinearFilter;t.needsUpdate=true;
      palaceReflection=t;return t;
    }
    function applyPalacePBRMaterial(entry,quality){
      const {mat,kind,profile}=entry,detail=quality!=='low'&&profile.scale>0;
      const maps=detail?palaceSurfaceMaps(kind):null;
      const reflection=quality!=='low'&&profile.reflect?palaceReflectionMap():null;
      mat.normalMap=maps?.normal||null;mat.roughnessMap=maps?.packed||null;
      mat.metalnessMap=maps&&profile.packedMetal?maps.packed:null;
      mat.roughness=maps?1:profile.rough;mat.metalness=mat.metalnessMap?1:profile.metal;
      const strength=(profile.scale||0)*(quality==='high'?1.18:.78);
      mat.normalScale=new THREE.Vector2(strength,strength);
      mat.envMap=reflection;mat.envMapIntensity=reflection?profile.reflect*(quality==='high'?1.12:1):0;
      mat.needsUpdate=true;
    }
    function makePalacePBR(kind,options={}){
      const profile=palacePBRProfiles[kind]||palacePBRProfiles.matte;
      const mat=new THREE.MeshStandardMaterial({roughness:profile.rough,metalness:profile.metal,...options});
      const entry={mat,kind,profile};palacePBRMaterials.push(entry);
      applyPalacePBRMaterial(entry,typeof graphicsTier!=='undefined'?graphicsTier:typeof prefs==='undefined'?'medium':prefs.graphics);
      return mat;
    }
    function applyPalacePBRQuality(quality){
      for(const entry of palacePBRMaterials)applyPalacePBRMaterial(entry,quality);
    }
    function palaceFloorTexture(id) {
      const [light,dark,kind]=palaceTheme[id];
      const cvs=document.createElement('canvas'); cvs.width=cvs.height=256;
      const g=cvs.getContext('2d'); let seed=8419+id.length*257;
      const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
      g.fillStyle=dark;g.fillRect(0,0,256,256);
      if(kind==='wood'){
        for(let y=0;y<256;y+=32){
          const offset=(y%64)?64:0;
          for(let x=-offset;x<256;x+=128){
            g.fillStyle=light;g.fillRect(x+1,y+1,126,30);
            g.fillStyle='rgba(0,0,0,'+(0.05+rand()*0.2)+')';g.fillRect(x+1,y+1,126,30);
            for(let k=0;k<20;k++){
              g.strokeStyle=k%2?'rgba(10,3,0,.12)':'rgba(255,220,170,.07)';
              g.beginPath();let yy=y+3+rand()*26;g.moveTo(x+2,yy);g.bezierCurveTo(x+42,yy+rand()*4,x+90,yy-rand()*4,x+126,yy);g.stroke();
            }
          }
        }
      } else {
        const tile=kind==='industrial'?128:64;
        for(let y=0;y<256;y+=tile)for(let x=0;x<256;x+=tile){
          g.fillStyle=kind==='check'&&((x/tile+y/tile)%2)?dark:light;
          g.fillRect(x+1,y+1,tile-2,tile-2);
          const v=rand();g.fillStyle='rgba(0,0,0,'+(v*.15)+')';g.fillRect(x+1,y+1,tile-2,tile-2);
          g.strokeStyle='rgba(255,255,255,.13)';g.strokeRect(x+2,y+2,tile-4,tile-4);
          if(kind==='marble'||kind==='pavers'){
            for(let j=0;j<7;j++){g.strokeStyle='rgba(228,219,199,'+(0.02+rand()*.09)+')';g.beginPath();g.moveTo(x+rand()*tile,y+2);g.bezierCurveTo(x+rand()*tile,y+tile*.35,x+rand()*tile,y+tile*.8,x+rand()*tile,y+tile-2);g.stroke();}
          }
          if(kind==='industrial'){g.fillStyle='#202222';for(const dx of [5,tile-5])for(const dy of [5,tile-5]){g.beginPath();g.arc(x+dx,y+dy,1.4,0,Math.PI*2);g.fill();}}
        }
      }
      for(let n=0;n<2300;n++){g.fillStyle=n%2?'rgba(9,10,12,.12)':'rgba(255,237,204,.055)';g.fillRect(rand()*256,rand()*256,1+rand()*3,1);}
      const t=new THREE.CanvasTexture(cvs);t.colorSpace=THREE.SRGBColorSpace;return t;
    }
    function palaceRugTexture(base, edge) {
      const c=document.createElement('canvas'); c.width=512;c.height=256;const g=c.getContext('2d');
      g.fillStyle=base;g.fillRect(0,0,512,256);
      g.strokeStyle=edge;for(const pad of [7,15,30]){g.lineWidth=pad===15?6:2;g.strokeRect(pad,pad,512-pad*2,256-pad*2);}
      for(let x=50;x<500;x+=46){for(let y=49;y<240;y+=40){
        g.globalAlpha=.28;g.fillStyle=edge;g.beginPath();g.moveTo(x,y-12);g.lineTo(x+12,y);g.lineTo(x,y+12);g.lineTo(x-12,y);g.closePath();g.fill();
      }}
      g.globalAlpha=1;g.strokeStyle=edge;g.lineWidth=4;g.beginPath();g.ellipse(256,128,63,40,0,0,6.283);g.stroke();
      g.fillStyle=edge;g.beginPath();g.moveTo(256,98);g.lineTo(287,128);g.lineTo(256,158);g.lineTo(225,128);g.closePath();g.fill();
      for(let n=0;n<5000;n++){g.fillStyle=n%2?'rgba(0,0,0,.13)':'rgba(255,255,255,.04)';g.fillRect((n*73)%512,(n*37)%256,2,1);}
      const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t;
    }
    function addPalaceObstacle(x,z,w,d) {
      const o={x0:x-w/2,x1:x+w/2,z0:z-d/2,z1:z+d/2};
      const a=worldToGrid(o.x0,o.z0,{}),b=worldToGrid(o.x1,o.z1,{});
      for(let r=a.r;r<=b.r;r++)for(let c=a.c;c<=b.c;c++){
        const key=r*COLS+c;if(!palaceObstacles.has(key))palaceObstacles.set(key,[]);
        palaceObstacles.get(key).push(o);
      }
    }
    // One shared 256x256 linear illumination atlas, built once using lamp
    // positions and wall visibility. It is a diffuse approximation, not a
    // full shadow baker. All graphics tiers sample the same tiny texture.
    const palaceBakedEnabled={value:1};
    let palaceBakedMap=null;
    function buildImmersionLightMap(){
      const size=256,span=COLS*TILE,half=span*.5,step=span/size;
      const pixels=new Uint8Array(size*size*4);
      for(let i=3;i<pixels.length;i+=4)pixels[i]=255;
      for(const f of palaceFixtures){
        const radius=f.room==='central'?6.7:7.8;
        const lx=Math.max(0,Math.floor((f.x-radius+half)/step)),rx=Math.min(size-1,Math.ceil((f.x+radius+half)/step));
        const lz=Math.max(0,Math.floor((f.z-radius+half)/step)),rz=Math.min(size-1,Math.ceil((f.z+radius+half)/step));
        for(let j=lz;j<=rz;j++)for(let i=lx;i<=rx;i++){
          const x=(i+.5)*step-half,z=(j+.5)*step-half,d2=(x-f.x)**2+(z-f.z)**2;
          if(d2>=radius*radius||!hasLOS(x,z,f.x,f.z))continue;
          const r=worldToGrid(x,z,{});
          if(isWall(r.r,r.c))continue;
          const v=Math.pow(1-d2/(radius*radius),2.6)*Math.min(1,f.power/15);
          const k=(j*size+i)*4;
          pixels[k]=Math.max(pixels[k],Math.round(255*v));
        }
      }
      palaceBakedMap=new THREE.DataTexture(pixels,size,size,THREE.RGBAFormat,THREE.UnsignedByteType);
      palaceBakedMap.magFilter=THREE.LinearFilter;palaceBakedMap.minFilter=THREE.LinearFilter;
      palaceBakedMap.generateMipmaps=false;palaceBakedMap.needsUpdate=true;
      const mapUniform={value:palaceBakedMap};
      for(const {mat} of palacePBRMaterials){
        const oldCompile=mat.onBeforeCompile;
        mat.onBeforeCompile=function(shader,renderer){
          oldCompile.call(this,shader,renderer);
          shader.uniforms.palaceBakedMap=mapUniform;shader.uniforms.palaceBakedEnabled=palaceBakedEnabled;
          shader.vertexShader=shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPalaceBakeXZ;')
            .replace('#include <project_vertex>', `#include <project_vertex>
            vec4 bakePosition=vec4(transformed,1.0);
            #ifdef USE_INSTANCING
             bakePosition=instanceMatrix*bakePosition;
            #endif
            vPalaceBakeXZ=(modelMatrix*bakePosition).xz;`);
          shader.fragmentShader=shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vPalaceBakeXZ;\nuniform sampler2D palaceBakedMap;\nuniform float palaceBakedEnabled;')
            .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
             vec2 bakeUV=(vPalaceBakeXZ+vec2(${half.toFixed(1)}))/${span.toFixed(1)};
             float bakedPool=texture2D(palaceBakedMap,bakeUV).r*palaceBakedEnabled;
             reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(0.72,0.49,0.27)*bakedPool*(1.0-metalnessFactor);`);
        };
        mat.customProgramCacheKey=()=> 'dkr-baked-palace-v02';mat.needsUpdate=true;
      }
      return palaceBakedMap;
    }

    let lastLightKey="",lastLightTime=-Infinity;
    function updatePalaceLights(now) {
      const dark=campaign.blackout&&['playing','phone','paused'].includes(gameState);
      const lightKey=gameState+'|'+dark+'|'+(cctvActive?cctvIndex:'player');
      if(lightKey===lastLightKey&&now-lastLightTime<100)return;
      lastLightKey=lightKey;lastLightTime=now;
      const ambientDim=gameState==='playing'&&player.elapsedTime<ambientDimUntil&&!player.inSafeRoom ? .78 : 1;
      const immersive=gameState==='playing'&&!cctvActive;
      hemiLight.intensity=dark?.032:(immersive?(player.inSafeRoom?.23:.13):.72)*ambientDim;
      palaceBakedEnabled.value=dark?0:immersive?ambientDim:.45;
      if(dark){palaceLights.forEach(l=>l.intensity=0);return;}
      // Reuse a pair of lights to avoid a room-by-room point-light shader cost.
      const px=cctvActive?cctvCamera.position.x:gameState==='playing'?player.x:camera.position.x,pz=cctvActive?cctvCamera.position.z:gameState==='playing'?player.z:camera.position.z;
      const here=getRoomByCell(Math.floor(pz/TILE+ROWS*.5),Math.floor(px/TILE+COLS*.5)).id;
      let best=null,second=null,d1=Infinity,d2=Infinity;
      for(const f of palaceFixtures){
        const d=(f.x-px)**2+(f.z-pz)**2;
        if(d>225 || (gameState==='playing' && f.room!==here && d>36) || !hasLOS(px,pz,f.x,f.z))continue;
        if(d<d1){second=best;d2=d1;best=f;d1=d;}else if(d<d2){second=f;d2=d;}
      }
      [best,second].forEach((f,i)=>{
        const l=palaceLights[i];if(!l)return;
        if(!f){l.intensity=0;return;}
        l.position.set(f.x,f.y,f.z);l.color.setHex(f.color);
        l.intensity=f.power*(immersive?.87:1.3)*ambientDim*(i?.80:1)*(f.flicker?(0.89+Math.sin(now*.013+f.x)*.11):1);
      });
    }
    function dressPalace() {
      const C={wood:0x493023, trim:0x241b1c, cream:0xb9a98d, brass:0xa67d42, red:0x6e2837,
        blue:0x3a4c61, green:0x386050, gray:0x454a50, steel:0x7b8385, paper:0xcabda4, black:0x171c20, white:0xc8c3ae,
        leaf:0x405c3a, warm:0xffcf80, cyan:0x76d8ef, amber:0xf4a646, greenGlow:0x75e6ad};
      const geos={box:new THREE.BoxGeometry(1,1,1),cyl:new THREE.CylinderGeometry(.5,.5,1,12),
        ball:new THREE.SphereGeometry(.5,9,7),ring:new THREE.TorusGeometry(.42,.065,5,14)};
      const materials={
        matte:makePalacePBR('matte',{color:0xffffff}),
        timber:makePalacePBR('walnut',{color:0xffffff}),
        plaster:makePalacePBR('plaster',{color:0xffffff}),
        cloth:makePalacePBR('cloth',{color:0xffffff}),
        metal:makePalacePBR('metal',{color:0xffffff}),
        glow:new THREE.MeshBasicMaterial({color:0xffffff})
      };
      const batches=new Map();let groupId='central';const dummy=new THREE.Object3D(),col=new THREE.Color();
      function piece(shape,x,y,z,w,h,d,color,kind='matte',yaw=0,rx=0,rz=0){
        if(kind==='matte'&&color===C.wood)kind='timber';
        const sector=groupId==='central'?'|'+Math.floor(x/24)+','+Math.floor(z/24):'';
        const key=groupId+'|'+shape+'|'+kind+sector;
        if(!batches.has(key))batches.set(key,{shape,kind,parts:[]});
        batches.get(key).parts.push({x,y,z,w,h,d,color,yaw,rx,rz});
      }
      const p=(r,c)=>gridToWorld(r,c,{x:0,z:0});
      const dirs={N:[-1,0,0],E:[0,1,-Math.PI/2],S:[1,0,Math.PI],W:[0,-1,Math.PI/2]};
      function face(r,c,dir,fn,allowMarker=false){
        const [dr,dc,a]=dirs[dir];if(isWall(r,c)||!isWall(r+dr,c+dc)||(!allowMarker&&('WPME'.includes(MAP[r][c])||CUPBOARD_LAYOUT.some(([rr,cc,d])=>rr===r&&cc===c&&d===dir))))return false;
        const q=p(r,c),ox=q.x+dc*1.98,oz=q.z+dr*1.98,cs=Math.cos(a),sn=Math.sin(a);
        const convert=(x,z)=>[ox+x*cs+z*sn,oz-x*sn+z*cs];
        const f={
          b:(x,y,z,w,h,d,color,kind='matte')=>{const [xx,zz]=convert(x,z);piece('box',xx,y,zz,w,h,d,color,kind,a);},
          tube:(x,y,z,w,h,d,color,kind='matte')=>{const [xx,zz]=convert(x,z);piece('cyl',xx,y,zz,w,h,d,color,kind,a);},
          ball:(x,y,z,w,h,d,color,kind='matte')=>{const [xx,zz]=convert(x,z);piece('ball',xx,y,zz,w,h,d,color,kind,a);},
          tex:(x,y,z,w,h,texture)=>{const [xx,zz]=convert(x,z);const mesh=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshPhongMaterial({map:texture,shininess:12,side:THREE.DoubleSide}));mesh.position.set(xx,y,zz);mesh.rotation.y=a;scene.add(mesh);},
          block:(x,z,w,d)=>{const [xx,zz]=convert(x,z);addPalaceObstacle(xx,zz,Math.abs(cs)*w+Math.abs(sn)*d,Math.abs(sn)*w+Math.abs(cs)*d);},
          lamp:(x,y,z,color,power=11,flicker=false)=>{const [xx,zz]=convert(x,z);palaceFixtures.push({x:xx,y,z:zz,color,power,flicker,room:groupId});}
        };fn(f);return true;
      }
      function lamp(f,light=C.warm,power=12){
        f.b(0,2.72,.1,.22,.65,.12,C.brass,'metal');f.b(0,2.6,.28,.32,.09,.48,C.brass,'metal');
        f.tube(0,2.8,.46,.48,.36,.48,C.cream);f.ball(0,2.63,.46,.24,.19,.24,light,'glow');
        f.lamp(0,2.59,.69,light,power);
      }
      function desk(f,color=C.wood){
        f.b(0,.86,.65,3.1,.13,1.18,color);f.b(0,.48,.26,2.95,.64,.30,color);
        for(const x of [-1.36,1.36])f.b(x,.43,1.13,.15,.8,.15,C.trim);
        f.b(0,.66,.87,1.1,.24,.62,color);f.b(0,.66,1.195,.42,.06,.05,C.brass,'metal');
        // The desk reads as joinery rather than a flat block: apron, drawer rim and tapered foot caps.
        f.b(0,.775,.67,3.02,.045,1.09,C.trim);
        f.b(0,.71,1.184,.96,.026,.018,C.brass,'metal');
        for(const x of [-1.36,1.36]){f.b(x,.088,1.13,.17,.12,.17,C.trim);f.b(x,.36,1.195,.035,.43,.018,C.brass,'metal');}
        f.b(-.83,.96,.66,.58,.065,.42,C.paper);f.b(.72,.96,.81,.48,.06,.66,C.paper);
        f.block(0,.65,3.1,1.18);
      }
      function cabinet(f,color=C.wood,tall=2.65){
        f.b(0,tall/2,.55,3.15,tall,1.02,color);
        for(const x of [-.78,.78]){
          f.b(x,tall/2,1.07,1.45,tall-.19,.06,C.trim);f.b(x,tall/2,1.11,1.29,tall-.36,.035,color);
          // Raised rails are actual solid mouldings, with metal hinge caps inside the same footprint.
          for(const side of [-1,1]){
            f.b(x+side*.56,tall/2,1.135,.035,tall-.43,.015,C.brass,'metal');
            f.b(x,tall/2+side*(tall-.46)*.5,1.135,1.12,.035,.015,C.brass,'metal');
          }
          f.b(x+(x<0?-.66:.66),tall*.74,1.135,.065,.15,.035,C.brass,'metal');
          f.b(x+(x<0?-.66:.66),tall*.26,1.135,.065,.15,.035,C.brass,'metal');
        }
        f.b(-.12,tall*.5,1.15,.05,.31,.07,C.brass,'metal');f.b(.12,tall*.5,1.15,.05,.31,.07,C.brass,'metal');
        f.b(0,tall+.055,.55,3.35,.11,1.12,C.brass,'metal');f.block(0,.55,3.15,1.05);
      }
      function bench(f,color=C.red){
        f.b(0,.5,.81,3.1,.22,.84,color,'cloth');f.b(0,1.04,.28,3.1,.84,.23,color,'cloth');
        for(const x of [-1.25,1.25]){f.b(x,.23,.65,.19,.46,.82,C.wood);f.b(x,.8,.78,.19,.16,.86,C.wood);}
        for(const x of [-.77,0,.77]){
          f.b(x,.66,.83,.69,.13,.75,color,'cloth');
          // Upholstery piping and shallow button tufting.
          f.b(x,.718,1.194,.62,.018,.025,C.trim);
          f.ball(x,1.13,.405,.075,.075,.035,C.trim);
          f.ball(x,.93,.405,.075,.075,.035,C.trim);
        }
        f.b(0,.85,.406,2.94,.036,.028,C.wood);
        f.block(0,.66,3.1,1.19);
      }
      function shelving(f,mode='books'){
        f.b(0,1.43,.17,3.15,2.86,.15,C.wood);
        for(const x of [-1.52,1.52])f.b(x,1.45,.52,.12,2.9,.9,C.wood);
        for(let i=0;i<4;i++){
          const y=.2+i*.78;f.b(0,y,.52,3.2,.12,.94,C.wood);
          for(let j=0;j<7;j++){
            const x=-1.25+j*.41,shade=[C.paper,C.red,C.green,C.blue,C.brass][(i+j)%5];
            if(mode==='books'){
              const h=.35+((j*7+i)%4)*.065;
              f.b(x,y+.07+h/2,.56,.31,h,.47,shade);
              f.b(x,y+.15,.806,.29,.025,.016,C.brass);
              // A small title block and spine bands break the identical rectangular silhouettes.
              if((i+j)%2===0)f.b(x,y+.07+h*.64,.807,.19,.065,.015,C.paper);
              else f.b(x,y+.07+h-.065,.807,.27,.016,.014,C.brass);
            }
            else if(mode==='jars'){f.tube(x,y+.24,.56,.27,.35,.27,shade);f.tube(x,y+.43,.56,.3,.045,.3,C.steel,'metal');}
            else {f.b(x,y+.29,.57,.35,.43,.62,shade);f.b(x,y+.31,.89,.25,.1,.025,C.paper);}
          }
        }
        f.block(0,.52,3.2,1);
      }
      function crates(f){
        for(let i=0;i<3;i++){const x=-1.04+i*1.04;const h=i===1?1.35:.82;
          f.b(x,h/2,.67,.92,h,1.08,C.wood);f.b(x,h/2,1.22,.08,h,.025,C.brass);f.b(x,h-.08,1.23,.92,.12,.04,C.trim);
          f.b(x,h*.47,1.24,.48,.22,.018,C.paper);
          f.b(x,h*.72,1.235,.76,.045,.022,C.trim);
          for(const xx of [-.35,.35])f.b(x+xx,h*.50,1.231,.055,h-.12,.018,C.trim);
          f.block(x,.67,.92,1.08);
        }
      }
      function machine(f,kind){
        f.b(0,.2,.64,3.1,.36,1.2,C.black);f.b(0,1.04,.63,2.98,1.38,1.12,kind==='power'?0x65664b:C.gray);
        for(let i=0;i<9;i++)f.b(-1.22+i*.15,1.09,1.22,.055,.82,.025,C.black);
        f.b(.76,1.23,1.22,1.05,.65,.045,C.black);
        for(let i=0;i<4;i++)f.ball(.43+i*.19,1.38,1.28,.085,.085,.06,i===0?C.greenGlow:C.amber,'glow');
        f.b(.75,1.14,1.29,.55,.15,.03,C.cyan,'glow');
        // Bolted panel corners, warning strip and separate vent blades.
        for(const x of [-1.36,1.36])for(const y of [.46,1.62])f.ball(x,y,1.205,.075,.075,.035,C.steel,'metal');
        for(let i=0;i<4;i++)f.b(-.95+i*.27,.45,1.205,.16,.07,.024,i%2?C.black:C.amber);
        f.tube(-.85,2.1,.5,.16,.78,.16,C.steel,'metal');f.b(-.85,2.48,.52,.5,.13,.16,C.steel,'metal');
        f.block(0,.64,3.1,1.19);
      }
      function screenConsole(f){
        desk(f,C.gray);
        for(const x of [-.94,0,.94]){
          f.b(x,1.44,.44,.85,.72,.21,C.black);f.b(x,1.44,.57,.73,.54,.03,0x183b48,'glow');
          for(let k=0;k<4;k++)f.b(x,1.24+k*.115,.60,.65,.014,.015,0x5c8992,'glow');
          f.b(x,1.00,.47,.12,.25,.16,C.black);
        }
        f.b(.13,.96,.98,.75,.06,.32,C.black);
        for(let k=0;k<8;k++)f.b(-.17+k*.08,.998,.98,.058,.012,.23,C.steel);
        f.lamp(0,1.8,1.1,0x4ea7dd,9,true);
      }
      function bed(f){
        f.b(0,.24,.67,3.28,.35,1.18,C.wood); f.b(0,.52,.67,3.19,.31,1.15,C.white);
        f.b(0,.78,.19,3.42,1.38,.25,C.wood);
        for(const x of [-1.45,1.45]){f.b(x,.86,.35,.15,1.62,.15,C.brass,'metal');f.ball(x,1.72,.35,.26,.26,.26,C.brass,'metal');}
        f.b(.38,.71,.69,2.25,.12,1.14,C.red,'cloth');f.b(.38,.79,.69,2.25,.035,.12,C.brass);
        f.b(-.97,.76,.64,.7,.21,.85,C.cream);
        // Recessed headboard rails and blanket seams; no new bed collision or footprint.
        for(const x of [-.99,0,.99]){f.b(x,1.09,.325,.06,.58,.026,C.brass,'metal');}
        for(const z of [.33,.99])f.b(.38,.784,z,2.12,.017,.026,C.brass);
        f.block(0,.67,3.3,1.2);
      }
      function kitchenUnit(f,mode){
        f.b(0,.48,.65,3.2,.9,1.16,C.green);f.b(0,.96,.65,3.3,.14,1.24,C.steel,'metal');
        for(const x of [-1.12,0,1.12]){
          f.b(x,.47,1.24,1.02,.74,.06,0x4b7770);f.b(x,.72,1.3,.32,.07,.045,C.steel,'metal');
          f.b(x,.18,1.276,.94,.035,.018,C.trim);
          for(const xx of [-.405,.405])f.b(x+xx,.47,1.276,.026,.53,.018,C.steel,'metal');
        }
        if(mode==='stove'){f.b(0,1.08,.65,2.85,.1,1.05,C.black);for(const x of [-.88,0,.88]){f.tube(x,1.17,.65,.55,.11,.55,C.steel,'metal');f.tube(x,1.28,.65,.35,.18,.35,C.black);}
          f.tube(.88,1.49,.65,.55,.4,.55,C.steel,'metal');f.b(.88,1.72,.65,.64,.045,.08,C.black);
          for(const x of [-.88,0,.88])f.ball(x,1.10,1.205,.12,.12,.07,C.steel,'metal');
        }else if(mode==='sink'){f.b(0,1.05,.64,1.44,.045,.83,C.black);f.b(0,1.075,.64,1.29,.035,.7,C.steel,'metal');f.tube(0,1.23,.25,.09,.36,.09,C.steel,'metal');f.b(0,1.42,.48,.09,.09,.48,C.steel,'metal');}
        else{for(let i=0;i<5;i++)f.tube(-1.1+i*.52,1.19,.67,.37,.35,.37,i%2?C.paper:C.brass);}
        f.block(0,.65,3.3,1.24);
      }
      function curtain(f){
        for(let j=0;j<15;j++)f.b(-1.5+j*.215,2.58,.15+(j%2)*.06,.24,2.94,.12,C.red,'cloth');
        f.b(0,3.9,.18,3.35,.18,.3,C.brass,'metal');f.b(0,1.14,.19,3.2,.13,.23,C.brass,'metal');
      }
      function planter(f,tree=false){
        f.tube(0,.32,.69,.85,.64,.85,0x7a5841);f.tube(0,.64,.69,.99,.13,.99,C.brass);
        if(tree){f.tube(0,1.21,.69,.16,1.15,.16,C.wood);for(let i=0;i<7;i++)f.ball(Math.sin(i*2.4)*.31,1.73+(i%3)*.23,.69+Math.cos(i*2.4)*.17,.82,.8,.65,i%2?C.leaf:0x5e7544);}
        else for(let i=0;i<8;i++)f.ball(Math.sin(i*2.3)*.31,.74+(i%3)*.13,.69+Math.cos(i*2.3)*.26,.46,.5,.41,i%2?C.leaf:0x78935b);
        f.block(0,.69,1,1);
      }
      function picture(f,headline,sub,bg='#262c2b'){
        f.b(0,2.22,.081,2.7,1.8,.13,C.brass,'metal');
        const tex=makePosterTex(headline,sub,'RAAZ MAHAL','PRIVATE ESTATE',bg,'#ebd7ac','#b58a50');
        f.tex(0,2.22,.16,2.54,1.64,tex);
      }
      function rug(r,c,w,d,base='#6e2837',edge='#b88c47'){
        const q=p(r,c);const mesh=new THREE.Mesh(new THREE.PlaneGeometry(w,d),makePalacePBR('carpet',{map:palaceRugTexture(base,edge)}));
        mesh.rotation.x=-Math.PI/2;mesh.position.set(q.x,.027,q.z);scene.add(mesh);
      }
      function ceilingLamp(r,c,color=C.warm){
        if(isWall(Math.floor(r),Math.floor(c))||isWall(Math.ceil(r),Math.ceil(c)))return;const q=p(r,c);
        // Ceiling rose anchors the hanging fixture to the actual ceiling.
        piece('box',q.x,4.15,q.z,1.18,.09,1.18,C.trim);
        piece('cyl',q.x,4.09,q.z,1.03,.09,1.03,C.cream);
        piece('box',q.x,4.03,q.z,.72,.14,.72,C.brass,'metal');
        piece('cyl',q.x,3.83,q.z,.06,.51,.06,C.brass,'metal');
        if(groupId==='central'){
          // Small antique suspended brass cage, warm frosted glass inside.
          piece('cyl',q.x,3.64,q.z,.63,.12,.63,C.brass,'metal');
          piece('cyl',q.x,3.42,q.z,.43,.37,.43,0xffd7a0,'glow');
          for(const dx of [-.235,.235])for(const dz of [-.235,.235])piece('box',q.x+dx,3.43,q.z+dz,.045,.43,.045,C.trim);
          piece('cyl',q.x,3.21,q.z,.64,.12,.64,C.brass,'metal');
          piece('cyl',q.x,3.11,q.z,.16,.12,.16,C.brass,'metal');
        }else{
          piece('cyl',q.x,3.55,q.z,.82,.24,.82,C.brass,'metal');
          piece('cyl',q.x,3.4,q.z,.64,.095,.64,color,'glow');
        }
        palaceFixtures.push({x:q.x,y:3.16,z:q.z,color,power:groupId==='canteen'?11:18,room:groupId,flicker:groupId==='generator'||groupId==='security'||(groupId==='central'&&Math.round(r+c)%5===0)});
      }
      // Architectural moulding and wayfinding. Door cells stay clear.
      for(const [id,r1,c1,r2,c2] of ROOM_BOUNDS){
        groupId=id;const tint=palaceTheme[id][3]; const panel=new THREE.Color(tint).multiplyScalar(.59).getHex();
        for(let r=r1;r<=r2;r++)for(let c=c1;c<=c2;c++){
          for(const [dir,dr,dc,onEdge] of [['N',-1,0,r===r1],['S',1,0,r===r2],['W',0,-1,c===c1],['E',0,1,c===c2]]){
            if(!onEdge||isWall(r,c))continue;
            if(isWall(r+dr,c+dc)){
              face(r,c,dir,f=>{
                if(id!=='courtyard') { f.b(0,2.72,.016,3.96,2.52,.026,panel,'plaster'); f.b(0,2.72,.038,3.76,2.27,.02,tint); f.b(0,2.72,.054,3.66,2.17,.024,panel,'plaster'); }
                f.b(0,.12,.045,3.98,.23,.09,C.trim);f.b(0,1.36,.055,3.98,.09,.1,tint);
                if(id!=='courtyard') f.b(0,4.06,.065,3.98,.2,.13,tint);
                if((r+c)%3===0){f.b(-1.75,2.66,.09,.15,2.39,.15,tint);f.b(1.75,2.66,.09,.15,2.39,.15,tint);}
              },true);
            }
          }
        }
        if(id!=='courtyard'){
          const midr=Math.floor((r1+r2)/2),midc=Math.floor((c1+c2)/2);
          const color=id.startsWith('safe')?C.greenGlow:id==='security'?0x9fcaff:id==='generator'?C.amber:id==='canteen'?0xd8d6c7:C.warm;
          ceilingLamp(midr,midc,color);if(c2-c1>=6){ceilingLamp(midr,c1+1,color);ceilingLamp(midr,c2-1,color);}
        }
      }
      const dressedFaces=new Set();
      const use=(r,c,d,fn)=>{const ok=face(r,c,d,fn);if(ok)dressedFaces.add(r+','+c+','+d);return ok;};
      groupId='bedroom';
      use(1,13,'N',bed);use(1,15,'N',f=>picture(f,'ROYAL SUITE','ESTATE OF RAAZ MAHAL'));
      use(1,16,'N',f=>{desk(f);lamp(f);});use(3,17,'E',cabinet);use(4,10,'W',bench);
      use(5,15,'S',f=>{bench(f,0x56424e);lamp(f);});use(1,10,'N',f=>planter(f,true));rug(3,14,6.8,4.4,'#552337','#b59451');
      groupId='office';
      use(1,25,'N',f=>{desk(f);lamp(f);});use(1,28,'N',f=>picture(f,'CONFIDENTIAL','EDITORIAL RECORDS'));
      use(3,30,'E',f=>shelving(f,'files'));use(4,30,'E',cabinet);use(5,28,'S',f=>bench(f,C.green));
      use(4,23,'W',f=>shelving(f,'books'));rug(3,27,7.2,4.2,'#344739','#b49151');
      groupId='theater';
      for(const c of [34,35,36,37,38,39])use(1,c,'N',curtain);
      use(2,39,'E',f=>{picture(f,'THE ROYAL SHOW','FINAL PERFORMANCE','#401c29');lamp(f,0xffb27a);});
      for(const r of [3,4,5])use(r,39,'E',f=>bench(f,C.red));
      for(const r of [2,3,4])use(r,34,'W',f=>bench(f,0x50212c));
      use(6,37,'S',f=>{desk(f);picture(f,'BACKSTAGE','STAFF ONLY','#341f28');});
      rug(3,36.5,8.9,5.8,'#502736','#ad824a');
      groupId='kitchen';
      for(const r of [12,13,14])use(r,1,'W',f=>kitchenUnit(f,r===12?'sink':r===13?'stove':'prep'));
      for(const r of [17,18])use(r,5,'E',f=>shelving(f,'jars'));
      use(11,3,'N',f=>{picture(f,'RASOI','SERVICE KITCHEN');lamp(f);});
      use(19,2,'S',f=>crates(f));use(16,1,'W',f=>kitchenUnit(f,'prep'));
      groupId='storage';
      for(const r of [24,26,28,29])use(r,5,'E',r===26?f=>{}:crates);
      for(const r of [25,27,29])use(r,1,'W',f=>shelving(f,'files'));
      use(23,3,'N',f=>crates(f));use(30,4,'S',f=>crates(f));use(30,2,'S',f=>{picture(f,'SUPPLY DEPOT','KEEP AISLES CLEAR');lamp(f);});
      groupId='generator';
      for(const c of [2,4,6,9,11])use(39,c,'S',f=>machine(f,'power'));
      use(35,3,'N',f=>{picture(f,'HIGH VOLTAGE','MAINTENANCE ONLY','#51452a');lamp(f,C.amber);});
      use(35,5,'N',f=>machine(f,'control'));use(35,10,'N',f=>shelving(f,'files'));
      use(37,1,'W',f=>machine(f,'power'));use(37,12,'E',f=>machine(f,'control'));
      groupId='security';
      for(const c of [18,20,22])use(39,c,'S',screenConsole);
      use(35,17,'N',f=>shelving(f,'files'));use(35,23,'N',f=>{picture(f,'CCTV CONTROL','LIVE MONITORING','#192c3d');lamp(f,C.cyan);});
      use(37,24,'E',f=>cabinet(f,C.gray));use(38,16,'W',f=>desk(f,C.gray));
      groupId='lounge';
      for(const c of [11,13,15])use(24,c,'N',f=>bench(f,0x6e3340));
      for(const r of [27,29])use(r,10,'W',f=>{bench(f,0x533447);lamp(f);});
      for(const r of [27,29])use(r,16,'E',f=>{bench(f,0x6e3340);lamp(f);});
      use(30,12,'S',f=>{picture(f,'GUEST LOUNGE','RESIDENTS ONLY','#422b41');lamp(f);});
      use(30,15,'S',f=>{desk(f);lamp(f);});use(24,16,'N',f=>planter(f,true));
      rug(27.5,13,10,7,'#5e3047','#b89260');
      groupId='archive';
      for(const c of [25,27,29])use(24,c,'N',f=>shelving(f,'files'));
      for(const c of [25,27,29])use(30,c,'S',f=>shelving(f,'books'));
      use(27,24,'W',f=>{desk(f);lamp(f);});use(29,24,'W',f=>cabinet(f,C.wood));
      use(27,30,'E',f=>shelving(f,'files'));use(29,30,'E',f=>{picture(f,'RECORDS','DOCUMENT ARCHIVE','#3a352b');lamp(f);});
      rug(27.5,27,8,6,'#514639','#a38450');
      groupId='workshop';
      for(const r of [26,28,30])use(r,39,'E',f=>machine(f,'control'));
      for(const c of [35,37,39])use(25,c,'N',f=>shelving(f,'files'));
      use(29,35,'W',f=>{desk(f,C.gray);lamp(f,C.cyan);});
      use(31,36,'S',f=>crates(f));use(31,38,'S',f=>{picture(f,'MAINTENANCE','TOOLS & REPAIRS','#2e4746');lamp(f,C.amber);});
      groupId='annex';
      for(const c of [26,28,30])use(39,c,'S',f=>screenConsole(f));
      use(35,26,'N',f=>{picture(f,'COMMUNICATIONS','RADIO CONTROL','#233245');lamp(f,C.cyan);});
      use(35,30,'N',f=>shelving(f,'files'));use(37,30,'E',f=>machine(f,'control'));
      use(38,26,'W',f=>desk(f,C.gray));
      groupId='courtyard';
      for(const r of [12,14,16,18,20,22])use(r,39,'E',f=>planter(f,true));
      for(const r of [13,15,19,21])use(r,35,'W',f=>bench(f,0x52634a));
      use(12,37,'N',f=>{picture(f,'ROYAL GARDEN','MOONLIGHT COURTYARD','#273b2c');lamp(f,0xb3d7ff,13);});
      use(23,37,'S',f=>{f.tube(0,.22,.68,2.4,.44,1.23,C.gray);f.tube(0,.46,.68,2.12,.045,1.06,0x426c76,'glow');f.tube(0,.81,.38,.31,.8,.31,C.cream);f.ball(0,1.25,.38,.29,.29,.29,C.cream);f.block(0,.68,2.4,1.23);});
      for(const r of [14,20]){const q=p(r,37);palaceFixtures.push({x:q.x,y:4.0,z:q.z,color:0x91b8ff,power:18,room:'courtyard'});}
      groupId='safe_chai';
      use(1,2,'N',f=>{kitchenUnit(f,'prep');lamp(f,C.greenGlow);});use(1,4,'N',f=>shelving(f,'jars'));
      use(3,1,'W',f=>bench(f,C.green));use(3,6,'E',f=>bench(f,C.green));use(5,3,'S',f=>picture(f,'CHAI BREAK','YOU ARE SAFE','#1c4739'));rug(3,3.5,6.4,4.7,'#244c3c','#99c687');
      groupId='safe_nocam';
      use(35,36,'N',f=>{desk(f);lamp(f,C.greenGlow);});use(35,38,'N',f=>picture(f,'NO CAMERAS','REST. BREATHE.','#1c4739'));
      use(37,39,'E',f=>bench(f,C.green));use(39,36,'S',f=>bench(f,C.blue));use(39,38,'S',f=>cabinet(f,C.green,1.8));rug(37.5,36.5,6.8,4.3,'#23493e','#82bd96');
      // Enrich the original mission rooms without moving any existing interactables.
      groupId='library';
      use(10,13,'N',f=>{picture(f,'GRAND LIBRARY','ARCHIVE OF QUESTIONS');lamp(f);});
      use(14,13,'S',f=>bench(f,C.red));use(14,15,'S',f=>shelving(f,'books'));
      use(12,16,'E',f=>shelving(f,'books'));rug(12.7,13,5.6,3.5,'#513122','#b28d50');
      groupId='press';
      use(10,27,'N',f=>picture(f,'LIVE PRESS','QUESTIONS TO FOLLOW','#2a3449'));
      for(const c of [25,27,29])use(14,c,'S',f=>bench(f,C.blue));use(12,30,'E',f=>{desk(f);lamp(f);});
      rug(12,27,5.6,4,'#344156','#b0a16e');
      groupId='canteen';
      use(16,11,'N',f=>shelving(f,'jars'));use(16,15,'N',f=>shelving(f,'jars'));
      use(18,10,'W',f=>bench(f,C.green));use(20,10,'W',f=>bench(f,C.green));use(21,15,'S',f=>kitchenUnit(f,'sink'));
      groupId='print';
      use(16,25,'N',f=>shelving(f,'files'));use(16,29,'N',f=>lamp(f,C.amber));
      use(20,30,'E',f=>crates(f));use(21,29,'S',f=>shelving(f,'files'));use(21,25,'S',f=>desk(f,C.gray));
      // Island furniture at tile intersections, not on navigation centerlines.
      // Each island's footprint stays inside a 2.7 x 2.7 box, leaving the four
      // surrounding tile-center corridors open to a player with radius 0.5.
      function island(r,c,fn){
        const rr=Math.floor(r),cc=Math.floor(c);
        for(const a of [rr,rr+1])for(const b of [cc,cc+1])if(isWall(a,b)||getRoomByCell(a,b).id!==groupId||'WPME'.includes(MAP[a][b]))return;
        const q=p(r,c);
        const box=(x,y,z,w,h,d,color,kind='matte')=>piece('box',q.x+x,y,q.z+z,w,h,d,color,kind);
        const tube=(x,y,z,w,h,d,color,kind='matte')=>piece('cyl',q.x+x,y,q.z+z,w,h,d,color,kind);
        const ball=(x,y,z,w,h,d,color,kind='matte')=>piece('ball',q.x+x,y,q.z+z,w,h,d,color,kind);
        const block=(x,z,w,d)=>addPalaceObstacle(q.x+x,q.z+z,w,d);
        fn({box,tube,ball,block,center:q,room:groupId});
      }
      function roundTable({box,tube,block,center,room},tea=false){
        // A genuinely open four-legged table, not a central pillar or solid cube.
        // The entire tabletop footprint is a standing-player/AI collider; the
        // explicit hide action is the only route into its crouched interior.
        const w=1.86,d=1.48,top=.98;
        const timber=tea?0x4b3024:0x62412b;
        block(0,0,w,d);
        box(0,top,0,w,.14,d,timber);
        box(0,top+.085,0,w-.12,.035,d-.12,tea?0x7c6a55:0x826147);
        for(const x of [-.77,.77])for(const z of [-.58,.58]){
          box(x,.44,z,.115,.88,.115,C.wood);
          box(x,.06,z,.15,.12,.15,C.trim);
        }
        // Short wooden apron and a modest fabric runner. Leave all exits open.
        for(const z of [-.67,.67])box(0,.825,z,1.58,.12,.075,C.trim);
        for(const x of [-.84,.84])box(x,.825,0,.075,.12,1.20,C.trim);
        const linen=tea?0x857961:room==='bedroom'?0x673344:0x6e5941;
        box(0,1.015,0,.59,.025,1.51,linen);
        for(const z of [-.755,.755])box(0,.835,z,.59,.33,.035,linen);
        // Chairs belong at the short-depth sides, leaving both long sides open.
        for(const z of [-1.12,1.12]){
          block(0,z,.77,.56);
          box(0,.45,z,.76,.13,.55,C.wood);
          box(0,.78,z+(z>0?.19:-.19),.76,.54,.12,C.green);
          for(const x of [-.29,.29])box(x,.21,z,.09,.42,.39,C.trim);
        }
        if(tea){for(const x of [-.37,.37]){tube(x,1.115,0,.17,.18,.17,C.paper);tube(x,1.025,0,.31,.045,.31,C.steel);}}
        else {box(.31,1.08,0,.39,.085,.56,C.paper);box(-.31,1.065,.07,.40,.06,.51,C.red);}
        registerTableHideSpot(center.x,center.z,room,w);
      }
      function seatPair({box,block}){
        block(0,.05,2.4,1.0);
        for(const x of [-.63,.63]){
          box(x,.18,0,1.08,.35,.83,C.wood);box(x,.48,0,1.07,.29,.9,C.red);
          box(x,.99,.38,1.07,.93,.26,C.red);box(x-.49,.72,.02,.13,.13,.83,C.brass);
          box(x+.49,.72,.02,.13,.13,.83,C.brass);
        }
      }
      groupId='theater';
      for(const r of [2.5,3.5,4.5])for(const c of [35.5,37.5])island(r,c,seatPair);
      groupId='canteen';
      for(const [r,c] of [[18.5,11.5],[19.5,13.5],[20.5,11.5]])island(r,c,f=>roundTable(f,true));
      groupId='library';island(12.5,14.5,f=>roundTable(f,false));
      groupId='press';island(12.5,28.5,f=>roundTable(f,false));
      groupId='print';island(19.5,28.5,f=>roundTable(f,false));
      groupId='kitchen';island(15.5,2.5,f=>roundTable(f,true));
      groupId='office';island(3.5,26.5,f=>roundTable(f,false));
      groupId='bedroom';island(3.5,15.5,f=>roundTable(f,false));
      groupId='lounge';
      for(const [r,c] of [[26.5,11.5],[28.5,14.5]])island(r,c,f=>roundTable(f,true));
      groupId='archive';
      for(const [r,c] of [[26.5,25.5],[28.5,28.5]])island(r,c,f=>roundTable(f,false));
      groupId='workshop';island(27.5,36.5,f=>roundTable(f,false));
      groupId='annex';island(36.5,28.5,f=>roundTable(f,false));
      groupId='storage';
      for(const [r,c] of [[25.5,2.5],[28.5,3.5]])island(r,c,({box,block})=>{
        block(0,0,2.44,2.44);
        for(const x of [-.63,.63])for(const z of [-.63,.63]){
          box(x,.47,z,1.18,.9,1.18,C.wood);
          box(x,.44,z+.6,.10,.86,.04,C.brass);box(x,.72,z+.601,.53,.16,.035,C.paper);
        }
        box(-.63,1.24,-.63,1.13,.61,1.13,C.wood);
      });
      groupId='courtyard';
      island(17.5,37.5,({box,tube,ball,block})=>{
        block(0,0,2.7,2.7);
        tube(0,.15,0,2.7,.3,2.7,C.cream);tube(0,.36,0,2.58,.25,2.58,C.gray);
        tube(0,.51,0,2.33,.05,2.33,0x477981,'metal');tube(0,.86,0,.43,.72,.43,C.cream);
        tube(0,1.22,0,1.14,.18,1.14,C.cream);tube(0,1.33,0,.92,.04,.92,0x5b93a6,'metal');
        tube(0,1.52,0,.13,.4,.13,0x82c1d2,'glow');ball(0,1.78,0,.21,.21,.21,0x82c1d2,'glow');
      });
      // The courtyard looks up into a midnight sky instead of a mansion ceiling.
      const skyCanvas=document.createElement('canvas');skyCanvas.width=512;skyCanvas.height=512;
      const sg=skyCanvas.getContext('2d');const skyGrad=sg.createLinearGradient(0,0,0,512);
      skyGrad.addColorStop(0,'#080e23');skyGrad.addColorStop(.62,'#111d37');skyGrad.addColorStop(1,'#202e43');
      sg.fillStyle=skyGrad;sg.fillRect(0,0,512,512);
      for(let i=0;i<180;i++){
        const x=(i*137.97)%512,y=(i*91.73+31)%512;
        sg.fillStyle=i%9===0?'#c3d5ef':'rgba(186,205,233,.48)';sg.fillRect(x,y,i%9===0?2:1,i%9===0?2:1);
      }
      const moon=sg.createRadialGradient(332,148,5,332,148,65);
      moon.addColorStop(0,'rgba(208,228,248,.60)');moon.addColorStop(1,'rgba(130,175,235,0)');
      sg.fillStyle=moon;sg.fillRect(265,81,135,135);
      sg.fillStyle='#c1d7ed';sg.beginPath();sg.arc(332,148,16,0,Math.PI*2);sg.fill();
      sg.fillStyle='rgba(97,124,160,.33)';for(const [x,y,r] of [[327,141,5],[338,154,4],[329,157,3]]){sg.beginPath();sg.arc(x,y,r,0,Math.PI*2);sg.fill();}
      const skyTex=new THREE.CanvasTexture(skyCanvas);skyTex.colorSpace=THREE.SRGBColorSpace;
      const sky=new THREE.Mesh(new THREE.PlaneGeometry(46,74),new THREE.MeshBasicMaterial({map:skyTex,side:THREE.DoubleSide,fog:false}));
      const skyPos=p(17.5,37);sky.rotation.x=Math.PI/2;sky.position.set(skyPos.x,14,skyPos.z);scene.add(sky);
      groupId='safe_chai';island(3.5,3.5,f=>roundTable(f,true));
      groupId='safe_nocam';island(37.5,36.5,f=>roundTable(f,false));
      // 2.6: continuous architectural dressing for every gallery face.
      // Keep static relief against the actual wall and the navigable tile
      // centerlines free. All large furniture shares the real collision grid.
      groupId='central';
      const galleryArt=[0,1,2].map(i=>{
        const canvas=document.createElement('canvas');canvas.width=320;canvas.height=224;
        const g=canvas.getContext('2d');
        const colors=[['#a59b7e','#4f6263','#514436','#b2a38a'],['#a88c72','#685477','#473e37','#c2a079'],['#96a5a1','#465d57','#37463f','#c5b995']][i];
        const sky=g.createLinearGradient(0,0,0,224);sky.addColorStop(0,colors[0]);sky.addColorStop(.65,colors[3]);sky.addColorStop(1,colors[2]);g.fillStyle=sky;g.fillRect(0,0,320,224);
        // Original miniature-style landscape with a distant estate silhouette.
        g.fillStyle='rgba(245,224,177,.63)';g.beginPath();g.arc(226-i*66,51,16,0,Math.PI*2);g.fill();
        for(let band=0;band<3;band++){
          g.fillStyle=band===0?colors[1]:band===1?colors[2]:'#332e28';
          g.beginPath();g.moveTo(0,224);
          for(let x=0;x<=320;x+=16)g.lineTo(x,104+band*32+Math.sin(x*.023+i+band*2)*19+Math.sin(x*.071+band)*6);
          g.lineTo(320,224);g.closePath();g.fill();
        }
        g.fillStyle='#594d3c';g.fillRect(82,101,151,68);g.fillStyle='#b8a083';g.fillRect(87,105,141,61);
        for(const x of [91,130,168,207]){
          g.fillStyle='#6e614d';g.fillRect(x,85,18,20);g.fillStyle='#353530';g.beginPath();g.arc(x+9,93,10,Math.PI,Math.PI*2);g.fill();g.fillRect(x+3,119,12,31);
        }
        for(let j=0;j<1500;j++){g.fillStyle=j%2?'rgba(21,18,15,.035)':'rgba(252,231,196,.045)';g.fillRect((j*73.13)%320,(j*39.61)%224,1+(j%5),2);}
        const t=new THREE.CanvasTexture(canvas);t.colorSpace=THREE.SRGBColorSpace;return t;
      });
      function framedLandscape(f,i){
        f.b(0,2.48,.095,2.18,1.5,.16,C.trim);
        f.b(0,2.48,.185,2.07,1.39,.055,0x8d6a3e,'metal');
        f.b(0,2.48,.222,1.93,1.25,.03,0x30261d);
        f.tex(0,2.48,.242,1.80,1.12,galleryArt[i%3]);
        // Projecting stone ledge and picture light are attached to wall.
        f.b(0,1.66,.17,2.25,.085,.26,C.cream);
      }
      function galleryLantern(f){
        f.b(0,2.87,.11,.28,.54,.13,C.trim);
        f.b(0,2.80,.29,.09,.10,.42,C.brass,'metal');
        f.b(0,2.57,.48,.36,.11,.34,C.brass,'metal');
        f.b(0,2.93,.48,.38,.11,.36,C.brass,'metal');
        f.b(0,2.75,.48,.25,.26,.25,0xe9d9b5,'glow');
        for(const x of [-.143,.143])for(const z of [.34,.62])f.b(x,2.75,z,.035,.32,.035,C.trim);
        f.lamp(0,2.67,.67,0xffe3b6,8.8,true);
      }
      function consoleVase(f){
        // Half-depth cabinet, with actual feet, stone top and brass vase.
        f.b(0,.63,.53,2.42,.72,.79,0x49372e);
        f.b(0,1.035,.54,2.55,.105,.88,0x6f6254);
        for(const x of [-.97,.97]){
          f.b(x,.11,.53,.17,.22,.65,C.trim);
          f.b(x*.53,.64,.942,.91,.51,.055,0x644735);
          f.b(x*.53,.72,.98,.23,.055,.055,C.brass,'metal');
        }
        f.tube(.62,1.24,.52,.33,.32,.33,C.brass,'metal');f.tube(.62,1.45,.52,.19,.14,.19,C.brass,'metal');
        f.b(-.56,1.10,.55,.61,.055,.45,C.paper);f.b(-.40,1.15,.55,.52,.05,.38,C.red);
        f.block(0,.53,2.55,.88);
      }
      function displayCase(f){
        f.b(0,.45,.49,2.50,.82,.80,C.wood);f.b(0,.91,.49,2.58,.12,.86,C.trim);
        f.b(0,1.27,.34,2.43,.64,.15,0x3d4a45);
        f.b(0,1.60,.49,2.54,.09,.83,C.brass,'metal');
        for(const x of [-1.22,1.22])f.b(x,1.27,.49,.08,.66,.82,C.brass,'metal');
        // Museum objects are visibly grounded on the cabinet shelf.
        f.tube(-.72,1.16,.53,.33,.36,.33,C.brass,'metal');f.tube(-.72,1.38,.53,.17,.09,.17,C.brass,'metal');
        f.b(.56,1.05,.52,.65,.15,.42,C.paper);f.b(.56,1.15,.54,.56,.07,.33,C.red);
        f.b(0,.28,.92,2.30,.08,.045,C.brass,'metal');f.block(0,.49,2.58,.86);
      }
      function galleryPilaster(f,ornate){
        // Tactile wall construction: sculpted cornice, depth-separated trim,
        // recessed-look plaster panels, wood rails and a stone pilaster.
        f.b(0,.095,.063,3.98,.19,.12,C.trim);
        f.b(0,1.37,.085,3.98,.115,.17,0x8b673e);
        f.b(0,1.49,.066,3.98,.055,.12,C.brass);
        // Lower wall panels have a solid inset frame, matching the carved cornice above.
        if(ornate){
          for(const x of [-1.38,1.38])f.b(x,.78,.087,.055,.94,.105,0x8d6946);
          for(const y of [.31,1.25])f.b(0,y,.087,2.80,.055,.105,0x8d6946);
        }
        f.b(0,3.98,.095,3.98,.19,.19,0x8f7959);
        f.b(0,4.115,.06,3.98,.16,.12,C.cream);
        // A second raised rectangular moulding, visibly separated from the flat plaster.
        for(const x of [-1.53,1.53])f.b(x,2.72,.048,.07,2.10,.09,0x9e8c71);
        for(const y of [1.69,3.75])f.b(0,y,.048,3.1,.075,.09,0x9e8c71);
        if(ornate){
          f.b(-1.78,2.09,.11,.29,3.83,.24,C.cream);
          f.b(-1.78,.17,.16,.40,.31,.32,C.trim);
          f.b(-1.78,.39,.14,.36,.14,.30,0x8f7959);
          f.b(-1.78,3.67,.14,.39,.20,.30,C.brass);
          f.b(-1.78,3.86,.14,.47,.16,.34,C.cream);
          for(const x of [-1.85,-1.77,-1.69])f.b(x,2.06,.238,.025,3.09,.026,0x8f7f65);
        }
      }
      // Dress each exposed corridor face once; the four short room vestibules
      // receive the same wall treatment while keeping doors and cupboard faces clear.
      for(let r=1;r<ROWS-1;r++)for(let c=1;c<COLS-1;c++){
        if(isWall(r,c))continue;
        const vestibule=([13,19].includes(r)&&((c>=17&&c<=19)||(c>=21&&c<=23)));
        if(getRoomByCell(r,c).id!=='central'&&!vestibule)continue;
        for(const [dir,[dr,dc]] of Object.entries(dirs)){
          if(!isWall(r+dr,c+dc))continue;
          if(CUPBOARD_LAYOUT.some(([rr,cc,d])=>rr===r&&cc===c&&d===dir))continue;
          face(r,c,dir,f=>galleryPilaster(f,(r+c)%2===0),true);
        }
      }
      // Carefully staged wall-backed lounge and display furniture at the
      // formerly featureless transverse alcoves and the two outer galleries.
      const loungeFaces=[
        [24,10,'N','bench'],[24,12,'N','display'],[24,14,'N','console'],
        [26,10,'S','planter'],[26,12,'S','bench'],[26,14,'S','display'],
        [24,26,'N','console'],[24,28,'N','display'],[24,30,'N','bench'],
        [26,26,'S','display'],[26,28,'S','bench'],[26,30,'S','planter'],
        [10,7,'W','console'],[18,8,'E','bench'],[23,7,'W','display'],[29,8,'E','planter'],
        [10,33,'E','planter'],[16,32,'W','console'],[23,32,'W','bench'],[29,33,'E','display'],
        [7,10,'N','bench'],[7,17,'N','display'],[8,26,'S','console'],[8,30,'S','planter'],
        [32,10,'N','console'],[32,16,'N','bench'],[33,26,'S','display'],[33,30,'S','bench']
      ];
      const occupied=new Set();
      for(const [r,c,dir,type] of loungeFaces){
        if(getRoomByCell(r,c).id!=='central')continue;
        if(face(r,c,dir,f=>{
          if(type==='bench')bench(f,0x5b2933);
          else if(type==='console')consoleVase(f);
          else if(type==='display')displayCase(f);
          else planter(f,true);
          if(type!=='planter'&&type!=='display')framedLandscape(f,(r+c)%3);
          else galleryLantern(f);
        }))occupied.add(r+','+c+','+dir);
      }
      // Additional framed wall compositions and lanterns at intervals; use
      // staggered faces so the galleries have distinct visual landmarks.
      for(let r=1;r<ROWS-1;r++)for(let c=1;c<COLS-1;c++){
        if(isWall(r,c)||getRoomByCell(r,c).id!=='central')continue;
        for(const [dir,[dr,dc]] of Object.entries(dirs)){
          if(!isWall(r+dr,c+dc)||occupied.has(r+','+c+','+dir))continue;
          if((r*3+c*5+(dir==='N'||dir==='E'?2:0))%7===0)face(r,c,dir,galleryLantern);
          else if((r*7+c*3+(dir==='W'?1:0))%11===0)face(r,c,dir,f=>framedLandscape(f,(r+c)%3));
        }
      }
      // Furnish previously bare wall sections in the broad room interiors.
      const extraRoomDressing=[
        ['bedroom',2,17,'E','console'],['bedroom',5,11,'S','bench'],
        ['office',2,30,'E','console'],['office',5,24,'S','planter'],
        ['theater',6,35,'S','display'],['theater',2,39,'E','lantern'],
        ['kitchen',11,5,'N','console'],['storage',30,3,'S','display'],
        ['generator',35,11,'N','console'],['generator',37,1,'W','lantern'],
        ['security',35,18,'N','console'],['security',38,24,'E','display'],
        ['library',10,16,'N','lantern'],['press',10,24,'N','console'],
        ['canteen',21,12,'S','display'],['print',21,30,'S','planter']
      ];
      for(const [room,r,c,dir,type] of extraRoomDressing){
        groupId=room;
        if(!dressedFaces.has(r+','+c+','+dir))use(r,c,dir,f=>{
          if(type==='console')consoleVase(f);else if(type==='bench')bench(f,C.red);
          else if(type==='display')displayCase(f);else if(type==='planter')planter(f);else galleryLantern(f);
        });
      }
      groupId='central';
      // Wide gallery lintels meet actual supporting walls on both ends.
      // Longitudinal side galleries (two-tile width), transverse galleries,
      // and single-tile spine receive proper overhead architectural rhythm.
      for(const r of [11,17,22,29])for(const [c1,c2] of [[7,8],[32,33]]){
        if(!isWall(r,c1)&&!isWall(r,c2)&&isWall(r,c1-1)&&isWall(r,c2+1)){
          const q=p(r,(c1+c2)/2);piece('box',q.x,3.96,q.z,8,.40,.44,0x6d5035);piece('box',q.x,3.74,q.z,8,.075,.55,C.brass);
          for(const x of [-3.7,3.7])piece('box',q.x+x,3.6,q.z,.57,.34,.63,C.cream);
        }
      }
      for(const c of [10,15,18,23,27,30])for(const [r1,r2] of [[7,8],[32,33]]){
        if(!isWall(r1,c)&&!isWall(r2,c)&&isWall(r1-1,c)&&isWall(r2+1,c)){
          const q=p((r1+r2)/2,c);piece('box',q.x,3.96,q.z,.44,.40,8,0x6d5035);piece('box',q.x,3.74,q.z,.55,.075,8,C.brass);
          for(const z of [-3.7,3.7])piece('box',q.x,3.6,q.z+z,.63,.34,.57,C.cream);
        }
      }
      for(const r of [11,16,22,27,30]){
        if(isWall(r,19)&&isWall(r,21)){
          const q=p(r,20);piece('box',q.x,3.98,q.z,4,.38,.38,0x6d5035);piece('box',q.x,3.75,q.z,4,.08,.47,C.brass);
        }
      }
      // Reuse a single floor runner geometry/material for all side strips.
      const tapestry=makePalacePBR('carpet',{map:palaceRugTexture('#46363a','#947349')});
      const runnerCells=[];
      for(let r=9;r<=31;r++)for(const c of [7,32])if(!isWall(r,c)&&!isWall(r,c+1))runnerCells.push([r,c+.5,0]);
      for(let c=9;c<=31;c++)for(const r of [7,32])if(!isWall(r,c)&&!isWall(r+1,c))runnerCells.push([r+.5,c,Math.PI/2]);
      const runners=new THREE.InstancedMesh(new THREE.PlaneGeometry(2.25,3.94),tapestry,runnerCells.length);
      runnerCells.forEach(([r,c,a],i)=>{const q=p(r,c);dummy.position.set(q.x,.021,q.z);dummy.rotation.set(-Math.PI/2,0,a);dummy.scale.set(1,1,1);dummy.updateMatrix();runners.setMatrixAt(i,dummy.matrix);});
      runners.instanceMatrix.needsUpdate=true;runners.computeBoundingSphere();scene.add(runners);
      rug(25,12,7.8,3.6,'#5e303b','#98794f');rug(25,28,7.8,3.6,'#344f4b','#98794f');
      // Light fixtures now follow the long side corridors rather than leaving
      // a black uninterrupted ceiling. Existing two-light pooling is retained.
      for(const r of [7,32])for(const c of [10,15,20,25,30])ceilingLamp(r+.5,c,0xe8dbc5);
      for(const r of [11,16,21,26,30])for(const c of [7.5,32.5])ceilingLamp(r,c,0xe8dbc5);
      // Timber joists follow each corridor tile seam, joined by thin side rails.
      // Shallow beams stay above the CCTV lens and all character movement.
      for(let r=1;r<ROWS-1;r++)for(let c=1;c<COLS-1;c++){
        if(isWall(r,c)||getRoomByCell(r,c).id!=='central')continue;
        const q=p(r,c),horizontal=!isWall(r,c-1)&&!isWall(r,c+1)&&(isWall(r-1,c)||isWall(r+1,c));
        if((horizontal?c:r)%2!==0)continue;
        if(horizontal){
          piece('box',q.x-1.86,4.065,q.z,.27,.25,4,0x765335,'timber');
          piece('box',q.x-1.86,3.927,q.z,.31,.04,4,0x98714a,'timber');
        }else{
          piece('box',q.x,4.065,q.z-1.86,4,.25,.27,0x765335,'timber');
          piece('box',q.x,3.927,q.z-1.86,4,.04,.31,0x98714a,'timber');
        }
      }
      for(const r of [2,5,12,18,25,30,36]){
        if(isWall(r,20)||getRoomByCell(r,20).id!=='central')continue;
        const q=p(r,20);
        if(CCTV_FEEDS.some(([,cr,cc])=>Math.hypot(cr-r,cc-20)<.8))continue;
        if(!palaceFixtures.some(f=>Math.hypot(f.x-q.x,f.z-q.z)<7))ceilingLamp(r,20,0xffcf8a);
      }
      // Geometry detail pass: decorative shallow relief and ceiling coffers.
      // No new walkable obstacles, lights, materials or per-frame work. Keep the
      // new geometry on the wall surface or above standing/camera height.
      const technicalRooms=new Set(['generator','security','annex','workshop','print','storage']);
      for(const [id,r1,c1,r2,c2] of ROOM_BOUNDS){
        groupId=id;
        if(id==='courtyard')continue;
        const tint=palaceTheme[id][3];
        const technical=technicalRooms.has(id);
        const edgeColor=technical?C.steel:C.brass;
        const trimColor=technical?C.gray:C.trim;
        for(let r=r1;r<=r2;r++)for(let c=c1;c<=c2;c++){
          if(isWall(r,c)||getRoomByCell(r,c).id!==id)continue;
          const salt=r*11+c*7;
          for(const [dir,[dr,dc]] of Object.entries(dirs)){
            if(!isWall(r+dr,c+dc)||dressedFaces.has(r+','+c+','+dir))continue;
            // One design per three candidate faces preserves visual rhythm and mobile budget.
            if((salt+(dir==='N'?0:dir==='E'?1:dir==='S'?2:3))%3!==0)continue;
            face(r,c,dir,f=>{
              if(technical){
                // Recessed-look wall ventilation grille, flat to the supporting wall.
                f.b(0,3.02,.075,1.22,.48,.10,C.black);
                for(let i=0;i<5;i++)f.b(0,2.85+i*.083,.135,1.14,.035,.045,C.steel,'metal');
                f.b(-.63,3.02,.13,.045,.53,.075,edgeColor,'metal');
                f.b(.63,3.02,.13,.045,.53,.075,edgeColor,'metal');
              }else{
                // Layered moulding around plaster panel, central carved medallion.
                for(const x of [-1.35,1.35])f.b(x,2.70,.083,.045,1.78,.075,edgeColor);
                for(const y of [1.81,3.59])f.b(0,y,.083,2.75,.055,.075,edgeColor);
                f.ball(0,3.30,.10,.25,.25,.085,tint);
                f.ball(0,3.30,.145,.14,.14,.055,edgeColor,'metal');
              }
            });
          }
          // Coffer bands hug the existing ceiling plane, avoiding the hanging lamps.
          // Do not span doorways, outdoor cells, or add occluders at player height.
          if((r-r1)%2===0&&(c-c1)%2===0&&r>r1&&r<r2&&c>c1&&c<c2){
            const q=p(r,c);
            for(const dx of [-1.56,1.56])piece('box',q.x+dx,4.095,q.z,.12,.15,3.24,trimColor);
            for(const dz of [-1.56,1.56])piece('box',q.x,4.095,q.z+dz,3.24,.15,.12,trimColor);
            for(const dx of [-1.43,1.43])piece('box',q.x+dx,4.015,q.z,.035,.035,2.90,edgeColor);
            for(const dz of [-1.43,1.43])piece('box',q.x,4.015,q.z+dz,2.90,.035,.035,edgeColor);
          }
        }
      }
      groupId='central';
      // Build each static batch with shared geometry/material and per-instance color.
      for(const {shape,kind,parts} of batches.values()){
        const inst=new THREE.InstancedMesh(geos[shape],materials[kind],parts.length);
        parts.forEach((v,i)=>{dummy.position.set(v.x,v.y,v.z);dummy.rotation.set(v.rx,v.yaw,v.rz);dummy.scale.set(v.w,v.h,v.d);dummy.updateMatrix();inst.setMatrixAt(i,dummy.matrix);inst.setColorAt(i,col.setHex(v.color));});
        inst.instanceMatrix.needsUpdate=true;inst.instanceColor.needsUpdate=true;inst.computeBoundingSphere();scene.add(inst);
      }
      palaceLights=[0,1].map(()=>{const l=new THREE.PointLight(C.warm,0,9,1.8);scene.add(l);return l;});
    }

    // Room doors: true hinged geometry with matching planar collision and sight tests.
    function doorLocal(d,x,z){
      const dx=x-d.x,dz=z-d.z;
      return {x:d.cs*dx-d.sn*dz,z:d.sn*dx+d.cs*dz};
    }
    function leafLocal(d,p,side,angle=d.angle){
      const dx=p.x-side*DOOR_HALF_OPENING,a=-side*angle,c=Math.cos(a),s=Math.sin(a);
      // Transform into the actual rotating leaf's local coordinate system.
      return {x:c*dx-s*p.z,z:s*dx+c*p.z};
    }
    function doorLeafHits(d,x,z,rad,angle=d.angle){
      if(Math.abs(x-d.x)>2.5+rad||Math.abs(z-d.z)>2.5+rad)return false;
      const p=doorLocal(d,x,z);
      for(const side of [-1,1]){
        const q=leafLocal(d,p,side,angle),u=-side*q.x;
        const dx=u-Math.max(0,Math.min(DOOR_LEAF_WIDTH,u));
        const dz=q.z-Math.max(-DOOR_DEPTH,Math.min(DOOR_DEPTH,q.z));
        if(dx*dx+dz*dz<rad*rad)return true;
      }
      return false;
    }
    function segmentRect(a,b,x0,x1,z0,z1){
      let lo=0,hi=1;
      for(const [p,v,min,max] of [[a.x,b.x-a.x,x0,x1],[a.z,b.z-a.z,z0,z1]]){
        if(Math.abs(v)<1e-8){if(p<min||p>max)return false;continue;}
        let t0=(min-p)/v,t1=(max-p)/v;
        if(t0>t1)[t0,t1]=[t1,t0];
        lo=Math.max(lo,t0);hi=Math.min(hi,t1);
        if(lo>hi)return false;
      }
      return true;
    }
    function doorBlocksSegment(d,x1,z1,x2,z2){
      // Cheap broad-phase keeps long-distance LOS checks inexpensive.
      if(Math.min(x1,x2)>d.x+2.5||Math.max(x1,x2)<d.x-2.5||
         Math.min(z1,z2)>d.z+2.5||Math.max(z1,z2)<d.z-2.5)return false;
      const a=doorLocal(d,x1,z1),b=doorLocal(d,x2,z2);
      if(d.angle<.015&&segmentRect(a,b,-DOOR_HALF_OPENING,DOOR_HALF_OPENING,-.115,.115))return true;
      if(segmentRect(a,b,-2,-DOOR_HALF_OPENING,-.20,.20)||
         segmentRect(a,b,DOOR_HALF_OPENING,2,-.20,.20))return true;
      for(const side of [-1,1]){
        const u=leafLocal(d,a,side),v=leafLocal(d,b,side);
        if(segmentRect(u,v,side<0?0:-DOOR_LEAF_WIDTH,side<0?DOOR_LEAF_WIDTH:0,-DOOR_DEPTH,DOOR_DEPTH))return true;
      }
      return false;
    }

    function makeDoorTexture(){
      const c=document.createElement('canvas');c.width=256;c.height=640;
      const g=c.getContext('2d');
      g.fillStyle='#5a3825';g.fillRect(0,0,256,640);
      for(let x=0;x<256;x++){
        const a=Math.sin(x*.27)*.09+Math.cos(x*.071)*.07+Math.sin(x*1.9)*.055;
        g.fillStyle=a>0?`rgba(224,173,114,${a})`:`rgba(15,7,3,${-a})`;g.fillRect(x,0,1,640);
      }
      g.lineWidth=6;g.strokeStyle='#25170f';g.strokeRect(6,6,244,628);
      g.strokeStyle='#aa8254';g.lineWidth=3;g.strokeRect(13,13,230,614);
      for(const [x,y,w,h] of [[31,35,194,250],[31,307,194,128],[31,457,194,148]]){
        g.fillStyle='#302218';g.fillRect(x,y,w,h);
        g.fillStyle='#8c623d';g.fillRect(x+6,y+6,w-12,h-12);
        g.fillStyle='#4c3020';g.fillRect(x+13,y+13,w-26,h-26);
        g.strokeStyle='#b28c60';g.lineWidth=2;g.strokeRect(x+16,y+16,w-32,h-32);
      }
      const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t;
    }

    function buildRoomDoors(){
      const geo=new THREE.BoxGeometry(1,1,1);
      const wood=makePalacePBR('door',{map:makeDoorTexture()});
      const trim=makePalacePBR('walnut',{color:0x493023});
      const stone=makePalacePBR('wall',{map:makeHorrorWallTex()});
      const brass=makePalacePBR('metal',{color:0xa1824c});
      const frameParts={stone:[],trim:[],brass:[]};
      const plaqueMats=new Map();
      for(const [room,r,c,dr,dc] of DOOR_LAYOUT){
        if(isWall(r,c)||isWall(r+dr,c+dc))throw new Error('Invalid room door: '+room);
        const q=gridToWorld(r,c,{}),yaw=Math.atan2(dc,dr),cs=Math.cos(yaw),sn=Math.sin(yaw);
        const d={room,x:q.x+dc*TILE*.5,z:q.z+dr*TILE*.5,yaw,cs,sn,angle:0,target:0,leaves:[]};
        const pt=(x,z)=>({x:d.x+cs*x+sn*z,z:d.z-sn*x+cs*z});
        const part=(material,x,y,z,w,h,dep)=>{
          const v=pt(x,z);frameParts[material].push({x:v.x,y,z:v.z,w,h,d:dep,yaw});
        };
        // Solid wall infill and sculpted jambs fill the entire 4m opening,
        // leaving a realistic 2.4m clear double-door opening.
        for(const side of [-1,1]){
          const u=side*1.60;
          part('stone',u,WALL_H*.5,0,.80,WALL_H,.45);
          const t=pt(u,0);
          addPalaceObstacle(t.x,t.z,Math.abs(cs)*.80+Math.abs(sn)*.45,Math.abs(sn)*.80+Math.abs(cs)*.45);
          part('trim',side*1.265,1.48,0,.16,2.96,.58);
          part('trim',side*1.265,.11,0,.23,.22,.62);
          part('brass',side*1.265,2.95,0,.21,.085,.62);
          part('trim',side*1.64,3.25,0,.46,.14,.50);
          part('brass',side*1.64,3.38,0,.38,.055,.53);
          for(const depth of [-.23,.23])part('trim',side*1.64,1.53,depth,.045,2.44,.045);
        }
        part('stone',0,3.64,0,2.40,1.12,.45);
        part('trim',0,2.97,0,2.68,.24,.62);
        part('trim',0,3.10,0,2.80,.08,.68);
        // The sign is attached to the header, not floating in the corridor.
        if(!plaqueMats.has(room)){
          const safe=room.startsWith('safe');
          const canvas=document.createElement('canvas');canvas.width=512;canvas.height=120;
          const g=canvas.getContext('2d');g.fillStyle=safe?'#163c30':'#262522';g.fillRect(0,0,512,120);
          g.strokeStyle='#a58756';g.lineWidth=8;g.strokeRect(5,5,502,110);
          g.textAlign='center';g.textBaseline='middle';g.fillStyle='#f2e1bd';g.font='bold 42px Inter,sans-serif';
          g.fillText(ROOMS[room].name,256,61,470);
          const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;
          plaqueMats.set(room,new THREE.MeshPhongMaterial({map:tex,shininess:10}));
        }
        const plaque=plaqueMats.get(room);
        for(const side of [-1,1]){
          const board=new THREE.Mesh(new THREE.PlaneGeometry(2.45,.58),plaque),v=pt(0,side*.237);
          board.position.set(v.x,3.52,v.z);board.rotation.y=yaw+(side===1?0:Math.PI);scene.add(board);
        }
        const root=new THREE.Group();root.position.set(d.x,0,d.z);root.rotation.y=yaw;
        for(const side of [-1,1]){
          const hinge=new THREE.Group();hinge.position.set(side*DOOR_HALF_OPENING,0,0);root.add(hinge);
          const panel=new THREE.Mesh(geo,wood);panel.scale.set(DOOR_LEAF_WIDTH,2.85,.14);
          panel.position.set(-side*DOOR_LEAF_WIDTH/2,1.465,0);hinge.add(panel);
          // A single solid brass handle assembly visible on both faces.
          const handle=new THREE.Mesh(geo,brass);handle.scale.set(.07,.26,.23);
          handle.position.set(-side*(DOOR_LEAF_WIDTH-.15),1.20,0);hinge.add(handle);
          d.leaves.push({side,hinge});
        }
        scene.add(root);roomDoors.push(d);
      }
      // One shared instanced draw call per static frame material.
      for(const [key,parts] of Object.entries(frameParts)){
        const material={stone,trim,brass}[key];
        const inst=new THREE.InstancedMesh(geo,material,parts.length),dummy=new THREE.Object3D();
        parts.forEach((v,i)=>{dummy.position.set(v.x,v.y,v.z);dummy.rotation.set(0,v.yaw,0);dummy.scale.set(v.w,v.h,v.d);dummy.updateMatrix();inst.setMatrixAt(i,dummy.matrix);});
        inst.instanceMatrix.needsUpdate=true;inst.computeBoundingSphere();scene.add(inst);
      }
    }
    function setDoorAngle(d,angle){
      d.angle=angle;for(const {side,hinge} of d.leaves)hinge.rotation.y=-side*angle;
    }
    function resetRoomDoors(){
      for(const d of roomDoors){d.target=0;setDoorAngle(d,0);}
    }
    function doorwayOccupied(d){
      return [player,enemy].some(a=>{
        if(!a)return false;const p=doorLocal(d,a.x,a.z);
        return Math.abs(p.x)<1.65&&p.z> -1.65&&p.z<.65;
      });
    }
    function updateRoomDoors(dt){
      for(const d of roomDoors){
        if(d.target===d.angle)continue;
        // Never shut or swing a panel through either character. Movement can resume
        // as soon as the obstructing actor steps away.
        const next=d.angle+Math.sign(d.target-d.angle)*Math.min(Math.abs(d.target-d.angle),dt*2.9);
        if([player,enemy].some(a=>a&&doorLeafHits(d,a.x,a.z,.52,next)))continue;
        setDoorAngle(d,next);
      }
    }
    function getNearestRoomDoor(){
      let best=null,bestScore=Infinity;
      for(const d of roomDoors){
        const distance=Math.hypot(player.x-d.x,player.z-d.z);
        if(distance>2.8)continue;
        // At a cross-passage the opposite doors can be equally close. Prefer
        // the one Amaan is looking at, without requiring pixel-perfect aim.
        const facing=distance>.001?((-Math.sin(player.yaw)*(d.x-player.x)-Math.cos(player.yaw)*(d.z-player.z))/distance):0;
        const score=distance-.72*facing;
        if(score>=bestScore)continue;
        const q=doorLocal(d,player.x,player.z);
        if(Math.abs(q.x)>1.65)continue;
        // Check the approach to the nearest face, without ray-testing through
        // the very door that the player wants to open.
        const side=q.z>=0?1:-1;
        const x=d.x+d.sn*side*.24,z=d.z+d.cs*side*.24;
        if(!hasLOS(player.x,player.z,x,z)&&Math.abs(q.z)>.7)continue;
        best=d;bestScore=score;
      }
      return best;
    }
    function requestEnemyDoor(stepX,stepZ){
      if(!enemy||enemy.state==='posing')return;
      for(const d of roomDoors){
        if(d.room.startsWith('safe')||Math.hypot(enemy.x-d.x,enemy.z-d.z)>2.8)continue;
        const a=doorLocal(d,enemy.x,enemy.z),b=doorLocal(d,stepX,stepZ);
        // Open only doors across the route, not unrelated neighbouring doors.
        if(a.z*b.z<=0&&segmentRect(a,b,-1.3,1.3,-.18,.18)){
          if(!d.target){
            d.target=Math.PI/2;
            if(Math.hypot(player.x-d.x,player.z-d.z)<13)sound.playCreak();
          }
          if(d.angle<1.42&&Math.abs(a.z)<1.8)return true;
        }
      }
      return false;
    }
    function drawDoorMarkers(ctx,cell){
      for(const d of roomDoors){
        const x=(d.x/TILE+COLS*.5)*cell,y=(d.z/TILE+ROWS*.5)*cell,span=cell*.32;
        ctx.strokeStyle=d.angle>1.35?'#668c80':'#bb9a77';ctx.lineWidth=1.2;
        ctx.beginPath();ctx.moveTo(x-d.cs*span,y+d.sn*span);ctx.lineTo(x+d.cs*span,y-d.sn*span);ctx.stroke();
      }
    }

    function buildInstancedMansion() {
      // PBR keeps the original color palette and torch lighting, while the
      // normal and roughness maps reveal seams and surface relief under the light.
      const wallMat=makePalacePBR('wall',{map:makeHorrorWallTex()});
      const mats={
        carpet:makePalacePBR('carpet',{map:makeFloorTex('carpet')}),
        ceil:makePalacePBR('ceiling',{color:0x776b5e}),
        timberCeil:makePalacePBR('wood',{map:palaceFloorTexture('library'),color:0xd6c3a9})
      };

      const buckets = { wall: [], carpet: [], ceil: [], timberCeil:[], floors: Object.fromEntries(Object.keys(palaceTheme).map(k=>[k,[]])) };

      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const ch = MAP[r][c];
          const x = (c - COLS * 0.5 + 0.5) * TILE;
          const z = (r - ROWS * 0.5 + 0.5) * TILE;

          if (ch === '1') {
            buckets.wall.push([x, z]);
          } else {
            const room = getRoomByCell(r, c);
            buckets.floors[room.id].push([x,z]);
            if(room.id==='central')buckets.timberCeil.push([x,z]);else if(room.id!=='courtyard')buckets.ceil.push([x,z]);
            if(ch==='2'||ch==='P'||ch==='M'||ch==='E'||(room.id==='print'&&c===25)) buckets.carpet.push([x,z]);
            if (ch === 'P') { player.spawnX = x; player.spawnZ = z; }
            else if (ch === 'E') createExitGate(x, z);
          }
        }
      }

      const dummy = new THREE.Object3D();
      const addInst = (geo, mat, arr, y, rotX = 0) => {
        if (!arr.length) return;
        const inst = new THREE.InstancedMesh(geo, mat, arr.length);
        arr.forEach((p, i) => {
          dummy.position.set(p[0], y, p[1]);
          dummy.rotation.set(rotX, 0, 0);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
        });
        scene.add(inst);
      };

      addInst(new THREE.BoxGeometry(TILE, WALL_H, TILE), wallMat, buckets.wall, WALL_H * 0.5);
      const fGeo = new THREE.PlaneGeometry(TILE, TILE);
      for(const [id,cells] of Object.entries(buckets.floors)){
        const mat=makePalacePBR(palaceTheme[id][2],{map:palaceFloorTexture(id)});
        addInst(fGeo,mat,cells,0,-Math.PI*.5);
      }
      addInst(new THREE.PlaneGeometry(TILE * 0.72, TILE), mats.carpet, buckets.carpet, 0.015, -Math.PI * 0.5);
      addInst(fGeo,mats.ceil,buckets.ceil,WALL_H,Math.PI*.5);
      addInst(fGeo,mats.timberCeil,buckets.timberCeil,WALL_H,Math.PI*.5);

    }

    function buildDetailedRooms() {
      const darkStoneMat = makePalacePBR('matte',{color:0x2b2c32});
      const tealMetalMat = makePalacePBR('painted',{color:0x1b5650});
      const darkWoodMat = makePalacePBR('walnut',{color:0x4f311c});
      const counterTopMat = makePalacePBR('ceramic',{color:0xe6e0d2});
      const steelMat = makePalacePBR('metal',{color:0xb0b8c4});
      const whitePlateMat = makePalacePBR('ceramic',{color:0xf1f5f9});
      const goldMat = makePalacePBR('metal',{color:0xe5b24c});
      const bookMat = makePalacePBR('matte',{map:makeBookshelfTex()});
      const bundleMat = makePalacePBR('paper',{map:makeNewspaperBundleTex()});
      const pos = (r, c) => gridToWorld(r+9, c+9, { x: 0, z: 0 });

      // Register physical furniture from the same world-space geometry we render.
      // No per-frame bounding-box work; the existing spatial hash serves actors.
      const solid=(object,name)=>{
        object.name='Solid furniture: '+name;
        object.updateWorldMatrix(true,true);
        const b=new THREE.Box3().setFromObject(object);
        addPalaceObstacle((b.min.x+b.max.x)*.5,(b.min.z+b.max.z)*.5,b.max.x-b.min.x,b.max.z-b.min.z);
      };

      // Hanging Brass Chandeliers in Central Hall
      [5, 11, 17].forEach(r => {
        const p = pos(r, 11);
        const ch = new THREE.Group();
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.8, 6), goldMat); rod.position.y = WALL_H - 0.4;
        const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.65, 0.04, 6, 16), goldMat); hoop.rotation.x = Math.PI * 0.5; hoop.position.y = WALL_H - 0.85;
        ch.add(rod, hoop);
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI * 2) / 6;
          const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), new THREE.MeshBasicMaterial({ color: 0xfef08a }));
          bulb.position.set(Math.cos(a) * 0.65, WALL_H - 0.78, Math.sin(a) * 0.65);
          ch.add(bulb);
        }
        ch.position.set(p.x, 0, p.z);
        scene.add(ch);
      });

      // Scattered loose papers on floor
      const paperGeo = new THREE.PlaneGeometry(0.34, 0.44);
      const paperMat = new THREE.MeshPhongMaterial({ color: 0xe5e1d5, shininess: 5 });
      [[10, 11], [11, 10], [12, 11], [8, 12], [10, 16], [11, 17], [9, 4], [10, 5]].forEach(([r, c], idx) => {
        const p = pos(r, c);
        if(isWall(r+9,c+9))return;
        const sheet = new THREE.Mesh(paperGeo, paperMat);
        sheet.rotation.x = -Math.PI * 0.5; sheet.rotation.z = idx * 0.9;
        sheet.position.set(p.x + ((idx % 3) - 1) * 0.6, 0.025, p.z + ((idx % 2) - 0.5) * 0.7);
        scene.add(sheet);
      });

      // Vintage Satire Posters
      const posterP = pos(14, 11);
      const poster1 = new THREE.Mesh(
        new THREE.PlaneGeometry(2.1, 1.35),
        new THREE.MeshPhongMaterial({ map: makePosterTex("जनहित में जारी", "Yahaan Thookna...", "Board par likha hai", "DKR / RM / 014"), shininess: 10 })
      );
      poster1.position.set(posterP.x + 1.92, 2.2, posterP.z);
      poster1.rotation.y = -Math.PI * 0.5;
      scene.add(poster1);

      const posterP2 = pos(6, 11);
      const poster2 = new THREE.Mesh(
        new THREE.PlaneGeometry(2.1, 1.35),
        new THREE.MeshPhongMaterial({ map: makePosterTex("NOTICE", "NO UNSCRIPTED", "QUESTIONS ALLOWED!", "RAAZ MAHAL"), shininess: 10 })
      );
      poster2.position.set(posterP2.x - 1.92, 2.2, posterP2.z);
      poster2.rotation.y = Math.PI * 0.5;
      scene.add(poster2);

      // 2. CANTEEN (West Wing): Teal/wood counters, plates, canisters, kettle, kulhads & Chai patti + Doodh
      const c1 = pos(8, 3);
      const counter1 = new THREE.Group();
      const cBase = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.95, 1.35), tealMetalMat); cBase.position.y = 0.475;
      const cWood = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.85, 1.38), darkWoodMat); cWood.position.y = 0.45;
      const cTop = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.1, 1.5), counterTopMat); cTop.position.y = 0.98;
      for (let i = 0; i < 4; i++) {
        const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.03, 12), whitePlateMat);
        plate.position.set(-1.6, 1.05 + i * 0.035, 0.1);
        counter1.add(plate);
      }
      const canister = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.44, 12), steelMat); canister.position.set(-2.3, 1.24, 0);
      const kettle = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.36, 10), steelMat); kettle.position.set(1.8, 1.2, 0.1);
      const kulhadMat = new THREE.MeshPhongMaterial({ color: 0xb45309, shininess: 12 });
      for (let k = 0; k < 3; k++) {
        const kul = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.04, 0.11, 8), kulhadMat);
        kul.position.set(1.1 + k * 0.18, 1.08, 0.2); counter1.add(kul);
      }
      counter1.add(cBase, cWood, cTop, canister, kettle);
      counter1.position.set(c1.x, 0, c1.z);
      scene.add(counter1); solid(counter1,"Canteen serving counter");

      const c2 = pos(12, 4);
      const counter2 = new THREE.Group();
      const c2Base = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.95, 1.35), tealMetalMat); c2Base.position.y = 0.475;
      const c2Top = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.1, 1.5), counterTopMat); c2Top.position.y = 0.98;
      counter2.add(c2Base, c2Top); counter2.position.set(c2.x, 0, c2.z + 1.1); scene.add(counter2); solid(counter2,"Canteen second counter");

      const menuP = pos(7, 4);
      const menuBoard = new THREE.Mesh(
        new THREE.PlaneGeometry(2.6, 1.55),
        new THREE.MeshPhongMaterial({ map: makePosterTex("चाय का समय", "Chai ₹10 · Samosa ₹15", "Sawaal poochna mehenga padega.", "DKR / RM / 012", "#141c1a", "#f3f4f6", "#f59e0b"), shininess: 12 })
      );
      menuBoard.position.set(menuP.x, 2.35, menuP.z - 1.9);
      scene.add(menuBoard);

      // Items sit on the actual countertop mesh, away from existing tableware.
      createMissionItem('chai_patti','Chai patti',cTop,-.83,.34,'jar',.18);
      createMissionItem('doodh','Doodh',cTop,2.58,-.27,'bottle',-.35);

      // 3. PRINT ROOM (East Wing): Industrial Printing Press with Rotating Gear Wheels + Press Tape
      const prP = pos(10, 18);
      const press = new THREE.Group();
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.85, 6.2), tealMetalMat); chassis.position.y = 0.925;
      const drum1 = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 2.5, 16), counterTopMat);
      drum1.rotation.z = Math.PI * 0.5; drum1.position.set(0, 2.15, -1.5);
      const drum2 = drum1.clone(); drum2.position.z = 1.5;
      press.add(chassis, drum1, drum2);
      [-2.0, 0, 2.0].forEach(gz => {
        const wheel = new THREE.Group(); wheel.position.set(-1.24, 1.35, gz);
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.14, 16), whitePlateMat);
        rim.rotation.z = Math.PI * 0.5;
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.72, 0.1), darkStoneMat);
        wheel.add(rim, spoke);
        press.add(wheel);
        pressGearWheels.push(wheel);
      });
      press.position.set(prP.x + 0.8, 0, prP.z);
      scene.add(press); solid(press,"Printing press");

      let tapeSupport=null;
      [[8, 16], [12, 17], [11, 20]].forEach(([r, c]) => {
        const p = pos(r, c);
        const stack = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.55, 1.1), bundleMat);
        stack.position.set(p.x, 0.775, p.z); scene.add(stack); solid(stack,"Newspaper stack "+r+","+c);
        if(r===12&&c===17)tapeSupport=stack;
      });

      const stP = pos(7, 18);
      const stencil = new THREE.Mesh(
        new THREE.PlaneGeometry(3.4, 1.1),
        new THREE.MeshBasicMaterial({ map: makePlaqueTex("EXTRA! EXTRA!", "SAWAAL GAYAB!", "#112224", "#d4a13e", "#fef08a") })
      );
      stencil.position.set(stP.x, 2.5, stP.z - 1.9);
      scene.add(stencil);

      // Item in Print Room: Press Tape
      createMissionItem('tape','Press Tape',tapeSupport,.10,-.08,'tape',.32);

      // 4. GRAND LIBRARY (North-West): Bookshelves, Study Desk, Swinging Pendulum Clock & Adrak
      [[1, 2], [1, 4], [1, 6], [3, 1], [5, 1]].forEach(([r, c]) => {
        const p = pos(r, c);
        const north = r === 1;
        const shelf = new THREE.Mesh(new THREE.BoxGeometry(north ? 3.2 : 0.85, 3.5, north ? 0.85 : 3.2), bookMat);
        shelf.position.set(north ? p.x : p.x - 1.45, 1.75, north ? p.z - 1.45 : p.z);
        scene.add(shelf); solid(shelf,"Library bookshelf "+r+","+c);
      });

      // Swinging Grandfather Clock in Library
      const clkP = pos(2, 6);
      const clockG = new THREE.Group();
      const clkBody = new THREE.Mesh(new THREE.BoxGeometry(0.85, 2.9, 0.6), darkWoodMat); clkBody.position.y = 1.45;
      const clkFace = new THREE.Mesh(new THREE.CircleGeometry(0.28, 16), counterTopMat); clkFace.position.set(0, 2.35, 0.31);
      clockPendulum = new THREE.Group(); clockPendulum.position.set(0, 1.8, 0.32);
      const pRod = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.75, 0.02), goldMat); pRod.position.y = -0.37;
      const pBob = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.04, 12), goldMat); pBob.rotation.x = Math.PI * 0.5; pBob.position.y = -0.78;
      clockPendulum.add(pRod, pBob);
      clockG.add(clkBody, clkFace, clockPendulum);
      clockG.position.set(clkP.x, 0, clkP.z - 1.2);
      scene.add(clockG); solid(clockG,"Grandfather clock");

      // Study Desk & Adrak in Grand Library
      const deskP = pos(4, 4);
      const desk = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.9, 1.2), darkWoodMat);
      desk.position.set(deskP.x, 0.45, deskP.z); scene.add(desk); solid(desk,"Library study desk");
      const gingerPlate=new THREE.Mesh(new THREE.CylinderGeometry(.27,.23,.032,16),counterTopMat);
      gingerPlate.position.set(deskP.x+.35,.916,deskP.z+.05);scene.add(gingerPlate);
      createMissionItem('adrak','Adrak',gingerPlate,0,0,'ginger',-.24);

      // 5. PRESS BRIEFING HALL (North-East): Podium with 3 Mics, Blinking Tripod TV Camera & VIP Chairs
      const podP = pos(2, 18);
      const pod = new THREE.Group();
      const podBody = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.15, 0.9), darkWoodMat); podBody.position.y = 0.575;
      [-0.4, 0, 0.4].forEach(mx => {
        const mic = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.35, 6), goldMat); mic.position.set(mx, 1.3, 0.2);
        pod.add(mic);
      });
      pod.add(podBody); pod.position.set(podP.x, 0, podP.z); scene.add(pod); solid(pod,"Press Hall podium");

      const camP = pos(4, 18);
      const tripod = new THREE.Group();
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.4, 1.3, 6), darkStoneMat); leg.position.y = 0.65;
      const camBox = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.35, 0.7), darkStoneMat); camBox.position.y = 1.45;
      recLedMesh = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 6), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
      recLedMesh.position.set(0.15, 1.55, -0.36);
      tripod.add(leg, camBox, recLedMesh); tripod.position.set(camP.x, 0, camP.z); scene.add(tripod); solid(tripod,"Press Hall camera tripod");

      // Safe rooms now use the same solid framed door system, with green plaques.
    }

    function makeProductLabel(name, secondary, base, ink, band) {
      const canvas=document.createElement('canvas');canvas.width=512;canvas.height=128;
      const g=canvas.getContext('2d');
      g.fillStyle=base;g.fillRect(0,0,512,128);
      g.fillStyle=band;g.fillRect(0,0,512,16);g.fillRect(0,112,512,16);
      g.textAlign='center';g.fillStyle=ink;g.font='bold 25px Arial,sans-serif';
      for(const x of [128,384]){
        g.fillText(name,x,58);g.font='bold 17px Arial,sans-serif';g.fillText(secondary,x,87);
        g.font='bold 25px Arial,sans-serif';
      }
      const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
      return new THREE.MeshPhongMaterial({map:texture,shininess:8,specular:0x141414});
    }

    // All item meshes use local physical dimensions, ordinary light-reactive
    // materials, and a supporting prop's real world-space bounding box.
    function createMissionItem(id,label,support,offsetX,offsetZ,shape,yaw=0){
      const group=new THREE.Group();
      const material=(color,shininess=12)=>new THREE.MeshPhongMaterial({color,shininess,specular:0x252525});
      const add=(geometry,mat,x,y,z,sx=1,sy=1,sz=1)=>{
        const mesh=new THREE.Mesh(geometry,mat);mesh.position.set(x,y,z);mesh.scale.set(sx,sy,sz);group.add(mesh);return mesh;
      };
      const cyl=(rTop,rBottom,h,mat,x,y,z,open=false)=>add(new THREE.CylinderGeometry(rTop,rBottom,h,16,1,open),mat,x,y,z);
      const box=(w,h,d,mat,x,y,z)=>add(new THREE.BoxGeometry(w,h,d),mat,x,y,z);
      if(shape==='jar'){
        const tin=material(0x69442b,25),lid=material(0x977c51,35);
        const bottom=material(0x4b3a2c,18);
        cyl(.145,.145,.32,tin,0,.17,0);
        cyl(.151,.151,.024,bottom,0,.012,0);
        cyl(.156,.156,.045,lid,0,.345,0);
        cyl(.148,.148,.205,makeProductLabel('CHAI','PATTI','#c6a77c','#402d23','#765338'),0,.167,0,true);
        // Rolled rim on an ordinary kitchen tin.
        cyl(.153,.153,.013,lid,0,.317,0);
      }else if(shape==='bottle'){
        const milk=material(0xe0ded1,24),cap=material(0x538b9b,22);
        cyl(.125,.12,.31,milk,0,.155,0);
        cyl(.064,.125,.085,milk,0,.3525,0);
        cyl(.061,.061,.075,milk,0,.4325,0);
        cyl(.071,.071,.045,cap,0,.47,0);
        cyl(.126,.126,.145,makeProductLabel('DOODH','MILK','#e1ded0','#263e4d','#66909d'),0,.17,0,true);
      }else if(shape==='tape'){
        // Compact audio cassette laid flat, not an upright floating block.
        const body=material(0x222427,32),paper=material(0xb4ae97,8),dark=material(0x131417,22),spool=material(0x827d70,22);
        box(.46,.075,.29,body,0,.0375,0);
        box(.395,.004,.205,paper,0,.078,0);
        box(.29,.005,.090,dark,0,.082,0);
        for(const x of [-.105,.105]){
          cyl(.037,.037,.008,spool,x,.087,0);
          cyl(.012,.012,.009,dark,x,.089,0);
        }
        box(.21,.006,.043,dark,0,.082,.093);
      }else if(shape==='ginger'){
        const skins=[material(0xb99460,9),material(0xa78350,8),material(0xc6a777,10)];
        for(const [i,x,y,z,sx,sy,sz,angle] of [
          [0,-.055,.093,.005,.115,.061,.066,.3],
          [1,.072,.084,-.025,.104,.052,.053,-.5],
          [2,-.105,.084,.077,.066,.049,.078,.8],
          [1,.043,.095,.076,.052,.060,.083,-.35],
          [2,.129,.074,.034,.049,.040,.043,0],
          [0,-.112,.080,-.065,.062,.046,.055,.5]
        ]){
          const root=add(new THREE.SphereGeometry(1,10,7),skins[i],x,y,z,sx,sy,sz);root.rotation.y=angle;
        }
      }else throw new Error('Unknown mission item '+shape);
      // Ensure the matrix chain is current even when its supporting surface
      // belongs to a just-created furniture group.
      support.updateWorldMatrix(true,true);
      const surface=new THREE.Box3().setFromObject(support);
      const center=surface.getCenter(new THREE.Vector3());
      group.rotation.y=yaw;
      group.updateMatrixWorld(true);
      const bounds=new THREE.Box3().setFromObject(group);
      const margin=.035;
      const minX=surface.min.x-bounds.min.x+margin,maxX=surface.max.x-bounds.max.x-margin;
      const minZ=surface.min.z-bounds.min.z+margin,maxZ=surface.max.z-bounds.max.z-margin;
      if(minX>maxX||minZ>maxZ)throw new Error('Mission item too large for surface: '+id);
      const x=Math.max(minX,Math.min(maxX,center.x+offsetX));
      const z=Math.max(minZ,Math.min(maxZ,center.z+offsetZ));
      const y=surface.max.y-bounds.min.y+.001;
      group.position.set(x,y,z);scene.add(group);
      missionItems.push({id,label,mesh:group,x,z,support,baseY:y,collected:false});
    }

    function registerTableHideSpot(x,z,room,width) {
      const distance=width/2+.65;
      hideSpots.push({kind:'table',room,x,z,viewY:.48,
        exits:[-1,1].map(side=>({x:x+side*distance,z,yaw:side===1?-Math.PI/2:Math.PI/2}))});
    }

    function buildCupboards() {
      const grain=makeCupboardTex();
      const style={
        walnut:makePalacePBR('walnut',{map:grain,color:0xc6a17d}),
        darkwood:makePalacePBR('walnut',{map:grain,color:0x8e7762}),
        metal:makePalacePBR('painted',{color:0x41484a})
      };
      const edgeWood=makePalacePBR('walnut',{color:0x33241c});
      const edgeMetal=makePalacePBR('painted',{color:0x293032});
      const brass=makePalacePBR('metal',{color:0x9c7843});
      const iron=makePalacePBR('metal',{color:0x8b9292});
      const unit=new THREE.BoxGeometry(1,1,1);
      const dirs={N:[-1,0,0],E:[0,1,-Math.PI/2],S:[1,0,Math.PI],W:[0,-1,Math.PI/2]};
      for(const [r,c,dir,finish] of CUPBOARD_LAYOUT){
        const [dr,dc,yaw]=dirs[dir];
        if(isWall(r,c)||!isWall(r+dr,c+dc))continue;
        const q=gridToWorld(r,c,{});
        const fx=-dc,fz=-dr;
        const cx=q.x+dc*1.46,cz=q.z+dr*1.46;
        const wardrobe=new THREE.Group(),mat=style[finish],trim=finish==='metal'?edgeMetal:edgeWood,handle=finish==='metal'?iron:brass;
        const box=(x,y,z,w,h,d,m=mat)=>{
          const mesh=new THREE.Mesh(unit,m);mesh.position.set(x,y,z);mesh.scale.set(w,h,d);wardrobe.add(mesh);
        };
        // Cabinet shell with no solid block inside. Back sits ~10 cm off masonry.
        box(0,.085,0,1.68,.17,.86,trim);
        box(0,2.69,0,1.68,.14,.86,trim);
        box(0,1.42,-.40,1.52,2.54,.08,mat);
        for (const side of [-1,1])box(side*.785,1.42,0,.105,2.56,.86,mat);
        box(0,.20,0,1.48,.075,.78,mat);
        // Two closed panelled doors, with subtle louver ventilation at eye height.
        // Gaps are real geometry: the hidden camera looks out between the slats.
        for(const side of [-1,1]){
          const x=side*.385;
          box(x,.75,.421,.746,1.14,.065,mat);
          box(x,2.175,.421,.746,.90,.065,mat);
          for(const yy of [.75,2.175]){
            const h=yy<1?1.04:.80;
            box(x,yy,.46,.60,h,.022,trim);
            box(x,yy,.479,.53,h-.075,.022,mat);
          }
          for(const xx of [x-.348,x+.348])box(xx,1.49,.427,.055,.35,.069,trim);
          for(let j=0;j<7;j++)box(x,1.34+j*.051,.425,.681,.023,.062,mat);
          box(side*.10,1.13,.49,.065,.205,.065,handle);
          box(side*.10,1.23,.49,.087,.042,.064,handle);
          box(side*.10,1.03,.49,.087,.042,.064,handle);
        }
        box(0,2.77,0,1.75,.045,.90,trim);
        wardrobe.position.set(cx,0,cz);wardrobe.rotation.y=yaw;scene.add(wardrobe);
        const envelopeW=dc?.90:1.75,envelopeD=dc?1.75:.90;
        addPalaceObstacle(cx,cz,envelopeW,envelopeD);
        // Front of the cabinet faces the interior; entry / exit remains on the aisle.
        const exitYaw=Math.atan2(-fx,-fz);
        hideSpots.push({kind:'cupboard',room:getRoomByCell(r,c).id,x:cx,z:cz,viewY:1.515,
          exits:[{x:cx+fx*1.10,z:cz+fz*1.10,yaw:exitYaw}],wall:{r,c,dir}});
      }
    }

    function sanitizeHideSpots() {
      // Exclude any side whose standing exit is obstructed by other room furniture.
      // Do this after all props have been built, before the mission starts.
      for(let i=hideSpots.length-1;i>=0;i--){
        const h=hideSpots[i];
        h.exits=h.exits.filter(e=>!collidesWall(e.x,e.z,.50,false));
        if(!h.exits.length)hideSpots.splice(i,1);
      }
    }

    function createExitGate(x, z) {
      const group = new THREE.Group();
      const doorMat = new THREE.MeshBasicMaterial({ color: 0x991b1b });
      const door = new THREE.Group();
      door.position.set(x, 1.7, z - 1.6);
      const iron=makePalacePBR('metal',{color:0x303135});
      const bronze=makePalacePBR('metal',{color:0x897247});
      function bar(px,py,w,h,depth,material=iron){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,depth),material);m.position.set(px,py,0);door.add(m);}
      for(const side of [-1,1]){
        bar(side*1.65,0,.12,3.4,.17);
        for(let i=0;i<7;i++)bar(side*(.12+i*.24),0,.055,3.2,.09);
        for(const y of [-1.5,-.9,1.02,1.55])bar(side*.86,y,1.65,.095,.15);
      }
      bar(0,0,.18,.36,.22,doorMat);bar(0,-.04,.25,.09,.24,bronze);
      const signMat = new THREE.MeshBasicMaterial({
        map: makePlaqueTex("EXIT LOCKED", "FINAL MISSION ONLY", "#450a0a", "#ef4444", "#fca5a5")
      });
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 0.8), signMat);
      sign.position.set(x, 3.55, z - 1.38);
      group.add(door, sign); scene.add(group);
      exitGate = { door, doorMat, signMat, x, z, unlocked: false };
    }

    // =========================================================================
    // 9. SCULPTED NON-ROBLOX 3D DOSTMAN (~2.35 UNITS TALL)
    // =========================================================================
    function buildMitraman() {
      const root = new THREE.Group();
      const procContainer = new THREE.Group();
      const glbContainer = new THREE.Group();
      glbContainer.visible = false;

      const kurtaMat = new THREE.MeshPhongMaterial({ color: 0xede7da, shininess: 14, specular: 0x222222 });
      const jacketMat = new THREE.MeshPhongMaterial({ map: makeKurtaJacketTex(), shininess: 18, specular: 0x222222 });
      const shoeMat = new THREE.MeshPhongMaterial({ color: 0x1c1917, shininess: 38 });
      const skinMat = new THREE.MeshPhongMaterial({ color: 0xdab69c, shininess: 18 });
      const beardMat = new THREE.MeshPhongMaterial({ color: 0xf1f5f9, shininess: 14 });
      const goldMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
      const chromeMat = new THREE.MeshPhongMaterial({ color: 0xd4d4d8, shininess: 80, specular: 0xffffff });
      const faceMat = new THREE.MeshPhongMaterial({ map: makeMitramanFaceTex(), shininess: 18 });

      // Smooth Capsule Legs + Dark Leather Shoes
      const makeLeg = (sx) => {
        const hip = new THREE.Group(); hip.position.set(sx * 0.16, 0.96, 0);
        const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.36, 8, 12), kurtaMat); thigh.position.y = -0.24;
        const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.36, 8, 12), kurtaMat); calf.position.y = -0.66;
        const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.16, 6, 10), shoeMat);
        shoe.rotation.x = Math.PI * 0.5; shoe.position.set(0, -0.90, 0.06);
        hip.add(thigh, calf, shoe);
        return hip;
      };
      const legL = makeLeg(-1), legR = makeLeg(1);

      // Tailored Kurta & Nehru Jacket Torso via LatheGeometry
      const body = new THREE.Group(); body.position.y = 0.95;
      const torsoPts = [
        new THREE.Vector2(0.01, -0.26),
        new THREE.Vector2(0.32, -0.24), // Flared kurta hem
        new THREE.Vector2(0.27, 0.15),  // Tapered waist
        new THREE.Vector2(0.33, 0.62),  // Broad chest/shoulders
        new THREE.Vector2(0.22, 0.84),
        new THREE.Vector2(0.13, 0.92),  // Mandarin collar
        new THREE.Vector2(0.11, 0.98)
      ];
      const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 18), jacketMat);
      torso.scale.set(1.12, 1.0, 0.72);
      torso.rotation.y = Math.PI; // Align button placket forward (+Z)
      body.add(torso);

      // Smooth Capsule Articulated Arms + Golden Mic (Right) & Dangling Brass Key (Left)
      const makeArm = (sx, isRight) => {
        const sh = new THREE.Group(); sh.position.set(sx * 0.37, 0.76, 0);
        const shBall = new THREE.Mesh(new THREE.SphereGeometry(0.105, 10, 10), kurtaMat);
        const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.082, 0.28, 8, 10), kurtaMat); upper.position.y = -0.22;
        const elbow = new THREE.Group(); elbow.position.y = -0.40;
        const lower = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.26, 8, 10), kurtaMat); lower.position.y = -0.18;
        const hand = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 10), skinMat); hand.position.y = -0.35;
        elbow.add(lower, hand);
        if (isRight) {
          // Detailed Golden Mic with Chrome Grill
          const micHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.022, 0.28, 10), goldMat);
          micHandle.rotation.x = Math.PI * 0.38; micHandle.position.set(0, -0.34, 0.12);
          const micHead = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), chromeMat);
          micHead.position.set(0, -0.26, 0.23);
          elbow.add(micHandle, micHead);
          elbow.rotation.x = -0.45;
        } else {
          // Dangling Brass Key on a Ring
          const keyRing = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.02, 6, 12), goldMat); keyRing.position.set(0, -0.42, 0.06);
          const keyShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.22, 6), goldMat); keyShaft.position.set(0, -0.56, 0.06);
          elbow.add(keyRing, keyShaft);
        }
        sh.add(shBall, upper, elbow);
        return { sh, elbow };
      };
      const armL = makeArm(-1, false);
      const armR = makeArm(1, true);
      body.add(armL.sh, armR.sh);

      // Sculpted Organic Head, Volumetric White Hair, Contoured Beard & Metallic Spectacles
      const headGroup = new THREE.Group(); headGroup.position.y = 1.18;
      const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 16), faceMat);
      cranium.scale.set(0.92, 1.08, 0.96);
      cranium.rotation.y = -Math.PI * 0.5; // Center painted portrait on +Z face

      // Sculpted Nose
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.095, 8), skinMat);
      nose.rotation.x = Math.PI * 0.42; nose.position.set(0, -0.01, 0.215);

      // Metallic Wire-Rim Spectacles
      const specL = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.008, 6, 16), chromeMat); specL.position.set(-0.072, 0.035, 0.195);
      const specR = specL.clone(); specR.position.x = 0.072;
      const specBridge = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.01, 0.01), chromeMat); specBridge.position.set(0, 0.035, 0.20);

      // Swept-back Volumetric White Hair
      const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.228, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.54), beardMat);
      hairCap.position.set(0, 0.04, -0.02); hairCap.rotation.x = -0.22;
      const sideLockL = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.14, 6, 8), beardMat); sideLockL.position.set(-0.18, 0.03, -0.03);
      const sideLockR = sideLockL.clone(); sideLockR.position.x = 0.18;

      // Full Contoured Sculpted White Beard & Mustache
      const beardChin = new THREE.Mesh(new THREE.SphereGeometry(0.195, 16, 12), beardMat);
      beardChin.scale.set(0.96, 0.85, 0.82); beardChin.position.set(0, -0.14, 0.06);
      const stacheL = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.08, 6, 8), beardMat);
      stacheL.rotation.z = Math.PI * 0.42; stacheL.position.set(-0.055, -0.055, 0.185);
      const stacheR = stacheL.clone(); stacheR.rotation.z = -Math.PI * 0.42; stacheR.position.x = 0.055;

      headGroup.add(cranium, nose, specL, specR, specBridge, hairCap, sideLockL, sideLockR, beardChin, stacheL, stacheR);
      body.add(headGroup);

      procContainer.add(legL, legR, body);
      root.add(procContainer, glbContainer);

      // Spinning Golden Sparkle Halo Ring (Camera Flash Pose)
      const sparkleGroup = new THREE.Group(); sparkleGroup.position.y = 2.48;
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI * 2) / 6;
        const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), goldMat);
        star.position.set(Math.cos(a) * 0.56, 0, Math.sin(a) * 0.56);
        sparkleGroup.add(star);
      }
      sparkleGroup.visible = false;

      // Subtle warm/crimson aura PointLight
      const glow = new THREE.PointLight(0xdc2626, 2.5, 12, 1.4);
      glow.position.set(0, 1.85, 0.45);
      root.add(sparkleGroup, glow);
      scene.add(root);

      enemy = {
        root, procContainer, glbContainer, body, headGroup, legL, legR, armL, armR, glow, sparkleGroup,
        hasGLB: false, useGLB: false, mixer: null,
        x: 0, z: 0, yaw: 0,
        state: 'patrol', wpIdx: 0, targetX: 0, targetZ: 0,
        chaseTimer: 0, stateTimer: 0, poseTimer: 0,
        animPhase: 0, stepTimer: 0, hbTimer: 0, subTimer: 3,
        sawPlayerHide: false
      };
    }

    function attachMitramanGLB(gltf, label) {
      if (!enemy) return;
      const fitted = fitModel(gltf.scene, 2.15);
      if (enemy.animator) enemy.animator.dispose();
      enemy.glbContainer.clear();
      enemy.glbContainer.add(fitted);
      enemy.animator = new CharacterAnimator(gltf.scene, gltf.animations);
      enemy.detail?.dispose();enemy.detail=new CharacterDetail(gltf.scene);
      enemy.animator.play('Idle');
      enemy.clips = gltf.animations || [];
      enemy.hasGLB = true;
      enemy.useGLB = true;
      enemy.procContainer.visible = false;
      enemy.glbContainer.visible = true;
    }

    // =========================================================================
    // 10. CAMERA FLASH STUN (3 PIPS), INTERACTION & JUMPSCARE
    // =========================================================================
    function updateFlashPipsUI() {
      for (let i = 0; i < 4; i++) {
        const pip = document.getElementById(`pip-${i}`);
        pip.classList.toggle('hidden',i>=profile.charges);
        pip.className = (i>=profile.charges?'hidden ':'' )+(i < player.flashCharges
          ? 'w-2.5 h-2 rounded-sm bg-sky-400 shadow-[0_0_6px_#38bdf8]'
          : 'w-2.5 h-2 rounded-sm bg-zinc-700');
      }
      elTouchSnap.className = player.flashCharges > 0
        ? 'ergo-btn snap-ready w-full py-2 px-2.5 justify-between text-[11px]'
        : 'ergo-btn opacity-55 w-full py-2 px-2.5 justify-between text-[11px]';
    }

    function triggerCameraFlashStun() {
      if(gameState!=='playing'||player.isHidden||cctvActive)return;
      if(campaign.task?.kind==='photo'){const it=campaignInteraction();if(it?.type==='campaign'){const task=campaign.task;startCameraAction(()=>{if(campaign.task===task)interactCampaign(it.obj,true);});return;}}
      if(player.flashCharges<=0){showToast('📸 SNAP recharging...');return;}
      startCameraAction(performCameraFlashStun);
    }
    function performCameraFlashStun() {
      if (gameState !== 'playing' || player.isHidden || cctvActive) return;
      if(campaign.task?.kind==='photo'){const it=campaignInteraction();if(it?.type==='campaign'){interactCampaign(it.obj,true);return;}}
      if (player.flashCharges <= 0) {
        showToast('📸 SNAP recharging...');
        return;
      }
      player.flashCharges--;
      if (amaanChar.useGLB && amaanChar.animator && !amaanChar.reporter) amaanChar.animator.trigger("Flash");
      updateFlashPipsUI();
      elCamFlash.style.opacity = '0.92';
      setTimeout(() => { elCamFlash.style.opacity = '0'; }, 180);

      const dx = enemy.x - player.x, dz = enemy.z - player.z;
      const dist = Math.hypot(dx, dz);
      const fwdX = -Math.sin(player.yaw), fwdZ = -Math.cos(player.yaw);
      const dot = dist > 0.01 ? (dx * fwdX + dz * fwdZ) / dist : 1;

      if (dist <= 16.5 && dot > 0.45 && hasLOS(player.x, player.z, enemy.x, enemy.z)) {
        player.photosSnapped++;
        sound.playCameraShutter(true);
        elShutterFrame.style.opacity = '1';
        setTimeout(() => { elShutterFrame.style.opacity = '0'; }, 850);
        enemy.state = 'posing'; enemy.poseTimer = profile.stun;enemy.tracker?.observe(player.x,player.z,player.elapsedTime,'sight');
        enemy.sparkleGroup.visible = false;
        const playedPose = voiceEngine.playLine('pose', dist);
        if(!playedPose&&!voiceEngine.isPlaying)showSubtitle(SUBTITLES_POSING[(Math.random() * SUBTITLES_POSING.length) | 0]);
        showToast('📸 DOSTMAN STUNNED! POSING FOR '+profile.stun+'s!');
        triggerPhoneEvent('first_snap', 'editor', 'Chief News Editor', 'OMG WHAT A SHOT Amaan! Front page ready! 🔥');
        const before=campaign.step;if(campaign.event('snap'))afterCampaignChange(before);
      } else {
        sound.playCameraShutter(false);
        showToast('📸 Flash missed — face Dostman!');
      }
    }

    // =========================================================================
    // 3.0 CAMPAIGN WORLD: grounded mission props, local checkpoint and timed tasks
    // =========================================================================
    function stationPlacement(room,r,c){
      const candidates=[];
      const offsets=[[1.35,1.35],[-1.35,1.35],[1.35,-1.35],[-1.35,-1.35],[1.16,1.38],[-1.16,-1.38]];
      for(let rr=1;rr<ROWS-1;rr++)for(let cc=1;cc<COLS-1;cc++){
        if(isWall(rr,cc)||getRoomByCell(rr,cc).id!==room||isSafeCell(rr,cc))continue;
        const p=gridToWorld(rr,cc,{});
        for(const [dx,dz] of offsets)candidates.push({x:p.x+dx,z:p.z+dz,center:p,score:Math.abs(rr-r)+Math.abs(cc-c)});
      }
      candidates.sort((a,b)=>a.score-b.score);
      for(const q of candidates){
        // Keep every existing center route and hiding exit untouched.
        if(collidesWall(q.x,q.z,.52,false)||hideSpots.some(h=>h.exits.some(e=>Math.hypot(e.x-q.x,e.z-q.z)<1.55)))continue;
        if(roomDoors.some(d=>Math.hypot(d.x-q.x,d.z-q.z)<2.3))continue;
        if(Math.hypot(q.center.x-q.x,q.center.z-q.z)>2.6)continue;
        let clear=true;
        for(let n=0;n<=10;n++){
          const t=n/10*.55;
          if(collidesWall(q.center.x+(q.x-q.center.x)*t,q.center.z+(q.z-q.center.z)*t,.48,false)){clear=false;break;}
        }
        if(clear)return q;
      }
      throw new Error('No reachable station in '+room);
    }
    function buildCampaignStations(){
      const material=(n,sh=15)=>new THREE.MeshPhongMaterial({color:n,shininess:sh,specular:0x282828});
      const wood=material(0x554031),metal=material(0x596168,40),dark=material(0x22272b),paper=material(0xc9bca1),brass=material(0xb99b56,35),red=material(0x8b4234),green=material(0x37634d);
      for(const [id,[room,r,c,label,shape]] of Object.entries(STATIONS)){
        const q=stationPlacement(room,r,c),root=new THREE.Group(),prop=new THREE.Group();root.position.set(q.x,0,q.z);prop.position.y=.78;
        const add=(to,geo,mat,x,y,z)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);to.add(m);return m;};
        const box=(to,w,h,d,mat,x,y,z)=>add(to,new THREE.BoxGeometry(w,h,d),mat,x,y,z);
        const cyl=(to,a,b,h,mat,x,y,z)=>add(to,new THREE.CylinderGeometry(a,b,h,12),mat,x,y,z);
        // Solid compact utility stand; no light pillars or suspended items.
        box(root,.67,.72,.65,shape==='stove'||shape==='panel'?metal:wood,0,.36,0);
        box(root,.74,.06,.72,dark,0,.75,0);
        box(root,.46,.08,.015,brass,0,.60,.332);
        root.add(prop);
        let steam=[],liquid=null;
        if(shape==='stove'){
          box(prop,.59,.11,.54,dark,0,.055,0);cyl(prop,.17,.19,.06,metal,0,.14,0);
          const pot=cyl(prop,.20,.17,.22,metal,0,.27,0);cyl(prop,.196,.196,.012,dark,0,.385,0);
          liquid=cyl(prop,.183,.183,.012,material(0x9a612b),0,.393,0);box(prop,.24,.037,.035,dark,.27,.27,0);
          for(let j=0;j<7;j++){const sm=new THREE.MeshBasicMaterial({color:0xd7ddd8,transparent:true,opacity:0,depthWrite:false});const m=add(prop,new THREE.SphereGeometry(.05,7,5),sm,0,.42,0);m.visible=false;steam.push(m);}
        }else if(shape==='file'||shape==='case'){
          box(prop,.48,.06,.36,shape==='case'?dark:paper,0,.03,0);box(prop,.42,.02,.30,shape==='case'?red:wood,0,.075,0);
          for(let i=0;i<3;i++)box(prop,.26,.003,.025,shape==='case'?brass:paper,0,.088,-.08+i*.055);
        }else if(shape==='fuse'||shape==='cell'){
          const f=cyl(prop,.095,.095,.31,shape==='cell'?green:paper,0,.11,0);f.rotation.z=Math.PI/2;
          for(const x of [-.13,.13]){const end=cyl(prop,.102,.102,.05,brass,x,.11,0);end.rotation.z=Math.PI/2;}
        }else if(shape==='key'){
          box(prop,.25,.035,.045,brass,.055,.028,0);box(prop,.045,.035,.10,brass,.15,.028,.035);
          const loop=add(prop,new THREE.TorusGeometry(.063,.018,6,12),brass,-.10,.026,0);loop.rotation.x=-Math.PI/2;
        }else if(shape==='terminal'||shape==='panel'||shape==='recorder'){
          box(prop,.49,.23,.42,dark,0,.115,0);box(prop,.35,.11,.015,green,0,.155,.218);
          for(let i=0;i<3;i++)box(prop,.06,.04,.016,i===1?red:brass,-.14+i*.14,.055,.22);
          if(shape==='recorder'){let a=cyl(prop,.017,.017,.39,metal,.17,.35,-.15);a.rotation.z=-.28;}
        }else if(shape==='tripod'){
          for(let i=0;i<3;i++){const a=i*Math.PI*2/3;let l=cyl(prop,.02,.023,.62,metal,Math.sin(a)*.11,.29,Math.cos(a)*.11);l.rotation.z=Math.sin(a)*.22;l.rotation.x=Math.cos(a)*.22;}
          box(prop,.26,.09,.20,dark,0,.59,0);
        }else if(shape==='mic'){
          const v=cyl(prop,.055,.055,.27,dark,0,.08,0);v.rotation.z=Math.PI/2;
          add(prop,new THREE.SphereGeometry(.079,10,8),metal,-.14,.08,0);
        }else if(shape==='cable'||shape==='charger'){
          const coil=add(prop,new THREE.TorusGeometry(.13,.026,6,16),dark,-.02,.035,0);coil.rotation.x=-Math.PI/2;
          box(prop,.12,.08,.10,metal,.15,.04,0);
        }else if(shape==='tape'){
          box(prop,.39,.06,.25,dark,0,.03,0);box(prop,.30,.008,.14,paper,0,.064,0);
          for(const x of [-.09,.09])cyl(prop,.032,.032,.008,brass,x,.073,0);
        }else if(shape==='bell'){
          cyl(prop,.13,.15,.045,dark,0,.023,0);const b=add(prop,new THREE.SphereGeometry(.12,12,8),brass,0,.098,0);b.scale.y=.65;cyl(prop,.035,.035,.035,metal,0,.191,0);
        }
        scene.add(root);addPalaceObstacle(q.x,q.z,.69,.68);
        campaignStations.set(id,{id,label,room,x:q.x,z:q.z,approach:q.center,root,prop,steam,liquid});
      }
    }
    function activeCampaignTargets(){
      const task=campaign.task;if(!task)return [];
      if(task.kind==='original')return missionItems.filter(t=>!t.collected);
      if(task.kind==='observe')return [{...gridToWorld(39,20,{}),label:'CCTV · Security'},{...gridToWorld(39,28,{}),label:'CCTV · Control Annex'}];
      if(task.kind==='snap')return campaignSighting?[{...campaignSighting,label:'Last camera sighting'}]:[];
      if(task.kind==='escape')return [{x:exitGate.x,z:exitGate.z,label:'North Exit'}];
      if(task.kind==='call')return [];
      return campaign.pending.map(id=>campaignStations.get(id)).filter(Boolean);
    }
    function nearStation(q,range=2.65){return q&&!player.isHidden&&Math.hypot(player.x-q.x,player.z-q.z)<=range&&hasLOS(player.x,player.z,q.x,q.z);}
    function refreshCampaignWorld(){
      const task=campaign.task,needed=new Set(campaign.pending);
      for(const t of missionItems){t.collected=!(task?.kind==='original'&&needed.has(t.id));t.mesh.visible=!t.collected;}
      for(const [id,q] of campaignStations){
        const reusable=['stove','annex_upload','generator_panel','lounge_case','radio_panel','lounge_charge','press_recorder','bell','radio_decoy'].includes(id);
        q.prop.visible=reusable||needed.has(id);
        for(const m of q.steam)m.visible=false;
      }
      const unlocked=task?.kind==='escape'||(campaign.index===9&&campaign.complete);
      if(exitGate&&exitGate.unlocked!==unlocked){
        exitGate.unlocked=unlocked;exitGate.doorMat.color.setHex(unlocked?0x10b981:0x991b1b);
        exitGate.signMat.map=makePlaqueTex(unlocked?'EXIT UNLOCKED':'EXIT LOCKED',unlocked?'ESCAPE NOW!':'FINAL MISSION ONLY',unlocked?'#022c22':'#450a0a',unlocked?'#34d399':'#ef4444',unlocked?'#6ee7b7':'#fca5a5');exitGate.signMat.needsUpdate=true;
      }
      if(campaign.blackout&&cctvActive)closeCCTV(false);
    }
    // Four-second contextual reveal. The one-line objective and critical progress
    // remain visible, and tapping the mission line always restores navigation.
    let hudBriefUntil=-Infinity,hudBriefRoom='';
    function revealHudBrief(now=performance.now()){
      hudBriefUntil=now+4200;
      const panel=document.getElementById('hud-left');
      panel.classList.add('hud-expanded');document.getElementById('hud-task').setAttribute('aria-expanded','true');
    }
    function updateImmersionHUD(now){
      if(hudBriefRoom!==player.currentRoomId){hudBriefRoom=player.currentRoomId;revealHudBrief(now);}
      const expanded=now<hudBriefUntil,panel=document.getElementById('hud-left');
      if(panel.classList.contains('hud-expanded')!==expanded){
        panel.classList.toggle('hud-expanded',expanded);
        document.getElementById('hud-task').setAttribute('aria-expanded',String(expanded));
      }
      const threat=player.inSafeRoom||enemy.state==='chase'||enemy.state==='investigate'||elSignalStatus.textContent==='NEAR';
      document.getElementById('hud-signal').classList.toggle('hud-threat',threat);
      document.getElementById('stamina-meter').classList.toggle('stamina-rested',player.stamina>=99.8&&!player.sprinting&&!player.exhausted);
    }
    function hudMissionLine(task,index,n,total){
      const prefix=String(index+1).padStart(2,'0')+' · ';
      if(!task)return prefix+(campaign.complete?'Complete':'Failed');
      if(['original','collect','photo'].includes(task.kind))return prefix+(task.kind==='photo'?'Photo ':'Collect ')+n+'/'+total;
      const short={stove:'Brew chai',annex_upload:'Upload evidence',generator_panel:'Restore power',lounge_case:'Unlock case',press_recorder:'Set recorder',radio_panel:'Repair radio',lounge_charge:'Charge phone'};
      return prefix+(task.kind==='hold'?(short[task.ids[0]]||task.verb):({observe:'CCTV sighting',snap:'SNAP Dostman',record:'Record interview',call:'Call Mummy',escape:'Escape north gate'})[task.kind]||task.text);
    }
    function updateMissionUI(){
      const task=campaign.task,chapter=campaign.chapter;
      document.getElementById('hud-chapter').textContent=String(campaign.index+1).padStart(2,'0')+'/10 · '+chapter.title.toUpperCase();
      if(!task){elChecklist.textContent=campaign.complete?'MISSION COMPLETE':'MISSION FAILED';document.getElementById('hud-task').textContent=hudMissionLine(null,campaign.index,0,0);revealHudBrief();return;}
      const total=task.ids.length,n=total-campaign.pending.length;
      const names=activeCampaignTargets().map(t=>t.label);
      elChecklist.textContent=task.kind==='original'||task.kind==='collect'||task.kind==='photo'?n+'/'+total+' · '+names.join(' · '):task.text;
      document.getElementById('hud-task').textContent=hudMissionLine(task,campaign.index,n,total);
      document.getElementById('hud-task').title=task.text+' · Tap for navigation';
      document.getElementById('hud-task').setAttribute('aria-label',task.text+(total?' · '+n+'/'+total:'')+' · Show mission details');revealHudBrief();
      document.getElementById('pause-mission-title').textContent=(campaign.index+1)+'/10 · '+chapter.title;
      document.getElementById('pause-mission-task').textContent=task.text+(names.length?' — '+names.join(', '):'');
    }
    function updateCampaignProgress(){
      const task=campaign.task,a=campaign.action,el=document.getElementById('mission-progress'),text=document.getElementById('mission-progress-text'),bar=document.getElementById('mission-progress-fill');
      let value=0,label='';
      if(a){value=a.time/a.total;label=task.verb+' · '+Math.max(0,a.total-a.time).toFixed(1)+'s · MOVE AWAY TO CANCEL'+(campaign.remainingTime!==null?' · '+Math.ceil(campaign.remainingTime)+'s LEFT':'');}
      else if(task?.kind==='record'){value=campaign.recorded/task.seconds;label=(recordSignal?'● RECORDING':'WAITING FOR DOSTMAN')+' · '+campaign.recorded.toFixed(1)+' / 15s';}
      else if(task?.kind==='observe'&&cctvActive){value=campaign.observed/task.seconds;label='CCTV SIGHTING · '+campaign.observed.toFixed(1)+' / '+task.seconds+'s';}
      else if(campaign.remainingTime!==null){value=campaign.remainingTime/campaign.chapter.limit;label='EVIDENCE TIMER · '+Math.ceil(campaign.remainingTime)+'s';}
      el.classList.toggle('hidden',!label||cctvActive);text.textContent=label;bar.style.width=(Math.max(0,Math.min(1,value))*100)+'%';
      document.getElementById('cctv-mission-status').textContent=task?.kind==='observe'?label:'';
    }
    function missionNoise(x,z,radius,kind='work'){
      lastFootstep={id:++footstepSerial,x,z,time:player.elapsedTime,radius,kind};
    }
    function stopBrew(){try{brewAudio?.pause();if(brewAudio)brewAudio.currentTime=0;}catch{}}
    function cancelTimedTask(message=true){
      if(!campaign.cancel())return;stopBrew();if(message)showToast('Action interrupted · use again to retry');updateCampaignProgress();
    }
    function updateBrewVisual(now){
      const q=campaignStations.get('stove');if(!q)return;const active=campaign.action?.id==='stove'&&gameState==='playing';
      q.steam.forEach((m,i)=>{m.visible=active;if(active){const t=(now*.0006+i/7)%1;m.position.set(Math.sin(t*5+i)*.055,.42+t*.55,Math.cos(t*3+i)*.045);m.scale.setScalar(.55+t*1.7);m.material.opacity=(1-t)*.4;}});
    }
    function persistChapter(index,finished=false){
      checkpoint={index,unlocked:Math.max(index,checkpoint.unlocked),finished:finished||checkpoint.finished};
      modeSaves.set(mode,checkpoint);checkpointSaved=saveCheckpoint(checkpointStorage,checkpoint,mode);refreshCampaignMenu();
    }
    function refreshCampaignMenu(){
      document.getElementById('menu-start-label').textContent=checkpoint.finished?'REPLAY CAMPAIGN':checkpoint.index?'CONTINUE MISSION':'START CAMPAIGN';
      document.getElementById('menu-start-sub').textContent=profile.label.toUpperCase()+' · '+(checkpoint.finished?'All chapters unlocked':('Chapter '+(checkpoint.index+1)+'/10 · '+CHAPTERS[checkpoint.index].title));
      document.getElementById('mode-completion').textContent=checkpoint.finished?'✓ '+profile.label.toUpperCase()+' COMPLETE':'';
      const list=document.getElementById('chapter-list');list.replaceChildren();
      CHAPTERS.forEach((c,i)=>{const b=document.createElement('button');b.type='button';b.className='chapter-select';b.disabled=i>checkpoint.unlocked;b.innerHTML='<span>'+String(i+1).padStart(2,'0')+'</span><div><strong></strong><small></small></div><b>'+(b.disabled?'LOCKED':i<checkpoint.unlocked||checkpoint.finished?'REPLAY':'PLAY')+'</b>';b.querySelector('strong').textContent=c.title;b.querySelector('small').textContent=c.difficulty;b.onclick=()=>{document.getElementById('modal-chapters').classList.add('hidden');startMission(i,{intro:i===0});};list.appendChild(b);});
    }
    function afterCampaignChange(previousStep){
      stopBrew();refreshCampaignWorld();updateMissionUI();updateCampaignProgress();
      if(campaign.complete){
        const completed=campaign.index;
        if(completed===CHAPTERS.length-1){
          persistChapter(completed,true);
          document.getElementById('victory-time').textContent=formatTime(sessionTime);
          document.getElementById('victory-photos').textContent=String(sessionPhotos+player.photosSnapped);
          document.getElementById('victory-mode').textContent=profile.label.toUpperCase();
          document.getElementById('victory-deaths').textContent=String(deaths);sound.playPickupChime();beginCinematic('outro',()=>setScreen('victory'));return;
        }
        persistChapter(completed+1);
        document.getElementById('chapter-complete-name').textContent=campaign.chapter.title;
        document.getElementById('chapter-complete-msg').textContent=campaign.chapter.done;
        document.getElementById('chapter-next-title').textContent='MISSION '+(completed+2)+' · '+CHAPTERS[completed+1].title;
        document.getElementById('chapter-next-brief').textContent=(completed+1===8?CHAPTERS[8].brief.replace('150 seconds',profile.limit+' seconds'):CHAPTERS[completed+1].brief);
        document.getElementById('chapter-save-status').textContent=checkpointSaved?'Checkpoint saved on this device.':'Checkpoint retained for this session.';
        sound.playPickupChime();setScreen('chapter');return;
      }
      if(previousStep!==campaign.step){sound.playPickupChime();showToast('Next: '+campaign.task.text);if(!campaign.offline)pushPhoneMessage('editor','Chief News Editor',campaign.task.text);}
    }
    function startChapterInPlace(){
      const next=campaign.index+1;if(next>=CHAPTERS.length)return;
      campaign.start(next);campaignSighting=null;recordSignal=false;noiseClock=0;
      refreshCampaignWorld();updateMissionUI();updateCampaignProgress();
      setScreen('playing');if(!campaign.offline)pushPhoneMessage('editor','Chief News Editor',campaign.chapter.brief);else pushPhoneMessage('group','System','Radio connection lost. Follow the mission objectives.',true);
      requestLock();
    }
    function interactCampaign(q,cameraReady=false){
      const task=campaign.task;if(!task||!nearStation(q))return;
      if(task.kind==='photo'&&!cameraReady){startCameraAction(()=>{if(campaign.task===task)interactCampaign(q,true);});return;}
      const before=campaign.step;
      if(task.kind==='collect'||task.kind==='photo'){
        if(task.kind==='photo'){sound.playCameraShutter(false);elCamFlash.style.opacity='.55';setTimeout(()=>elCamFlash.style.opacity='0',160);player.photosSnapped++;}
        else sound.playPickupChime();
        if(campaign.finishId(q.id)){showToast((task.kind==='photo'?'Photographed ':'Collected ')+q.label);afterCampaignChange(before);}
      }else if(task.kind==='hold'&&campaign.begin(q.id)){
        noiseClock=0;missionNoise(q.x,q.z,task.noise||12);sound.playClick();
        if(q.id==='stove'&&!sound.muted){try{if(!brewAudio)brewAudio=new Audio('./audio/mkr30_chai.mp3?v=3.0');brewAudio.volume=.65*sound.effectsVolume;brewAudio.currentTime=0;brewAudio.play().catch(()=>{});}catch{}}
        showToast(task.verb+' — stay close to the station');updateCampaignProgress();
      }
    }
    function tickCampaign(dt,now){
      const task=campaign.task;if(!task)return;
      campaign.tick(dt);
      if(campaign.failed){
        stopBrew();document.getElementById('gameover-title').textContent='Time ran out';document.getElementById('gameover-message').textContent='Retry this chapter from its checkpoint.';setScreen('gameover');return;
      }
      const before=campaign.step;
      if(campaign.action){
        const a=campaign.action,q=campaignStations.get(a.id);if(!nearStation(q)||cctvActive){cancelTimedTask();return;}
        noiseClock+=dt;if(noiseClock>=1.35){noiseClock=0;missionNoise(q.x,q.z,task.noise||12);}
        if(campaign.hold(dt,true)){showToast(a.id==='stove'?'Chai is ready!':'Action complete');afterCampaignChange(before);}
      }else if(task.kind==='observe'&&cctvActive){
        cctvCamera.updateMatrixWorld(true);
        const v=new THREE.Vector3(enemy.x,1.15,enemy.z).project(cctvCamera);
        const o=cctvCamera.position,d=Math.hypot(enemy.x-o.x,enemy.z-o.z);
        const visible=d<45&&v.z>=-1&&v.z<=1&&Math.abs(v.x)<.93&&Math.abs(v.y)<.93&&hasLOS(o.x,o.z,enemy.x,enemy.z);
        if(visible){campaignSighting={x:enemy.x,z:enemy.z};if(campaign.event('observe',dt)){closeCCTV(true);showToast('Sighting confirmed! Follow the last recorded position.');afterCampaignChange(before);}}
        else campaign.observed=Math.max(0,campaign.observed-dt*.4);
      }else if(task.kind==='record'){
        const q=campaignStations.get('press_recorder'),g=worldToGrid(enemy.x,enemy.z,{});
        recordSignal=getRoomByCell(g.r,g.c).id==='press'&&Math.hypot(enemy.x-q.x,enemy.z-q.z)<15&&hasLOS(q.x,q.z,enemy.x,enemy.z);
        if(recordSignal&&campaign.event('record',dt)){showToast('Interview captured!');afterCampaignChange(before);}
      }
      updateCampaignProgress();
    }
    function campaignInteraction(){
      const task=campaign.task;if(!task)return null;
      if(campaign.action)return {type:'cancel_task',label:'[E] Cancel '+task.verb,btnLabel:'CANCEL ACTION'};
      if(['collect','photo','hold'].includes(task.kind)){
        const list=activeCampaignTargets().filter(q=>nearStation(q)).sort((a,b)=>Math.hypot(a.x-player.x,a.z-player.z)-Math.hypot(b.x-player.x,b.z-player.z));
        if(list[0]){const q=list[0],verb=task.kind==='hold'?task.verb:task.kind==='photo'?'PHOTO':'GRAB';return {type:'campaign',label:'[E] '+verb+' '+q.label,btnLabel:verb+' '+q.label.toUpperCase(),obj:q};}
      }
      return null;
    }
    function decoyInteraction(){
      if(campaign.cooldown>0)return null;
      for(const id of ['bell','radio_decoy']){const q=campaignStations.get(id);if(nearStation(q,1.8))return {type:'decoy',label:'[E] Activate '+q.label,btnLabel:'DISTRACT',obj:q};}
      return null;
    }

    function resetGame() {
      cancelCameraAction();amaanChar.reporter?.reset();
      stopBrew();clearTimeout(callTimer);callTimer=null;campaignSighting=null;recordSignal=false;noiseClock=0;
      // Chapter 1 arrives inside the same North Gate used by the finale.
      const spawn=campaign.index===0?gridToWorld(2,20,{}):{x:player.spawnX,z:player.spawnZ};
      player.x=spawn.x;player.z=spawn.z;
      player.yaw=campaign.index===0?Math.PI:0;player.pitch=0;
      player.stamina = 100; player.battery = 100;
      player.exhausted=false;player.sprinting=false;player.releasedRun=true;clearMovement();
      elStaminaBar.className="h-full bg-amber-400 transition-colors";elStaminaLabel.textContent="STAMINA";
      player.flashlightOn = true;
      player.flashCharges = profile.charges; player.flashRechargeTimer = 0;
      player.isHidden = false; player.hiddenSpot = null; player.hiddenExit = null;
      player.inSafeRoom = false; player.currentRoomId = 'central';
      player.photosSnapped = 0; player.elapsedTime = 0;nextAmbientEvent=25+Math.random()*20;ambientDimUntil=0;player.wasMoving=false;player.stepTimer=0;lastFootstep=null;footstepSerial=0;
      voiceEngine.stop();voiceEngine.resetLines();Object.keys(voiceEngine.lastPlayed).forEach(k=>voiceEngine.lastPlayed[k]=-99);
      camera.up.set(0, 1, 0); camera.rotation.set(0, 0, 0, 'YXZ');

      torchSpot.intensity = 19;
      torchCore.intensity = 1.15;
      updateTorchUI(); updateFlashPipsUI();
      elHiddenBadge.classList.add('hidden'); elSafeBanner.classList.add('hidden');
      elPosingBanner.classList.add('hidden'); elSafeVignette.style.opacity = '0';
      elHideOverlay.style.opacity = '0'; elHideOverlay.removeAttribute('data-kind'); elDanger.style.opacity = '0';
      elSubBox.classList.add('hidden'); elJumpscare.style.display = 'none';

      missionItems.forEach(t => { t.collected = false; t.mesh.visible = true; });
      exitGate.unlocked = false;
      exitGate.doorMat.color.setHex(0x991b1b);
      exitGate.signMat.map = makePlaqueTex("EXIT LOCKED", "FINAL MISSION ONLY", "#450a0a", "#ef4444", "#fca5a5");
      exitGate.signMat.needsUpdate = true;

      gridToWorld(18, 20, _tmpW);
      enemy.x = _tmpW.x; enemy.z = _tmpW.z;
      enemy.root.position.set(enemy.x, 0, enemy.z);
      enemyNav?.reset();enemy.state = 'patrol'; enemy.wpIdx = 0;enemy.tracker=new EnemyTracker();enemy.searchQueue=[];enemy.pressWait=0;sound.setThreat('patrol');
      if (enemy.animator) { enemy.animator.oneShot = 0; enemy.animator.play('Idle', false, true); }
      if (amaanChar.animator) { amaanChar.animator.oneShot = 0; amaanChar.animator.play('Idle', false, true); }
      enemy.chaseTimer = 0; enemy.stateTimer = 0; enemy.poseTimer = 0;enemy.heardNoiseId=0;enemy.searchTravel=0;enemy.targetX=enemy.x;enemy.targetZ=enemy.z;
      enemy.sparkleGroup.visible = false; enemy.sawPlayerHide = false; enemy.subTimer = 3.0;

      resetPhone();
      elRoomName.textContent = ROOMS.central.name;
      resetRoomDoors();
      refreshCampaignWorld();updateMissionUI();updateCampaignProgress();
    }

    function updateTorchUI() {
      const pct = Math.round(player.battery);
      elTorchSub.textContent = player.flashlightOn ? `ON · ${pct}%` : pct<100?`OFF · ${pct}%`:'OFF';
      elTouchTorch.className = player.flashlightOn
        ? 'ergo-btn torch-on py-2.5 px-1.5 flex-col gap-0.5 text-[10px]'
        : 'ergo-btn py-2.5 px-1.5 flex-col gap-0.5 text-[10px] opacity-75';
    }

    function setScreen(state) {
      if(state!=='playing'){cancelCameraAction();amaanChar.reporter?.reset();}
      if(state!=='playing'&&cctvActive)closeCCTV(false);
      if(state!=='playing'&&gameState==='playing')clearMovement();
      if(state!=='playing'&&campaign.action)cancelTimedTask(false);
      if(state!=='phone'){clearTimeout(callTimer);callTimer=null;}
      gameState = state;if(state==='playing')revealHudBrief();palaceNPCs?.setActive(['playing','paused','phone'].includes(state));adaptive.reset();if(state==='menu'){voiceEngine.stop();refreshCampaignMenu();}if(state!=='menu'&&state!=='paused'&&editLayout)closeLayout(false);
      sound.setMode(state==='chapter'?'paused':state==='cinematic'?(cinematic?.kind==='outro'?'victory':'playing'):state);
      document.getElementById('screen-chapter').classList.toggle('hidden',state!=='chapter');
      elDisclaimer.classList.toggle('hidden', state !== 'disclaimer');
      elMenu.classList.toggle('hidden', state !== 'menu');
      elHud.classList.toggle('hidden', state !== 'playing' && state !== 'paused' && state !== 'phone');
      elPause.classList.toggle('hidden', state !== 'paused');
      elPhone.classList.toggle('hidden', state !== 'phone');
      elGameOver.classList.toggle('hidden', state !== 'gameover');
      elVictory.classList.toggle('hidden', state !== 'victory');
      syncTouchUIButtons();
      if (state === 'paused') renderPauseMapAndDirectory();
      if (state === 'phone') { document.getElementById('phone-toast').classList.add('hidden'); renderPhoneUI(); }
      if (state !== 'playing' && document.pointerLockElement) document.exitPointerLock();
    }

    function requestLock() {
      if (touchUIEnabled||cctvActive) return;
      try { if (renderer.domElement.requestPointerLock) renderer.domElement.requestPointerLock(); } catch (e) {}
    }

    function prepareCinematic(){
      if(!cinematic)cinematic=new CinematicDirector({scene,actor:amaanChar,enemy,sound,voiceEngine,renderer,spawn:gridToWorld(2,20,{}),gate:exitGate});
      return cinematic.prepare();
    }
    function beginCinematic(kind,done){
      // A cinematic cannot corrupt a checkpoint or stop the player from retrying.
      // If an optional cinematic cannot start on a device, proceed with the game.
      try{
        prepareCinematic();
        if(!cinematic.start(kind,done)){done();return;}
        clearMovement();elDanger.style.opacity='0';elSafeVignette.style.opacity='0';elHideOverlay.style.opacity='0';elSubBox.classList.add('hidden');setScreen('cinematic');syncCinematicMute();
      }catch(e){console.warn('Cinematic unavailable',e);if(cinematic?.active)cinematic.finish();else done();}
    }
    function startMission(index=checkpoint.finished?0:checkpoint.index,{intro=false}={}) {
      if(!Number.isInteger(index)||index<0||index>checkpoint.unlocked||gameState==='cinematic')return;
      if(gameState==='menu'||gameState==='victory'||!sessionRun){deaths=0;sessionTime=0;sessionPhotos=0;sessionRun=true;}
      else if(gameState==='gameover')sessionPhotos+=player.photosSnapped;
      campaign.setMode(mode).start(index);persistChapter(index);sound.unlock();voiceEngine.unlock();resetGame();applyMinimap();
      const play=()=>{setScreen('playing');requestLock();};
      if(index===0&&intro)beginCinematic('intro',play);else play();
    }
    function syncCinematicMute(){
      const btn=document.getElementById('cine-mute');
      btn.textContent=sound.muted?'AUDIO OFF':'AUDIO ON';btn.setAttribute('aria-pressed',String(!sound.muted));
    }

    function toggleFlashlight() {
      if (gameState !== 'playing'||cctvActive) return;
      if (player.isHidden) { showToast('Keep the torch off while hiding'); return; }
      if(!player.flashlightOn&&player.battery<5){showToast('Torch needs to recharge');return;}
      player.flashlightOn = !player.flashlightOn;
      torchSpot.intensity = player.flashlightOn ? 19 : 0;
      torchCore.intensity = player.flashlightOn ? 1.15 : 0;
      updateTorchUI(); sound.playClick();
    }

    function canApproachHideExit(exit, x=player.x, z=player.z) {
      const dx=exit.x-x,dz=exit.z-z;
      const distance=Math.hypot(dx,dz);
      if(distance>1.65||!hasLOS(x,z,exit.x,exit.z))return false;
      const steps=Math.max(1,Math.ceil(distance/.15));
      for(let i=1;i<=steps;i++){
        if(collidesWall(x+dx*i/steps,z+dz*i/steps,.48,false))return false;
      }
      return true;
    }

    function getNearestHideSpot() {
      let best=null,score=Infinity;
      for(const spot of hideSpots)for(const exit of spot.exits){
        const distance=Math.hypot(player.x-exit.x,player.z-exit.z);
        if(distance>=score||!canApproachHideExit(exit))continue;
        best={spot,exit};score=distance;
      }
      return best;
    }

    function handleHideAction(candidate=null) {
      if (gameState !== 'playing') return;
      if (player.isHidden) {
        const exit=player.hiddenExit;
        if(!exit||collidesWall(exit.x,exit.z,.5,false)){showToast('No room to climb out here');return;}
        player.isHidden = false;
        player.x=exit.x;player.z=exit.z;player.yaw=exit.yaw;player.pitch=0;
        player.hiddenSpot=null;player.hiddenExit=null;enemy.sawPlayerHide=false;
        elHiddenBadge.classList.add('hidden');elHideOverlay.style.opacity='0';elHideOverlay.removeAttribute('data-kind');
        sound.playCreak();
        return;
      }
      const found=candidate||getNearestHideSpot();
      if (!found || !canApproachHideExit(found.exit)) { showToast('Move closer to a cupboard door or open table side'); return; }
      const d=Math.hypot(enemy.x-player.x,enemy.z-player.z);
      // A flash-stunned enemy cannot see the player enter; an actively pursuing
      // enemy still requires breaking line of sight. Prevent hiding right beside him.
      const visible=hasLOS(enemy.x,enemy.z,player.x,player.z);
      if(enemy.state!=='posing'&&visible&&((enemy.state==='chase'&&d<(player.flashlightOn?17.5:10.5))||d<3.5)){
        showToast('He can see you · Break sight first!');return;
      }
      if(player.flashlightOn)toggleFlashlight();
      player.isHidden=true;player.hiddenSpot=found.spot;player.hiddenExit=found.exit;
      player.x=found.spot.x;player.z=found.spot.z;player.yaw=found.exit.yaw;player.pitch=0;
      enemy.sawPlayerHide=false;
      elHiddenBadge.textContent=found.spot.kind==='table'?'● UNDER TABLE · TORCH OFF':'● HIDDEN · TORCH OFF';
      elHiddenBadge.classList.remove('hidden');elHideOverlay.dataset.kind=found.spot.kind;elHideOverlay.style.opacity='1';
      sound.playCreak();
    }

    function getInteractable() {
      if (player.isHidden) return player.hiddenSpot.kind==='table'
        ? {type:'exit_hide',label:'[E] Climb out from under table',btnLabel:'↗ CLIMB OUT'}
        : {type:'exit_hide',label:'[E] Leave cupboard',btnLabel:'🚪 LEAVE CUPBOARD'};
      const ci=campaignInteraction();if(ci)return ci;
      // Pick the nearest reachable object rather than the first in the array.
      let nearestItem=null,itemDistance=2.6;
      for(const t of missionItems){
        const distance=Math.hypot(player.x-t.x,player.z-t.z);
        if(!t.collected&&distance<itemDistance&&hasLOS(player.x,player.z,t.x,t.z)){
          nearestItem=t;itemDistance=distance;
        }
      }
      if(nearestItem)return {type:'item',label:`[E] Grab ${nearestItem.label}`,btnLabel:`✋ GRAB ${nearestItem.label.toUpperCase()}`,obj:nearestItem};
      if (exitGate && Math.hypot(player.x - exitGate.x, player.z - exitGate.z) < 2.9) {
        return exitGate.unlocked
          ? { type: 'exit_gate', label: '[E] Escape Raaz Mahal!', btnLabel: '🚪 ESCAPE GATE', obj: exitGate }
          : { type: 'locked_gate', label: 'Exit Locked · FINAL MISSION ONLY', btnLabel: '🔒 GATE LOCKED', obj: exitGate };
      }
      const door=getNearestRoomDoor();
      if(door)return {type:'room_door',label:door.target?'[E] Close door':'[E] Open door',
        btnLabel:door.target?'🚪 CLOSE DOOR':'🚪 OPEN DOOR',obj:door};
      if(canUseCCTV())return {type:'cctv',label:'[E] View security cameras',btnLabel:'📹 VIEW CCTV'};
      const found=getNearestHideSpot();
      if(found)return found.spot.kind==='table'
        ? {type:'hide',label:'[E] Hide under table',btnLabel:'↘ HIDE UNDER TABLE',obj:found}
        : {type:'hide',label:'[E] Hide in cupboard',btnLabel:'🚪 HIDE IN CUPBOARD',obj:found};
      return decoyInteraction() || palaceNPCs?.interaction(player,enemy) || null;
    }

    function handleUseAction() {
      if (gameState !== 'playing'||cctvActive) return;
      const target = getInteractable();
      if (!target) return;
      if (target.type === 'item') {
        target.obj.collected = true; target.obj.mesh.visible = false;
        sound.playPickupChime();
        showToast(`✓ Collected ${target.obj.label}!`);
        const before=campaign.step;
        if(campaign.finishId(target.obj.id))afterCampaignChange(before);
      } else if(target.type==='campaign'){
        interactCampaign(target.obj);
      } else if(target.type==='cancel_task'){
        cancelTimedTask();
      } else if(target.type==='npc'){
        showToast(palaceNPCs.speak(target.obj,campaign.blackout));sound.playClick();
      } else if(target.type==='decoy'){
        missionNoise(target.obj.x,target.obj.z,24,'decoy');campaign.cooldown=12;
        sound.playClick();sound.tone(900,'triangle',.22,.16,360);showToast('Distraction activated · move away quietly!');
      } else if (target.type === 'cctv') {
        openCCTV();
      } else if (target.type === 'room_door') {
        const d=target.obj;
        if(d.target&&doorwayOccupied(d)){showToast('Step back to close door');return;}
        d.target=d.target?0:Math.PI/2;
        if(d.target&&doorLocal(d,player.x,player.z).z<0&&doorwayOccupied(d))showToast('Step back while door opens');
        sound.playCreak();
      } else if (target.type === 'hide' || target.type === 'exit_hide') {
        handleHideAction(target.obj);
      } else if (target.type === 'exit_gate') {
        const before=campaign.step;if(campaign.event('escape'))afterCampaignChange(before);
      } else if (target.type === 'locked_gate') {
        showToast('The north gate opens in Mission 10 only.');
        if(!voiceEngine.isPlaying)voiceEngine.playLine('amaan_gate',0);
      }
    }

    function triggerCapture() {
      if (gameState !== 'playing') return;
      deaths++;
      document.getElementById('gameover-title').textContent='Ghee khatam';document.getElementById('gameover-message').textContent='He found you! Retry this chapter from its checkpoint.';
      setScreen('jumpscare');
      if (enemy.useGLB && enemy.animator && enemy.animator.find('Attack')) {
        try { scareView = new ScareView(enemy.glbContainer, enemy.clips); }
        catch (err) { console.warn('3D scare fallback',err); scareView = null; }
      }
      elJumpscare.classList.toggle('scare-3d', Boolean(scareView));
      sound.playJumpscare();
      voiceEngine.play('caught', 0);
      elJumpscare.style.display = 'flex';
      setTimeout(() => {
        elJumpscare.style.display = 'none';
        if (scareView) { scareView.dispose(); scareView = null; }
        elJumpscare.classList.remove('scare-3d');
        setScreen('gameover');
      }, 900);
    }

    // =========================================================================
    // 11. UPDATE LOOP (UPRIGHT CAMERA, COMPASS, AI, ANIMATIONS, MINIMAP)
    // =========================================================================
    let joyX = 0, joyY = 0, touchRunning = false, lastTime = 0;

    function updateCompass() {
      const targets=activeCampaignTargets();
      if(!profile.clues&&targets.length){elCompassArrow.style.visibility='hidden';elCompassLabel.textContent=campaign.task?.text?.toUpperCase()||'FOLLOW OBJECTIVE';return;}
      if(!targets.length){elCompassArrow.style.visibility='hidden';elCompassLabel.textContent=campaign.task?.kind==='call'?'OPEN PHONE · CALL MUMMY':campaign.task?.kind==='snap'?'FIND DOSTMAN · SNAP':(campaign.task?.text||'MISSION COMPLETE');return;}
      elCompassArrow.style.visibility='visible';
      const target=targets.slice().sort((a,b)=>Math.hypot(a.x-player.x,a.z-player.z)-Math.hypot(b.x-player.x,b.z-player.z))[0];
      const targetX=target.x,targetZ=target.z,label=target.label.toUpperCase();
      const dist = Math.hypot(targetX - player.x, targetZ - player.z);
      const angToTarget = Math.atan2(-(targetX - player.x), -(targetZ - player.z));
      let rel = angToTarget - player.yaw;
      while (rel > Math.PI) rel -= Math.PI * 2;
      while (rel < -Math.PI) rel += Math.PI * 2;
      elCompassArrow.style.transform = `rotate(${(-rel * 180 / Math.PI).toFixed(1)}deg)`;
      elCompassLabel.textContent = `${label} · ${Math.round(dist)}M`;

    }

    // A depleted sprint requires a recovery buffer and a released run control.
    const RUN_RECOVER=35;
    function canSprint(p,held,moving){
      if(!held)p.releasedRun=true;
      if(p.exhausted&&p.releasedRun&&p.stamina>=RUN_RECOVER)p.exhausted=false;
      return Boolean(held&&moving&&!p.exhausted&&p.stamina>0);
    }
    function settleStamina(p,dt,regen,actualSprint){
      p.sprinting=actualSprint;
      if(actualSprint){
        p.stamina=Math.max(0,p.stamina-24*dt*(typeof profile==='undefined'?1:profile.drain));
        if(p.stamina<=.001){p.stamina=0;p.exhausted=true;p.releasedRun=false;p.sprinting=false;}
      }else p.stamina=Math.min(100,p.stamina+regen*dt);
    }
    function updateRunUI(){
      const held=Boolean(keys.ShiftLeft||keys.ShiftRight||touchRunning);
      elTouchRun.classList.toggle('run-active',player.sprinting);
      elTouchRun.classList.toggle('run-recover',player.exhausted);
      const label=player.exhausted?(player.stamina<RUN_RECOVER?'RECOVER':!player.releasedRun?'RELEASE':'READY'):player.sprinting?'SPRINT!':held?'MOVE':'HOLD';
      document.getElementById('run-btn-sub').textContent=label;
      elStaminaLabel.textContent=player.exhausted?'RECOVER':player.inSafeRoom?'STAMINA 2.5×':'STAMINA';
    }
    let pendingCameraAction=null;
    function cancelCameraAction(){
      pendingCameraAction=null;amaanChar.reporter?.cancelSnap();
    }
    function startCameraAction(action){
      if(gameState!=='playing'||player.isHidden||cctvActive||pendingCameraAction)return;
      if(player.cameraMode!=='3p'||!amaanChar.reporter){action();return;}
      if(!amaanChar.reporter.snap())return;
      pendingCameraAction={remaining:SNAP_LIFT,action};
    }
    function tickCameraAction(dt){
      if(!pendingCameraAction)return;
      if(gameState!=='playing'||player.isHidden||cctvActive){cancelCameraAction();return;}
      pendingCameraAction.remaining-=dt;
      if(pendingCameraAction.remaining>0)return;
      const action=pendingCameraAction.action;pendingCameraAction=null;action();
    }
    function updatePlayer(dt, now) {
      if (player.flashCharges < profile.charges) {
        player.flashRechargeTimer += dt;
        if (player.flashRechargeTimer >= profile.recharge) {
          player.flashRechargeTimer = 0;
          player.flashCharges++;
          updateFlashPipsUI();
        }
      }

      // Gentle battery drain/regen
      if (player.flashlightOn){
        player.battery=Math.max(0,player.battery-dt*.25*profile.battery);
        if(player.battery<=0){player.flashlightOn=false;torchSpot.intensity=0;torchCore.intensity=0;showToast('Torch empty · recharging');}
        else{const power=.4+.6*Math.min(1,player.battery/25);torchSpot.intensity=19*power;torchCore.intensity=1.15*power;}
      }
      else player.battery = Math.min(100, player.battery + dt * 2.5);
      updateTorchUI();

      worldToGrid(player.x, player.z, _tmpG1);
      const room = getRoomByCell(_tmpG1.r, _tmpG1.c);
      if (room.id !== player.currentRoomId) {
        player.currentRoomId = room.id;
        elRoomName.textContent = room.name;

      }

      const nowSafe = isSafeCell(_tmpG1.r, _tmpG1.c);
      if (nowSafe !== player.inSafeRoom) {
        player.inSafeRoom = nowSafe;
        if (nowSafe) {
          sound.playSafeChime();
          elSafeBanner.textContent = `🛡️ SAFE ZONE`;
          elSafeBanner.classList.remove('hidden'); elSafeVignette.style.opacity = '1';
          elStaminaBar.className = 'h-full bg-emerald-400 transition-colors';
          elStaminaLabel.textContent = 'STAMINA 2.5×';
          triggerPhoneEvent('safe_room', 'mummy', 'Mummy ❤️', 'Shabash Amaan beta! Safe Room mein thoda aaram kar le! ☕');
        } else {
          elSafeBanner.classList.add('hidden'); elSafeVignette.style.opacity = '0';
          elStaminaBar.className = 'h-full bg-amber-400 transition-colors';
          elStaminaLabel.textContent = 'STAMINA';
        }
      }

      const regenRate = (player.inSafeRoom ? 45 : 18)*profile.regen;
      player.pitch = Math.max(-1.15, Math.min(1.15, player.pitch));

      if(cctvActive){
        cancelCameraAction();
        player.wasMoving=false;canSprint(player,false,false);settleStamina(player,dt,regenRate,false);
        amaanChar.root.visible=true;amaanChar.root.position.set(player.x,0,player.z);
        // Face the console bank while watching the live feed.
        amaanChar.root.rotation.y=0;amaanChar.updateAnim(dt,false,false,now);
        return;
      }
      if (player.isHidden) {
        cancelCameraAction();amaanChar.reporter?.reset();
        player.wasMoving=false;canSprint(player,false,false);settleStamina(player,dt,regenRate,false);
        amaanChar.root.visible = false;
        camera.up.set(0, 1, 0);
        const spot=player.hiddenSpot;
        if(spot.kind==='cupboard'){
          // Peek through actual door louvers without clipping through the back wall.
          const offset=Math.atan2(Math.sin(player.yaw-player.hiddenExit.yaw),Math.cos(player.yaw-player.hiddenExit.yaw));
          player.yaw=player.hiddenExit.yaw+Math.max(-.62,Math.min(.62,offset));
          player.pitch=Math.max(-.28,Math.min(.28,player.pitch));
        }else{
          player.pitch=Math.max(-.42,Math.min(.36,player.pitch));
        }
        camera.position.set(player.x,spot.viewY,player.z);
        camera.rotation.set(player.pitch,player.yaw,0,'YXZ');
        return;
      }

      const kFwd = (keys['KeyW'] || keys['ArrowUp'] ? 1 : 0) - (keys['KeyS'] || keys['ArrowDown'] ? 1 : 0);
      const kStr = (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0) - (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0);

      let fwd = kFwd - joyY, str = kStr + joyX;
      const mag = Math.hypot(fwd, str);
      let moving = mag > 0.08;
      const oldPx=player.x,oldPz=player.z;
      let actualSpeed=0;
      const wantsSprint=canSprint(player,Boolean(keys.ShiftLeft||keys.ShiftRight||touchRunning),moving);
      const speed = wantsSprint ? 6.8 : 3.9;

      if (moving) {
        const scale = mag > 1 ? 1 / mag : 1;
        fwd *= scale; str *= scale;
        const sinY = Math.sin(player.yaw), cosY = Math.cos(player.yaw);
        const dx = (-sinY * fwd + cosY * str) * speed * dt;
        const dz = (-cosY * fwd - sinY * str) * speed * dt;
        if (!collidesWall(player.x + dx, player.z, 0.5, false)) player.x += dx;
        if (!collidesWall(player.x, player.z + dz, 0.5, false)) player.z += dz;
        actualSpeed=dt>0?Math.hypot(player.x-oldPx,player.z-oldPz)/dt:0;
        moving=actualSpeed>.22;
      }
      settleStamina(player,dt,regenRate,wantsSprint&&moving);
      if(moving){
        if(!player.wasMoving)player.stepTimer=0;
        player.bobTime += dt * (player.sprinting ? 13 : 8.5);
        player.stepTimer -= dt;
        if (player.stepTimer <= 0) {
          sound.playFootstep(player.sprinting,player.sprinting?.48:.26,'player',room.id);
          if(!player.inSafeRoom&&!player.isHidden){
            lastFootstep={id:++footstepSerial,x:player.x,z:player.z,time:player.elapsedTime,radius:stepRadius(player.sprinting,room.id),sprint:player.sprinting};
          }
          player.stepTimer = player.sprinting ? 0.27 : 0.45;
        }
      } else {
        player.bobTime = 0;
      }

      player.wasMoving=moving;
      const bobY = moving ? Math.sin(player.bobTime) * (player.sprinting ? 0.07 : 0.04) : 0;
      const show3P = (player.cameraMode === '3p' && !player.isHidden);
      amaanChar.root.visible = show3P;
      camera.up.set(0, 1, 0);

      if (show3P) {
        amaanChar.root.position.set(player.x, 0, player.z);
        const desiredYaw=moving&&!pendingCameraAction&&!(amaanChar.animator?.oneShot>0)?Math.atan2(player.x-oldPx,player.z-oldPz):player.yaw+Math.PI;
        const turnDelta=Math.atan2(Math.sin(desiredYaw-amaanChar.root.rotation.y),Math.cos(desiredYaw-amaanChar.root.rotation.y));
        amaanChar.root.rotation.y+=turnDelta*Math.min(1,dt*13);
        amaanChar.updateAnim(dt,moving,player.sprinting,now,actualSpeed);
        const maxDist = 2.8;
        const backX = Math.sin(player.yaw), backZ = Math.cos(player.yaw);
        const rightX = Math.cos(player.yaw) * 0.4, rightZ = -Math.sin(player.yaw) * 0.4;
        const camDX=backX*maxDist+rightX,camDZ=backZ*maxDist+rightZ;
        let fraction=1;
        const steps=Math.ceil(Math.hypot(camDX,camDZ)/.12);
        for(let i=1;i<=steps;i++){
          const t=i/steps;
          if(collidesWall(player.x+camDX*t,player.z+camDZ*t,.23,false)){
            fraction=(i-1)/steps;break;
          }
        }
        camera.position.set(player.x+camDX*fraction,Math.max(0.75,Math.min(3.5,2.05-player.pitch*.7+bobY*.5)),player.z+camDZ*fraction);
        camera.rotation.set(player.pitch * 0.65 - 0.08, player.yaw, 0, 'YXZ');
      } else {
        camera.position.set(player.x, player.y + bobY, player.z);
        camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
        if(!pendingCameraAction)amaanChar.reporter?.reset();
      }
      tickCameraAction(dt);
    }

    function updateReporterTorch(){
      if(gameState==='playing'&&player.cameraMode==='3p'&&!player.isHidden&&!cctvActive&&amaanChar.reporter&&amaanChar.root.visible){
        camera.updateMatrixWorld(true);
        camera.worldToLocal(amaanChar.reporter.lens.getWorldPosition(reporterBeamPoint));
        torchSpot.position.copy(reporterBeamPoint);
        torchSpot.target.position.copy(reporterBeamPoint).add(new THREE.Vector3(0,-.02,-12));
        // Core remains a gentle fill light at the torch itself.
        torchCore.position.copy(reporterBeamPoint);
      }else{
        torchSpot.position.set(.06,-.06,0);torchSpot.target.position.set(0,-.08,-1);torchCore.position.set(0,-.05,-.8);
      }
    }

    function updateEnemy(dt, now) {
      // Track observed movement, not the player's hidden live coordinates.
      const tracker=enemy.tracker??(enemy.tracker=new EnemyTracker());
      const highAlert=typeof campaign!=='undefined'&&campaign.index===9;
      const passable=(x,z)=>!collidesWall(x,z,.45,true);
      function searchPlan(){
        if(!tracker.last){enemy.searchQueue=[];return;}
        const g=worldToGrid(tracker.last.x,tracker.last.z,{}),candidates=[];
        for(let r=g.r-3;r<=g.r+3;r++)for(let c=g.c-3;c<=g.c+3;c++){
          if(r<1||c<1||r>=ROWS-1||c>=COLS-1||MAP[r][c]==='1'||MAP[r][c]==='S'||MAP[r][c]==='Z')continue;
          candidates.push(gridToWorld(r,c,{}));
        }
        enemy.searchQueue=tracker.plan(player.elapsedTime,passable,candidates);
        const q=enemy.searchQueue.shift();if(q){enemy.targetX=q.x;enemy.targetZ=q.z;}
      }
      // Each state chooses its own in-place animation below.
      const dist = Math.hypot(player.x - enemy.x, player.z - enemy.z);
      voiceEngine.updateSpatialVolume(dist);

      if (enemy.state === 'posing') {
        const stage=Math.min(2,Math.floor(Math.max(0,profile.stun-enemy.poseTimer)/(profile.stun/3)));
        if (enemy.useGLB && enemy.animator) {
          enemy.animator.update(dt, ['PoseNamaste','PoseWave','PoseVictory'][stage],1,{speed:0,expression:'pose'});
          enemy.animator.updateFace(dt,voiceEngine.mouthAmount(now));
        }
        enemy.poseTimer -= dt;
        elPosingBanner.textContent = `📸 POSING FOR CAMERAS! ${Math.max(0, enemy.poseTimer).toFixed(1)}s`;
        elPosingBanner.classList.remove('hidden'); elDanger.style.opacity = '0';
        enemy.yaw = Math.atan2((tracker.last?.x??enemy.targetX)-enemy.x,(tracker.last?.z??enemy.targetZ)-enemy.z);
        enemy.root.rotation.y = enemy.yaw;
        enemy.sparkleGroup.visible = false; enemy.sparkleGroup.rotation.y += dt * 4.5;
        enemy.glow.color.setHex(0xfacc15);

        const poseIdx = Math.floor(Math.max(0,profile.stun - enemy.poseTimer) / (profile.stun/3)) % 3;
        enemy.legL.rotation.x = 0; enemy.legR.rotation.x = 0;
        enemy.body.rotation.x = poseIdx === 0 ? 0.12 : 0;
        if (poseIdx === 0) {
          // Namaste Bow Pose
          enemy.armR.sh.rotation.x = -1.2; enemy.armR.sh.rotation.z = -0.35;
          enemy.armL.sh.rotation.x = -1.2; enemy.armL.sh.rotation.z = 0.35;
        } else if (poseIdx === 1) {
          // Dramatic Wave & Smile
          enemy.armR.sh.rotation.x = -2.5; enemy.armR.sh.rotation.z = Math.sin(now * 0.015) * 0.35;
          enemy.armL.sh.rotation.x = -0.3; enemy.armL.sh.rotation.z = 0.15;
        } else {
          // Double Thumbs-Up / Peace Pose
          enemy.armR.sh.rotation.x = -2.4; enemy.armR.sh.rotation.z = -0.4;
          enemy.armL.sh.rotation.x = -2.4; enemy.armL.sh.rotation.z = 0.4;
        }
        if (enemy.poseTimer <= 0) {
          enemy.sparkleGroup.visible = false; elPosingBanner.classList.add('hidden');
          enemy.armL.sh.rotation.z = 0; enemy.armR.sh.rotation.z = 0;
          enemy.state = 'investigate';enemy.stateTimer=2.5;enemy.searchTravel=17*profile.search;searchPlan();
          showSubtitle("Arre photo leke bhaag gaya Amaan?! RUK TU!");
          sound.playChaseSting();
        }
        return;
      }

      elPosingBanner.classList.add('hidden'); enemy.sparkleGroup.visible = false;

      const sprinting = player.sprinting && !player.isHidden && !cctvActive;
      const towards=dist<.01?1:((player.x-enemy.x)*Math.sin(enemy.yaw)+(player.z-enemy.z)*Math.cos(enemy.yaw))/dist;
      const canSee = (!player.isHidden || enemy.sawPlayerHide) && !player.inSafeRoom && (dist<4||towards>-.12||enemy.state==='chase') && hasLOS(enemy.x, enemy.z, player.x, player.z);
      const detectRange = ((player.flashlightOn ? 17.5 : 10.5)+(highAlert?2.5:0))*profile.vision;
      // Every valid footfall creates a location event, not a permanently visible player.
      // Even muted audio has the same stealth consequences.
      let heard=null;
      if(lastFootstep&&lastFootstep.id!==enemy.heardNoiseId){
        enemy.heardNoiseId=lastFootstep.id;
        if((lastFootstep.kind==='decoy'||(!player.inSafeRoom&&!player.isHidden))&&player.elapsedTime-lastFootstep.time<.65){
          const n=lastFootstep;
          const radius=n.radius*profile.hearing;
          if(acousticDistance(MAP,roomDoors,TILE,n.x,n.z,enemy.x,enemy.z,radius)<=radius)heard=n;
        }
      }

      if (player.inSafeRoom && enemy.state === 'chase') {
        enemy.state = 'safe_room_taunt'; enemy.stateTimer = 3.8;
        const playedGiveup = voiceEngine.playLine('safe', dist);
        if(!playedGiveup&&!voiceEngine.isPlaying)showSubtitle(SUBTITLES_SAFEROOM[(Math.random() * SUBTITLES_SAFEROOM.length) | 0]);
      }

      if(heard&&!(canSee&&dist<detectRange))tracker.observe(heard.x,heard.z,heard.time,heard.kind||'step');
      if (enemy.state !== 'safe_room_taunt') {
        if (canSee && dist < detectRange) {
          if (enemy.state !== 'chase') { sound.playChaseSting(); voiceEngine.playLine('chase', dist); }
          enemy.state = 'chase'; enemy.chaseTimer = 4.2*profile.search;
          tracker.observe(player.x,player.z,player.elapsedTime,'sight');
          enemy.targetX=player.x;enemy.targetZ=player.z;enemy.searchQueue=[];
        } else if (heard && enemy.state!=='chase') {
          const first=enemy.state!=='investigate';
          enemy.state='investigate';enemy.targetX=heard.x;enemy.targetZ=heard.z;enemy.stateTimer=2.8;enemy.searchTravel=(highAlert?22:17)*profile.search;searchPlan();
          if(first){if(!voiceEngine.playLine('search',dist)&&!voiceEngine.isPlaying)showSubtitle('Hmm… kis ke joote baj rahe hain?');triggerPhoneEvent('first_noise','group','Cameraman Raju','That footstep echoed through the hall! Walk quietly — he checks your last heard position.');}
        } else if (enemy.state === 'chase') {
          const predicted=tracker.predict(player.elapsedTime,passable);if(predicted){enemy.targetX=predicted.x;enemy.targetZ=predicted.z;}
          if(heard)enemy.chaseTimer=Math.max(enemy.chaseTimer,2.6*profile.search);
          enemy.chaseTimer -= dt;
          if (enemy.chaseTimer <= 0 || (player.isHidden && !enemy.sawPlayerHide)) {
            enemy.state = 'investigate'; enemy.stateTimer = 2.8;enemy.searchTravel=(highAlert?22:17)*profile.search;searchPlan();
            voiceEngine.playLine('giveup', dist);
          }
        }
      }

      let goalX = enemy.targetX, goalZ = enemy.targetZ, moveSpeed = 2.75, stationary = null, actualEnemySpeed=0;
      if (enemy.state === 'safe_room_taunt') {
        stationary = 'taunt'; enemy.glow.color.setHex(0xdc2626);
        enemy.stateTimer -= dt;
        const ang=Math.atan2((tracker.last?.x??enemy.targetX)-enemy.x,(tracker.last?.z??enemy.targetZ)-enemy.z);
        const turn=Math.atan2(Math.sin(ang-enemy.yaw),Math.cos(ang-enemy.yaw));
        enemy.yaw += turn * Math.min(1, dt * 8);
        enemy.armR.sh.rotation.x = -1.1 + Math.sin(now * 0.014) * 0.45;
        if (enemy.stateTimer <= 0) { enemy.state = 'patrol'; enemy.wpIdx = (enemy.wpIdx + 1) % PATROL_POINTS.length; }
      } else if (enemy.state === 'chase') {
        goalX = enemy.targetX; goalZ = enemy.targetZ; moveSpeed = highAlert?profile.finalChase:profile.chase;
        enemy.glow.color.setHex(0xff1a1a);
      } else if (enemy.state === 'investigate') {
        moveSpeed = 3.1; enemy.glow.color.setHex(0xea580c);
        enemy.searchTravel=(enemy.searchTravel??14)-dt;
        if(enemy.searchTravel<=0){enemy.state='patrol';stationary='scan';}
        if (Math.hypot(goalX - enemy.x, goalZ - enemy.z) < 0.95) {
          stationary = 'scan'; enemy.stateTimer -= dt;
          if(enemy.stateTimer<=0){const next=enemy.searchQueue?.shift();if(next){enemy.targetX=next.x;enemy.targetZ=next.z;enemy.stateTimer=1.8;}else enemy.state='patrol';}
        }
      } else {
        const special=typeof campaign!=='undefined'&&campaign.task?.kind==='record';
        const office=typeof campaign!=='undefined'&&campaign.index===3&&enemy.wpIdx%3===1;
        const wp=special?[12,27]:office?[3,26]:PATROL_POINTS[enemy.wpIdx];
        gridToWorld(wp[0], wp[1], _tmpW);
        const wpTarget=enemyNav?.target(_tmpW.x,_tmpW.z)??_tmpW;
        goalX = wpTarget.x; goalZ = wpTarget.z; enemy.glow.color.setHex(0xd97706);
        if(Math.hypot(goalX-enemy.x,goalZ-enemy.z)<.85){if(special){stationary='scan';}else enemy.wpIdx=(enemy.wpIdx+1)%PATROL_POINTS.length;}
      }

      if (!stationary) {
        const routeStep=enemyNav?.step(enemy.x,enemy.z,goalX,goalZ,now)??{x:goalX,z:goalZ};
        const stepX=routeStep.x,stepZ=routeStep.z;
        // Enemy can push ordinary doors open when approaching its next route cell.
        // Safe-room doors are never opened by Dostman.
        const waitingForDoor=requestEnemyDoor(stepX,stepZ);
        if(waitingForDoor)moveSpeed=0;
        const ang = Math.atan2(stepX - enemy.x, stepZ - enemy.z);
        const travel=Math.min(moveSpeed*dt,Math.hypot(stepX-enemy.x,stepZ-enemy.z));
        const vx = Math.sin(ang) * travel, vz = Math.cos(ang) * travel;
        const ox=enemy.x,oz=enemy.z;
        if(!collidesWall(enemy.x+vx,enemy.z+vz,.45,true)){
          enemy.x+=vx;enemy.z+=vz;
        }else{
          if(!collidesWall(enemy.x+vx,enemy.z,.45,true))enemy.x+=vx;
          if(!collidesWall(enemy.x,enemy.z+vz,.45,true))enemy.z+=vz;
        }
        actualEnemySpeed=dt>0?Math.hypot(enemy.x-ox,enemy.z-oz)/dt:0;

        let diff = ang - enemy.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        enemy.yaw += diff * Math.min(1, dt * 8);

        if(actualEnemySpeed>.2)enemy.animPhase += dt * (enemy.state === 'chase' ? 14 : 8);
        const swing = actualEnemySpeed>.2?Math.sin(enemy.animPhase) * (enemy.state === 'chase' ? 0.78 : 0.46):0;
        enemy.legL.rotation.x = swing; enemy.legR.rotation.x = -swing;
        enemy.armL.sh.rotation.x = -swing * 0.8; enemy.armR.sh.rotation.x = swing * 0.5 - 0.3;
        enemy.body.position.y = 0.95 + Math.abs(Math.sin(enemy.animPhase)) * 0.07;
        enemy.body.rotation.x = enemy.state === 'chase' ? 0.16 : 0.04;

        enemy.stepTimer -= dt;
        if (actualEnemySpeed>.2 && enemy.stepTimer <= 0 && dist < 20) {
          const pan=Math.cos(player.yaw)*(enemy.x-player.x)-Math.sin(player.yaw)*(enemy.z-player.z);
          const room=getRoomByCell(Math.floor(enemy.z/TILE+ROWS*.5),Math.floor(enemy.x/TILE+COLS*.5)).id;
          sound.playFootstep(enemy.state==='chase',Math.max(.025,(1-dist/20)*(enemy.state==='chase'?.38:.24)),'enemy',room,pan/12);
          enemy.stepTimer = enemy.state === 'chase' ? 0.27 : 0.50;
        }
      } else if (stationary === 'scan') {
        enemy.headGroup.rotation.y = Math.sin(now * 0.0045) * 0.85;
      }

      enemy.root.position.set(enemy.x, 0, enemy.z);
      enemy.root.rotation.y = enemy.yaw;
      if(enemy.useGLB&&enemy.animator&&(typeof cctvActive==='undefined'||(cctvActive?Math.hypot(cctvCamera.position.x-enemy.x,cctvCamera.position.z-enemy.z)<60:dist<60))){
        const speech=voiceEngine.mouthAmount(now);
        const inMotion=actualEnemySpeed>.22;
        const state=inMotion?(enemy.state==='chase'?'Run':'Walk'):stationary==='taunt'||speech>.16?'Speak':stationary==='scan'?'LookAround':'Idle';
        const cadence=inMotion?Math.max(.6,Math.min(1.55,actualEnemySpeed/(state==='Run'?4.9:2.4))):1;
        const visibleLook=enemy.state==='chase'&&tracker.last?Math.atan2(tracker.last.x-enemy.x,tracker.last.z-enemy.z)-enemy.yaw:0;
        enemy.animator.update(dt,state,cadence,{speed:actualEnemySpeed,expression:enemy.state==='chase'?'pursuit':['investigate','search'].includes(enemy.state)?'suspicious':undefined,lookYaw:Math.atan2(Math.sin(visibleLook),Math.cos(visibleLook))});
        enemy.animator.updateFace(dt,speech);
      }

      enemy.subTimer -= dt;
      if (enemy.subTimer <= 0 && dist < 17 && ['patrol','investigate'].includes(enemy.state)) {
        const playedPatrol = voiceEngine.playLine(enemy.state==='investigate'?'search':'patrol',dist);
        if(!playedPatrol&&!voiceEngine.isPlaying)showSubtitle(SUBTITLES_PATROL[(Math.random() * SUBTITLES_PATROL.length) | 0]);
        enemy.subTimer = 8 + Math.random() * 6;
      }

      const proximity = player.inSafeRoom ? 0 : Math.max(0, Math.min(1, 1 - (dist - 2.5) / 18));
      elDanger.style.opacity = (proximity * (enemy.state === 'chase' ? 0.9 : 0.32)).toFixed(2);

      const barsActive = Math.ceil(Math.max(0, Math.min(1, 1 - (dist - 2.5) / 18)) * 5);
      for (let i = 0; i < 5; i++) {
        const hClass = i === 0 ? 'h-1' : i === 1 ? 'h-1.5' : i === 2 ? 'h-2' : i === 3 ? 'h-2.5' : 'h-3';
        elSignalBars[i].className = `w-1 ${hClass} rounded-sm ${i < barsActive ? (enemy.state === 'chase' ? 'bg-red-500' : 'bg-orange-400') : 'bg-zinc-700'}`;
      }
      if (player.inSafeRoom) { elSignalStatus.textContent = 'SAFE'; elSignalStatus.className = 'text-[9px] mono font-bold text-emerald-400'; }
      else if (enemy.state === 'chase') { elSignalStatus.textContent = 'CHASE'; elSignalStatus.className = 'text-[9px] mono font-bold text-red-500'; }
      else if (enemy.state==='investigate') { elSignalStatus.textContent='SUSPICIOUS';elSignalStatus.className='text-[9px] mono font-bold text-amber-400'; }
      else if (dist < 14) { elSignalStatus.textContent = 'NEAR'; elSignalStatus.className = 'text-[9px] mono font-bold text-orange-400'; }
      else { elSignalStatus.textContent = 'CLEAR'; elSignalStatus.className = 'text-[9px] mono font-bold text-emerald-400'; }

      if (proximity > 0.2) {
        enemy.hbTimer -= dt;
        if (enemy.hbTimer <= 0) { sound.playHeartbeat(proximity); enemy.hbTimer = Math.max(0.32, 1.0 - proximity * 0.62); }
      }

      if (!player.inSafeRoom && dist < 1.35 && (!player.isHidden || enemy.sawPlayerHide)&&hasLOS(enemy.x,enemy.z,player.x,player.z)) triggerCapture();
    }

    // =========================================================================
    // 12. MINIMAP & FULL PAUSE BLUEPRINT MAP
    // =========================================================================
    let minimapBase=null,minimapGate=null,lastMinimap=-Infinity;
    function drawMinimap(now) {
      if(now-lastMinimap<83)return;lastMinimap=now;
      const cell=115/COLS;
      if(!minimapBase){minimapBase=document.createElement('canvas');minimapBase.width=minimapBase.height=115;}
      if(minimapGate!==exitGate.unlocked){
      minimapGate=exitGate.unlocked;const ctx=minimapBase.getContext('2d');
      ctx.fillStyle = '#09090b'; ctx.fillRect(0, 0, 115, 115);
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const ch = MAP[r][c];
          if (ch === '1') { ctx.fillStyle = '#3f3f46'; ctx.fillRect(c * cell, r * cell, cell, cell); }
          else if (ch === 'S' || ch === 'Z') { ctx.fillStyle = '#10b981'; ctx.fillRect(c * cell, r * cell, cell, cell); }
          else if (ch === 'E') { ctx.fillStyle = exitGate.unlocked ? '#34d399' : '#dc2626'; ctx.fillRect(c * cell, r * cell, cell, cell); }
          else { const room=getRoomByCell(r,c);ctx.fillStyle=room.id==='central'?'#111318':room.mapColor;ctx.fillRect(c*cell,r*cell,cell,cell); }
        }
      }
      }
      const ctx=minimapCtx;ctx.drawImage(minimapBase,0,0);
      drawDoorMarkers(ctx,cell);
      ctx.fillStyle = '#fbbf24';
      (profile.clues?activeCampaignTargets():[]).forEach(t => {
        if (!t.collected) {
          worldToGrid(t.x, t.z, _tmpG1);
          ctx.beginPath(); ctx.arc((_tmpG1.c + 0.5) * cell, (_tmpG1.r + 0.5) * cell, 2.3, 0, Math.PI * 2); ctx.fill();
        }
      });
      if (profile.clues&&Math.hypot(player.x - enemy.x, player.z - enemy.z) <= 28) {
        const ex = (enemy.x / TILE + COLS * 0.5) * cell, ez = (enemy.z / TILE + ROWS * 0.5) * cell;
        ctx.fillStyle = (Math.sin(now * 0.015) > 0) ? '#ef4444' : '#f97316';
        ctx.beginPath(); ctx.arc(ex, ez, 2.8, 0, Math.PI * 2); ctx.fill();
      }
      const px = (player.x / TILE + COLS * 0.5) * cell, pz = (player.z / TILE + ROWS * 0.5) * cell;
      ctx.save(); ctx.translate(px, pz); ctx.rotate(-player.yaw);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.moveTo(0, -3.5); ctx.lineTo(2.8, 2.8); ctx.lineTo(-2.8, 2.8); ctx.closePath(); ctx.fill();
      ctx.restore();
    }

    function renderPauseMapAndDirectory() {
      const ctx = fullMapCtx, cell = 460 / COLS;
      ctx.fillStyle = '#09090b'; ctx.fillRect(0, 0, 460, 460);
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const ch = MAP[r][c];
          if (ch === '1') { ctx.fillStyle = '#27272a'; ctx.fillRect(c * cell, r * cell, cell, cell); }
          else {
            const room = getRoomByCell(r, c);
            ctx.fillStyle = ch === 'E' ? (exitGate.unlocked ? '#10b981' : '#dc2626') : room.mapColor;
            ctx.fillRect(c * cell, r * cell, cell, cell);
          }
        }
      }
      drawDoorMarkers(ctx,cell);
      // Only the pause blueprint shows small neutral furniture symbols.
      hideSpots.forEach(h=>{
        const x=(h.x/TILE+COLS*.5)*cell,z=(h.z/TILE+ROWS*.5)*cell;
        ctx.fillStyle='#bb9a77';
        if(h.kind==='cupboard')ctx.fillRect(x-2.1,z-2.1,4.2,4.2);
        else {ctx.beginPath();ctx.arc(x,z,2.1,0,Math.PI*2);ctx.fill();}
      });
      (profile.clues?activeCampaignTargets():[]).forEach(t => {
        if (!t.collected) {
          worldToGrid(t.x, t.z, _tmpG1);
          ctx.fillStyle = '#fbbf24';
          ctx.beginPath(); ctx.arc((_tmpG1.c + 0.5) * cell, (_tmpG1.r + 0.5) * cell, 7, 0, Math.PI * 2); ctx.fill();
        }
      });
      ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.font = 'bold 12px Inter, sans-serif'; ctx.textAlign = 'center';
      ctx.font = 'bold 8px Inter, sans-serif';
      ctx.fillText('EXIT',20.5*cell,0.8*cell);
      for (const [id,r1,c1,r2,c2] of ROOM_BOUNDS) {
        const name = ROOMS[id].name.replace('GRAND ','').replace('NO-CAMERA ','').replace('CHAI SAFE','SAFE');
        const words = name.split(' '); const x=(c1+c2+1)*cell/2, y=(r1+r2+1)*cell/2;
        words.forEach((w,i)=>ctx.fillText(w,x,y+(i-(words.length-1)/2)*9));
      }
      ctx.save();ctx.translate(20.5*cell,23*cell);ctx.rotate(-Math.PI/2);ctx.fillText('CORRIDOR',0,0);ctx.restore();

      const ex = (enemy.x / TILE + COLS * 0.5) * cell, ez = (enemy.z / TILE + ROWS * 0.5) * cell;
      if(profile.clues){ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(ex, ez, 8, 0, Math.PI * 2); ctx.fill();}
      const px = (player.x / TILE + COLS * 0.5) * cell, pz = (player.z / TILE + ROWS * 0.5) * cell;
      ctx.save(); ctx.translate(px, pz); ctx.rotate(-player.yaw);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-22, -38); ctx.lineTo(22, -38); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(6, 6); ctx.lineTo(-6, 6); ctx.closePath(); ctx.fill();
      ctx.restore();

      const dirEl = document.getElementById('room-directory-list'); dirEl.innerHTML = '';
      Object.values(ROOMS).forEach(r => {
        const isHere = r.id === player.currentRoomId;
        const card = document.createElement('div');
        card.className = `p-2.5 rounded-xl border text-xs ${isHere ? 'bg-amber-500/15 border-amber-400' : 'bg-zinc-900/70 border-zinc-800'}`;
        card.innerHTML = `<div class="flex items-center justify-between gap-1"><span class="font-black text-white">${r.icon} ${r.name}</span>${isHere ? '<span class="px-1.5 py-0.5 rounded bg-amber-400 text-black text-[9px] font-black mono">YOU ARE HERE</span>' : ''}</div><p class="text-[11px] text-zinc-300 mt-1">${r.desc}</p>`;
        dirEl.appendChild(card);
      });
    }

    let lastRender=0,renderedState='',lastHudUpdate=-Infinity;
    // Do not submit the distant skinned actor to the GPU. This does not change AI.
    const actorFrustum=new THREE.Frustum(),actorMatrix=new THREE.Matrix4(),actorSphere=new THREE.Sphere(new THREE.Vector3(),2);
    function renderPalace(view,now,cctv=false){
      const dist=root=>root.position.distanceTo(view.position);
      if(graphicsTier!=='high'||gameState!=='paused'&&gameState!=='phone'){
        amaanChar.detail?.update(graphicsTier==='high'&&!isTouchCapable&&amaanChar.root.visible,dist(amaanChar.root));
        enemy.detail?.update(graphicsTier==='high'&&!isTouchCapable,dist(enemy.root));
      }
      const grade=prefs.colorGrade&&!cctv&&['playing','paused','phone','menu','chapter','gameover','victory'].includes(gameState);
      palaceFog.update(view,now,!cctv&&torchSpot.intensity>1,gameState==='playing'&&!cctv,grade,gameState==='playing'&&enemy.state==='chase');
      const visible=enemy.root.visible;
      if(dist(enemy.root)>view.far+4)enemy.root.visible=false;
      if(visible&&enemy.root.visible){
        view.updateMatrixWorld();
        actorFrustum.setFromProjectionMatrix(actorMatrix.multiplyMatrices(view.projectionMatrix,view.matrixWorldInverse));
        actorSphere.center.copy(enemy.root.position);actorSphere.center.y+=1;
        enemy.root.visible=actorFrustum.intersectsSphere(actorSphere);
      }
      try{renderer.render(scene,view);}finally{enemy.root.visible=visible;}
    }
    function animate(now = 0) {
      requestAnimationFrame(animate);
      const rawDt=Math.max(0,(now-lastTime)/1000);
      const dt = Math.min(0.05, rawDt);
      lastTime = now;
      if(gameState==='cinematic'&&cinematic?.active){
        palaceFog.uniforms.palaceFogActive.value=0;palaceFog.setGrade(now,false);
        try{cinematic.draw(rawDt,now,camera.aspect);}catch(e){console.warn('Cinematic rendering fallback',e);cinematic.finish();}
        return;
      }
      if(gameState==='loading')return;
      if(gameState==='playing'&&adaptive.sample(rawDt)){
        resizeRenderBuffer();
      }
      // Static menus and overlays do not require a 60/120 Hz GPU workload.
      const stateChanged=renderedState!==gameState;const interval=gameState==='menu'?1000/30:['paused','phone','chapter','gameover','victory'].includes(gameState)?1000/12:0;
      if(!stateChanged&&interval&&now-lastRender<interval)return;
      const visualDt=interval?Math.min(.1,(now-lastRender)/1000):dt;
      lastRender=now;renderedState=gameState;

      if (recLedMesh) recLedMesh.visible = !campaign.blackout&&Math.floor(now / 500) % 2 === 0;
      updateBrewVisual(now);
      if (clockPendulum) clockPendulum.rotation.z = Math.sin(now * 0.003) * 0.25;
      pressGearWheels.forEach((w, idx) => { w.rotation.x += dt * (idx % 2 ? -1.4 : 1.4); });

      if (gameState === 'playing') {
        player.elapsedTime += dt;sessionTime+=dt;
        if(player.elapsedTime>=nextAmbientEvent){nextAmbientEvent=player.elapsedTime+30+Math.random()*32;
          if(!player.inSafeRoom&&!campaign.blackout&&!player.isHidden&&enemy.state==='patrol'&&!cctvActive){
            if(Math.random()<.5)ambientDimUntil=player.elapsedTime+1.4;else if(Math.random()<.5)sound.tone(93,'triangle',.55,.038,60);else sound.playCreak();
          }
        }
        tickPhone();
        elTimer.textContent = formatTime(player.elapsedTime);
        updateRoomDoors(dt);
        updatePlayer(dt, now);
        if(gameState!=='playing')return;
        updateEnemy(dt, now);
        if(gameState==='playing'){tickCampaign(dt,now);sound.setThreat(enemy.state);}
        if(gameState!=='playing')return;
        palaceNPCs?.update(dt,player,enemy,cctvActive?cctvCamera.position:camera.position);
        if(minimapEnabled())drawMinimap(now);
        if(now-lastHudUpdate>=80||stateChanged){
        lastHudUpdate=now;updateCompass();updateImmersionHUD(now);

        const pct = Math.round(player.stamina);
        elStaminaBar.style.width = pct + '%';
        elStaminaPct.textContent = pct + '%';
        updateRunUI();

        const inter = getInteractable();
        if (inter) {
          elPrompt.textContent = inter.label; elPrompt.classList.toggle('hidden',touchUIEnabled);
          elUseBtnLabel.textContent = inter.btnLabel;
          elTouchUse.className = (inter.type === 'hide' || inter.type === 'exit_hide')
            ? 'ergo-btn highlight-hide w-full py-2.5 px-2 text-[11px] tracking-wide'
            : 'ergo-btn highlight-use w-full py-2.5 px-2 text-[11px] tracking-wide';
        } else {
          elPrompt.classList.add('hidden');
          elUseBtnLabel.textContent = '✋ USE / HIDE';
          elTouchUse.className = 'ergo-btn w-full py-2.5 px-2 text-[11px] tracking-wide';
        }
        }
      } else if (gameState === 'menu' || gameState === 'disclaimer') {
        const mobile=camera.aspect<.85,drift=Math.sin(now*.00027)*.19;
        amaanChar.root.visible=true;
        amaanChar.root.position.set(-.77,0,39.25);
        amaanChar.root.rotation.y=Math.PI+.21;
        amaanChar.updateAnim(visualDt,false,false,now);
        enemy.root.position.set(.68,0,36.9);enemy.root.rotation.y=-.15+Math.sin(now*.00065)*.08;
        if(enemy.useGLB&&enemy.animator){enemy.animator.update(visualDt,'Idle');enemy.animator.updateFace(visualDt,0);}
        camera.up.set(0,1,0);
        camera.position.set(.62+drift,1.46,42.3);
        camera.lookAt(mobile?-.06:-1.05,mobile?.72:1.17,37.5);
        torchSpot.intensity=13;torchCore.intensity=7;
      }

      updateReporterTorch();
      updatePalaceLights(now);
      if(gameState==='disclaimer')return;
      if (gameState === "jumpscare" && scareView){palaceFog.uniforms.palaceFogActive.value=0;palaceFog.setGrade(now,false);scareView.draw(renderer, dt, camera.aspect);}
      else if(cctvActive&&gameState==='playing')drawCCTV(now);
      else renderPalace(camera,now);
    }

    // =========================================================================
    // 13. CLASSIC MULTI-TOUCH JOYSTICK, DEDICATED RUN BUTTON & PC CONTROLS
    // =========================================================================
    const joyBase = document.getElementById('joy-base');
    const joyKnob = document.getElementById('joy-knob');
    let joyTouchId = null, joyMouseActive = false, lookTouchId = null, lookLastX = 0, lookLastY = 0;

    function updateJoystickCoords(clientX, clientY) {
      const rect = joyBase.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5, cy = rect.top + rect.height * 0.5;
      const maxR = rect.width * 0.42;
      let dx = clientX - cx, dy = clientY - cy;
      const d = Math.hypot(dx, dy);
      if (d > maxR) { dx = (dx / d) * maxR; dy = (dy / d) * maxR; }
      joyX = dx / maxR; joyY = dy / maxR;
      joyKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    }
    function releaseJoystick() {
      joyTouchId = null; joyMouseActive = false; joyX = 0; joyY = 0;
      joyKnob.style.transform = 'translate(-50%, -50%)';
    }

    joyBase.addEventListener('touchstart', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (joyTouchId !== null) return;
      const t = e.changedTouches[0]; joyTouchId = t.identifier;
      updateJoystickCoords(t.clientX, t.clientY);
    }, { passive: false });
    joyBase.addEventListener('touchmove', (e) => {
      e.preventDefault(); e.stopPropagation();
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === joyTouchId) updateJoystickCoords(e.changedTouches[i].clientX, e.changedTouches[i].clientY);
      }
    }, { passive: false });
    const endJoyTouch = (e) => { for (let i = 0; i < e.changedTouches.length; i++) if (e.changedTouches[i].identifier === joyTouchId) releaseJoystick(); };
    joyBase.addEventListener('touchend', endJoyTouch);
    joyBase.addEventListener('touchcancel', endJoyTouch);

    joyBase.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); joyMouseActive = true; updateJoystickCoords(e.clientX, e.clientY); });
    window.addEventListener('mousemove', (e) => { if (joyMouseActive) updateJoystickCoords(e.clientX, e.clientY); });
    window.addEventListener('mouseup', () => { if (joyMouseActive) releaseJoystick(); });

    elContainer.addEventListener('touchstart', (e) => {
      if (gameState !== 'playing'||cctvActive) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (lookTouchId === null && t.identifier !== joyTouchId) {
          lookTouchId = t.identifier; lookLastX = t.clientX; lookLastY = t.clientY; break;
        }
      }
    }, { passive: true });
    elContainer.addEventListener('touchmove', (e) => {
      if (gameState !== 'playing' || cctvActive || lookTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === lookTouchId) {
          player.yaw -= (t.clientX - lookLastX) * 0.0052 * prefs.sensitivity/100;
          player.pitch = Math.max(-1.15, Math.min(1.15, player.pitch - (t.clientY - lookLastY) * 0.0052 * prefs.sensitivity/100));
          lookLastX = t.clientX; lookLastY = t.clientY;
        }
      }
    }, { passive: true });
    const endLookTouch = (e) => { for (let i = 0; i < e.changedTouches.length; i++) if (e.changedTouches[i].identifier === lookTouchId) lookTouchId = null; };
    elContainer.addEventListener('touchend', endLookTouch);
    elContainer.addEventListener('touchcancel', endLookTouch);

    // Ergonomic Right-Side Buttons
    elTouchUse.addEventListener('touchstart', (e) => { e.preventDefault(); handleUseAction(); }, { passive: false });
    elTouchUse.addEventListener('click', handleUseAction);
    elTouchSnap.addEventListener('touchstart', (e) => { e.preventDefault(); triggerCameraFlashStun(); }, { passive: false });
    elTouchSnap.addEventListener('click', triggerCameraFlashStun);
    elTouchTorch.addEventListener('touchstart', (e) => { e.preventDefault(); toggleFlashlight(); }, { passive: false });
    elTouchTorch.addEventListener('click', toggleFlashlight);

    const setTouchRun = (active) => {
      touchRunning=Boolean(active&&!cctvActive);
      if(!touchRunning&&!keys.ShiftLeft&&!keys.ShiftRight)player.releasedRun=true;
      updateRunUI();
    };
    elTouchRun.addEventListener('touchstart', (e) => { e.preventDefault(); setTouchRun(true); }, { passive: false });
    elTouchRun.addEventListener('touchend', () => setTouchRun(false));
    elTouchRun.addEventListener('touchcancel', () => setTouchRun(false));
    elTouchRun.addEventListener('mousedown', () => setTouchRun(true));
    elTouchRun.addEventListener('mouseup', () => setTouchRun(false));
    elTouchRun.addEventListener('mouseleave', () => setTouchRun(false));

    window.addEventListener('keydown', (e) => {
      if(typeof editLayout!=='undefined'&&editLayout){if(e.code==='Escape'){closeLayout(false);e.preventDefault();}return;}
      if(gameState==='cinematic'){if(e.code==='Escape'){e.preventDefault();cinematic?.finish();}return;}
      if(gameState==='phone'&&e.target?.id==='phone-compose-input'&&e.code!=='Escape')return;
      if(cctvActive){
        if(['Escape','KeyE','ArrowLeft','ArrowRight'].includes(e.code)){e.preventDefault();if(!e.repeat){
          if(e.code==='Escape'||e.code==='KeyE')closeCCTV(true);
          else selectCCTV(cctvIndex+(e.code==='ArrowLeft'?-1:1));
        }}return;
      }
      keys[e.code] = true;
      if (gameState === 'playing') {
        if (e.code === 'KeyF') toggleFlashlight();
        if (e.code === 'KeyE' && !e.repeat) handleUseAction();
        if (e.code === 'KeyQ') triggerCameraFlashStun();
        if (e.code === 'KeyV') toggleCameraMode();
        if (e.code === 'KeyP') setScreen('phone');
        if (e.code === 'KeyM' || e.code === 'Escape') setScreen('paused');
      } else if (gameState === 'paused' && (e.code === 'Escape' || e.code === 'KeyM')) { setScreen('playing'); requestLock(); }
      else if (gameState === 'phone' && (e.code === 'Escape' || e.code === 'KeyP')) { setScreen('playing'); requestLock(); }
    });
    window.addEventListener('keyup', (e) => { keys[e.code] = false;if(!keys.ShiftLeft&&!keys.ShiftRight&&!touchRunning)player.releasedRun=true; });
    window.addEventListener('blur',()=>clearMovement());

    let mouseDown = false;
    window.addEventListener('mousemove', (e) => {
      if (gameState !== 'playing' || cctvActive || joyMouseActive) return;
      if (document.pointerLockElement === renderer.domElement || mouseDown) {
        player.yaw -= e.movementX * 0.0024 * prefs.sensitivity/100;
        player.pitch = Math.max(-1.15, Math.min(1.15, player.pitch - e.movementY * 0.0024 * prefs.sensitivity/100));
      }
    });
    elContainer.addEventListener('mousedown', (e) => {
      if (gameState !== 'playing'||cctvActive) return;
      if (e.button === 2) { triggerCameraFlashStun(); return; }
      mouseDown = true;
      if (document.pointerLockElement !== renderer.domElement) requestLock();
    });
    elContainer.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mouseup', () => { mouseDown = false; });

    // =========================================================================
    // 14. UI BUTTON WIRING
    // =========================================================================
    document.getElementById('btn-disclaimer-continue').addEventListener('click', () => { sound.unlock(); voiceEngine.unlock(); sound.playClick(); setScreen('menu'); });
    document.getElementById('btn-play').addEventListener('click',()=>startMission(undefined,{intro:true}));
    document.getElementById('cine-skip').addEventListener('click',()=>{if(gameState==='cinematic')cinematic?.finish();});
    document.getElementById('cine-mute').addEventListener('click',()=>{toggleMute();syncCinematicMute();});
    document.getElementById('btn-chapters').addEventListener('click',()=>{refreshCampaignMenu();document.getElementById('modal-chapters').classList.remove('hidden');});
    document.getElementById('btn-chapters-close').addEventListener('click',()=>document.getElementById('modal-chapters').classList.add('hidden'));
    document.getElementById('btn-next-chapter').addEventListener('click',startChapterInPlace);
    document.getElementById('btn-phone-call').addEventListener('click',()=>{
      if(gameState!=='phone'||campaign.task?.kind!=='call'||callTimer)return;
      phoneState.activeChat='mummy';pushPhoneMessage('mummy','Mummy ❤️','Beta? Haan, awaaz aa rahi hai! Sambhal ke rehna, ghar jaldi aana.');
      document.getElementById('btn-phone-call').textContent='CALL CONNECTED…';
      callTimer=setTimeout(()=>{callTimer=null;if(gameState!=='phone'||campaign.task?.kind!=='call')return;const before=campaign.step;if(campaign.event('call'))afterCampaignChange(before);},1700);
    });
    document.getElementById('btn-howto').addEventListener('click', () => elHowTo.classList.remove('hidden'));
    document.getElementById('btn-howto-close').addEventListener('click', () => elHowTo.classList.add('hidden'));
    document.getElementById('btn-howto-ok').addEventListener('click', () => elHowTo.classList.add('hidden'));

    function toggleMute() {
      sound.setMuted(!sound.muted);prefs.muted=sound.muted;savePrefs();
      if (sound.muted){voiceEngine.stop();stopBrew();}
      const txt = sound.muted ? '🔇 Audio: OFF' : '🔊 Audio: ON';
      if(!sound.muted)sound.unlock();
      document.getElementById('btn-menu-mute').textContent = txt;
      document.getElementById('btn-pause-mute').textContent = txt;
      document.getElementById('btn-hud-mute').textContent = sound.muted ? '🔇' : '🔊';
    }
    document.getElementById('btn-menu-mute').addEventListener('click', toggleMute);
    document.getElementById('btn-pause-mute').addEventListener('click', toggleMute);
    document.getElementById('btn-hud-mute').addEventListener('click', toggleMute);
    for(const id of ['music-vol','pause-music-vol']){
      const slider=document.getElementById(id);
      slider.addEventListener('input',()=>{const v=Number(slider.value);sound.setMusicVolume(v/100);prefs.music=v;savePrefs();for(const key of ['music-vol','pause-music-vol'])document.getElementById(key).value=v;for(const key of ['music-val','pause-music-val'])document.getElementById(key).textContent=v+'%';});
    }

    function toggleTouchUI() { touchUIEnabled = !touchUIEnabled;prefs.touch=touchUIEnabled;savePrefs();syncTouchUIButtons(); }
    document.getElementById('btn-menu-touch').addEventListener('click', toggleTouchUI);
    document.getElementById('btn-pause-touch').addEventListener('click', toggleTouchUI);

    function setExposure(valInt) {
      const exp = Number(valInt) / 100;prefs.brightness=Number(valInt);savePrefs();
      document.getElementById('brightness-slider').value = valInt;
      document.getElementById('pause-brightness-slider').value = valInt;
      document.getElementById('brightness-val').textContent = exp.toFixed(2) + '×';
      document.getElementById('pause-brightness-val').textContent = exp.toFixed(2) + '×';
      if (renderer) renderer.toneMappingExposure = exp;
    }
    document.getElementById('brightness-slider').addEventListener('input', e => setExposure(e.target.value));
    document.getElementById('pause-brightness-slider').addEventListener('input', e => setExposure(e.target.value));

    document.getElementById('btn-toggle-minimap').addEventListener('click',toggleMinimap);
    document.getElementById('btn-hud-cam').addEventListener('click', toggleCameraMode);
    document.getElementById('btn-pause-cam').addEventListener('click', toggleCameraMode);
    document.getElementById('btn-hud-fs').addEventListener('click', () => {
      try { if (!document.fullscreenElement) document.documentElement.requestFullscreen(); else document.exitFullscreen(); } catch (e) {}
    });
    document.getElementById('btn-hud-pause').addEventListener('click', () => setScreen('paused'));
    document.getElementById('btn-resume-top').addEventListener('click', () => { sound.unlock();setScreen('playing'); requestLock(); });
    document.getElementById('btn-pause-menu').addEventListener('click', () => setScreen('menu'));

    const tabMap = document.getElementById('tab-map'), tabSet = document.getElementById('tab-settings');
    const panelMap = document.getElementById('pause-panel-map'), panelSet = document.getElementById('pause-panel-settings');
    tabMap.addEventListener('click', () => {
      tabMap.className = 'flex-1 py-2.5 text-amber-400 border-b-2 border-amber-400 bg-amber-500/10';
      tabSet.className = 'flex-1 py-2.5 text-zinc-400 hover:text-white border-b-2 border-transparent';
      panelMap.classList.remove('hidden'); panelSet.classList.add('hidden');
      renderPauseMapAndDirectory();
    });
    tabSet.addEventListener('click', () => {
      tabSet.className = 'flex-1 py-2.5 text-amber-400 border-b-2 border-amber-400 bg-amber-500/10';
      tabMap.className = 'flex-1 py-2.5 text-zinc-400 hover:text-white border-b-2 border-transparent';
      panelSet.classList.remove('hidden'); panelMap.classList.add('hidden');
    });

    document.getElementById('hud-task').addEventListener('click',()=>revealHudBrief());
    document.getElementById('btn-hud-msg').addEventListener('click', () => setScreen('phone'));
    document.getElementById('phone-toast').addEventListener('click', () => {const id=document.getElementById('phone-toast').dataset.chat;if(id&&phoneState.chats[id])phoneState.activeChat=id;setScreen('phone');});
    if(window.visualViewport){const adaptPhone=()=>document.documentElement.style.setProperty('--phone-h',window.visualViewport.height+'px');window.visualViewport.addEventListener('resize',adaptPhone);adaptPhone();}
    document.getElementById('phone-compose').addEventListener('submit',e=>{
      e.preventDefault();const input=document.getElementById('phone-compose-input');
      if(sendPhoneMessage(phoneState.activeChat,input.value))input.value='';
    });
    document.getElementById('btn-phone-close').addEventListener('click', () => { setScreen('playing'); requestLock(); });

    document.getElementById('btn-retry').addEventListener('click',()=>startMission(campaign.index));
    document.getElementById('btn-gameover-menu').addEventListener('click', () => setScreen('menu'));
    document.getElementById('btn-play-again').addEventListener('click',()=>startMission(0,{intro:true}));
    document.getElementById('btn-victory-menu').addEventListener('click', () => setScreen('menu'));

    // Final settings, one difficulty per campaign, mobile layout editor.
    function minimapEnabled(){return prefs.map[mode]??profile.minimap;}
    function applyMinimap(){
      const on=minimapEnabled();
      document.getElementById('minimap-wrap').classList.toggle('hidden',!on);
      for(const id of ['menu-minimap','pause-minimap','btn-toggle-minimap']){
        const el=document.getElementById(id);el.textContent=(id==='btn-toggle-minimap'?'MAP ':'MINIMAP: ')+(on?'ON':'OFF');el.setAttribute('aria-pressed',String(on));
      }
    }
    function toggleMinimap(){prefs.map[mode]=!minimapEnabled();savePrefs();applyMinimap();}
    function applyControlLayout(){
      const w=window.innerWidth,h=window.innerHeight;if(!w||!h)return;
      const layout=effectiveLayout(prefs.layouts[orientation(w,h)],w,h);
      // On unusually small resized windows, prevent overlapping controls from becoming unusable.
      const resolved=CONTROL_IDS.some(id=>intersects(id,layout[id],layout,w,h))?defaultLayout(w,h):layout;
      elTouchControls.classList.add('custom-layout');document.getElementById('action-pad').classList.add('custom-layout');
      for(const id of CONTROL_IDS){
        const q=resolved[id],d=controlDimensions(id,w,h,q.size),el=document.getElementById(id);
        Object.assign(el.style,{left:q.x*w+'px',top:q.y*h+'px',width:d.w+'px',height:d.h+'px',right:'auto',bottom:'auto',transform:'translate(-50%, -50%)',opacity:String(q.opacity)});
        if(id==='joy-zone'){
          Object.assign(joyBase.style,{width:d.w+'px',height:d.h+'px'});
          joyKnob.style.width=Math.round(d.w*.405)+'px';joyKnob.style.height=Math.round(d.h*.405)+'px';
        }
      }
    }
    function syncPreferencesUI(){
      for(const key of Object.keys(MODES))document.getElementById('mode-'+key).setAttribute('aria-pressed',String(key===mode));
      document.getElementById('mode-description').textContent=mode==='easy'?'Quieter footsteps · 4 flashes · generous time':mode==='hard'?'Original challenge · 3 flashes · balanced AI':'Sharper senses · 2 flashes · limited radar hints';
      for(const tag of ['menu','pause']){
        for(const key of ['voice','effects','sensitivity']){
          document.getElementById(tag+'-'+key).value=String(prefs[key]);
          document.getElementById(tag+'-'+key+'-value').textContent=prefs[key]+'%';
        }
        document.getElementById(tag+'-graphics').value=prefs.graphics;
        const gradeBtn=document.getElementById(tag+'-grade');
        gradeBtn.textContent='COLOR GRADE: '+(prefs.colorGrade?'CINEMATIC':'CLASSIC');
        gradeBtn.setAttribute('aria-pressed',String(prefs.colorGrade));
      }
      sound.musicVolume=prefs.music/100;
      for(const key of ['music-vol','pause-music-vol'])document.getElementById(key).value=String(prefs.music);
      for(const key of ['music-val','pause-music-val'])document.getElementById(key).textContent=prefs.music+'%';
      for(const key of ['brightness-slider','pause-brightness-slider'])document.getElementById(key).value=String(prefs.brightness);
      for(const key of ['brightness-val','pause-brightness-val'])document.getElementById(key).textContent=(prefs.brightness/100).toFixed(2)+'×';
      const audioLabel=sound.muted?'🔇 Audio: OFF':'🔊 Audio: ON';
      for(const key of ['btn-menu-mute','btn-pause-mute'])document.getElementById(key).textContent=audioLabel;
      document.getElementById('btn-hud-mute').textContent=sound.muted?'🔇':'🔊';
      applyMinimap();syncTouchUIButtons();
      document.getElementById('map-enemy-legend').classList.toggle('hidden',!profile.clues);
      document.getElementById('map-target-legend').classList.toggle('hidden',!profile.clues);
    }
    let editLayout=null,editOrientation='portrait',previewId='joy-zone',layoutDrag=null;
    const labelFor=id=>({'joy-zone':'JOYSTICK','touch-use':'USE / HIDE','touch-snap':'SNAP','touch-torch':'TORCH','touch-run':'RUN'})[id];
    function renderLayoutPreview(){
      if(!editLayout)return;
      const w=window.innerWidth,h=window.innerHeight,portrait=editOrientation==='portrait';
      const preview=document.getElementById('layout-preview');
      const scale=Math.min((portrait?Math.min(w-28,480):Math.min(w*.46,620))/w,(portrait?h*.48:h*.60)/h);
      preview.style.width=Math.round(w*scale)+'px';preview.style.height=Math.round(h*scale)+'px';
      for(const id of CONTROL_IDS){
        const q=editLayout[id],d=controlDimensions(id,w,h,q.size),el=document.getElementById('preview-'+id);
        Object.assign(el.style,{left:(q.x*100)+'%',top:(q.y*100)+'%',width:Math.round(d.w*scale)+'px',height:Math.round(d.h*scale)+'px',opacity:String(q.opacity),
          fontSize:(id==='joy-zone'?Math.max(15,d.w*scale*.31):Math.max(6,11*scale))+'px'});
        el.classList.toggle('is-selected',id===previewId);
      }
      const current=editLayout[previewId];
      document.getElementById('layout-selected').textContent=labelFor(previewId);
      document.getElementById('layout-size').value=String(Math.round(current.size*100));
      document.getElementById('layout-opacity').value=String(Math.round(current.opacity*100));
      document.getElementById('layout-size-val').textContent=Math.round(current.size*100)+'%';
      document.getElementById('layout-opacity-val').textContent=Math.round(current.opacity*100)+'%';
      document.getElementById('layout-orientation').textContent=(portrait?'PORTRAIT':'LANDSCAPE')+' · saved separately';
    }
    function openLayout(){
      if(!['menu','paused'].includes(gameState))return;
      editOrientation=orientation(window.innerWidth,window.innerHeight);previewId='joy-zone';layoutDrag=null;
      editLayout=effectiveLayout(prefs.layouts[editOrientation],window.innerWidth,window.innerHeight);
      if(CONTROL_IDS.some(id=>intersects(id,editLayout[id],editLayout,window.innerWidth,window.innerHeight)))editLayout=defaultLayout(window.innerWidth,window.innerHeight);
      document.getElementById('layout-feedback').textContent='';document.getElementById('layout-editor').classList.remove('hidden');renderLayoutPreview();
    }
    function closeLayout(save){
      if(!editLayout)return;
      if(save){prefs.layouts[editOrientation]=editLayout;savePrefs();touchUIEnabled=true;prefs.touch=true;savePrefs();syncTouchUIButtons();applyControlLayout();}
      editLayout=null;layoutDrag=null;document.getElementById('layout-editor').classList.add('hidden');
    }
    function changePreview(id,candidate){
      if(!editLayout)return;
      const w=window.innerWidth,h=window.innerHeight;
      const q=clampControl(id,candidate,w,h);
      if(intersects(id,q,editLayout,w,h)){
        document.getElementById('layout-feedback').textContent='Leave space between controls.';renderLayoutPreview();return;
      }
      editLayout[id]=q;document.getElementById('layout-feedback').textContent='';renderLayoutPreview();
    }
    function initPreferences(){
      syncPreferencesUI();applyControlLayout();
      for(const key of Object.keys(MODES))document.getElementById('mode-'+key).addEventListener('click',()=>selectMode(key));
      for(const tag of ['menu','pause']){
        document.getElementById(tag+'-minimap').addEventListener('click',toggleMinimap);
        document.getElementById(tag+'-layout').addEventListener('click',openLayout);
        document.getElementById(tag+'-grade').addEventListener('click',()=>{
          prefs.colorGrade=!prefs.colorGrade;savePrefs();syncPreferencesUI();
        });
        for(const key of ['voice','effects','sensitivity']){
          const slider=document.getElementById(tag+'-'+key);
          slider.addEventListener('input',()=>{
            prefs[key]=Number(slider.value);
            if(key==='voice'){voiceEngine.masterVol=prefs.voice/100;if(prefs.voice===0)voiceEngine.stop();}
            if(key==='effects'){sound.effectsVolume=prefs.effects/100;if(brewAudio)brewAudio.volume=.65*sound.effectsVolume;if(sound.gateAudio)sound.gateAudio.volume=.85*sound.effectsVolume;if(prefs.effects===0)sound.stopGate();}
            savePrefs();syncPreferencesUI();
          });
        }
        document.getElementById(tag+'-graphics').addEventListener('change',e=>{
          if(!['auto','low','medium','high'].includes(e.target.value))return;prefs.graphics=e.target.value;savePrefs();
          adaptive.select(prefs.graphics);applyRenderQuality();
          syncPreferencesUI();
        });
      }
      for(const id of CONTROL_IDS){
        const el=document.getElementById('preview-'+id);
        el.addEventListener('pointerdown',e=>{
          if(!editLayout)return;e.preventDefault();previewId=id;
          const rect=document.getElementById('layout-preview').getBoundingClientRect(),q=editLayout[id];
          layoutDrag={id,p:e.pointerId,dx:(e.clientX-rect.left)/rect.width-q.x,dy:(e.clientY-rect.top)/rect.height-q.y};
          el.setPointerCapture?.(e.pointerId);renderLayoutPreview();
        });
        el.addEventListener('pointermove',e=>{
          if(!layoutDrag||layoutDrag.p!==e.pointerId||layoutDrag.id!==id)return;
          const rect=document.getElementById('layout-preview').getBoundingClientRect();
          changePreview(id,{...editLayout[id],x:(e.clientX-rect.left)/rect.width-layoutDrag.dx,y:(e.clientY-rect.top)/rect.height-layoutDrag.dy});
        });
        for(const ev of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(ev,()=>{layoutDrag=null;});
        el.addEventListener('click',()=>{if(editLayout){previewId=id;renderLayoutPreview();}});
      }
      document.getElementById('layout-size').addEventListener('input',e=>{if(editLayout)changePreview(previewId,{...editLayout[previewId],size:Number(e.target.value)/100});});
      document.getElementById('layout-opacity').addEventListener('input',e=>{if(editLayout)changePreview(previewId,{...editLayout[previewId],opacity:Number(e.target.value)/100});});
      document.getElementById('layout-reset').addEventListener('click',()=>{editLayout=defaultLayout(window.innerWidth,window.innerHeight);document.getElementById('layout-feedback').textContent='Default layout restored.';renderLayoutPreview();});
      document.getElementById('layout-left').addEventListener('click',()=>{if(!editLayout)return;for(const id of CONTROL_IDS)editLayout[id].x=1-editLayout[id].x;renderLayoutPreview();});
      document.getElementById('layout-save').addEventListener('click',()=>closeLayout(true));
      document.getElementById('layout-cancel').addEventListener('click',()=>closeLayout(false));
      window.addEventListener('resize',()=>{
        applyControlLayout();
        if(editLayout){
          const next=orientation(window.innerWidth,window.innerHeight);
          if(next!==editOrientation)closeLayout(false);else{editLayout=effectiveLayout(editLayout,window.innerWidth,window.innerHeight);renderLayoutPreview();}
        }
      });
    }

    initPreferences();
    if(document.readyState==='complete')bootGame();else window.addEventListener('load',bootGame,{once:true});