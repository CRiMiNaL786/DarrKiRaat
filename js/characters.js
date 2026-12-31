import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { installClothRig } from './cloth-rig.js?v=0.1.5';

// External models are always kept in-place. Navigation and collision remain in game.js.
export class CharacterAnimator {
  constructor(model, clips = []) {
    this.model = model;
    this.clips = clips;
    this.cloth = installClothRig(model);
    this.mixer = new THREE.AnimationMixer(model);
    this.actions = new Map();
    for (const clip of clips) this.actions.set(clip.name.trim().toLowerCase(), this.mixer.clipAction(clip));
    this.current = null;
    this.oneShot = 0;
    this.fading = new Map();
    this.rate = 1;
    this.jaw = model.getObjectByName('jaw');
    this.jawRest = this.jaw?.quaternion.clone();
    this.eyes = ['eye.L','eye.R'].map(n=>(model.getObjectByName(n)||model.getObjectByName(n.replace('.','')))).filter(Boolean).map(b=>({bone:b,rest:b.scale.clone()}));
    this.jawAmount=0;this.blinkTime=2.2;this.blinkRemaining=0;
    this.faceAxis=new THREE.Vector3(1,0,0);
    this.faceQuat=new THREE.Quaternion();
  }
  find(name) {
    const keys = [name.toLowerCase(), ...({
      idle:['stand','rest'], walk:['walking','patrol'], run:['running','chase','sprint'],
      pose:['posenamaste','stun','taunt'], posenamaste:['pose','stun','taunt'], posewave:['pose','stun'], posevictory:['pose','stun'],
      speak:['talk','taunt','pose','idle'], lookaround:['scan','idle'], attack:['capture','jumpscare'], flash:['snap','camera']
    }[name.toLowerCase()] || [])];
    for (const key of keys) {
      if (this.actions.has(key)) return this.actions.get(key);
      for (const [label, a] of this.actions) if (label.endsWith('|'+key) || label.endsWith('_'+key)) return a;
    }
    return null;
  }
  play(name, once = false, force = false) {
    let next = this.find(name);
    if (!next && !once) next = this.find('idle') || this.actions.values().next().value;
    if (!next) return false;
    if (this.current === next && !force) return true;
    const previous = this.current;
    // Cancel obsolete fade tails, and never stop an action that has been reused.
    for(const [action] of this.fading)if(action!==previous&&action!==next){action.stop();this.fading.delete(action);}
    this.fading.delete(next);
    next.reset();
    next.enabled = true;
    next.setEffectiveTimeScale(1);
    next.setEffectiveWeight(1);
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    next.clampWhenFinished = once;
    next.play();
    if (previous && previous !== next) {
      previous.crossFadeTo(next, .19, false);
      this.fading.set(previous,.21);
    }
    this.current = next;
    return true;
  }
  trigger(name) {
    if (!this.play(name, true, true)) return;
    this.oneShot = this.current.getClip().duration;
  }
  update(dt, state, cadence=1) {
    if (this.oneShot > 0) this.oneShot = Math.max(0, this.oneShot - dt);
    else this.play(state);
    const target=this.oneShot>0?1:Math.max(.55,Math.min(1.8,cadence));
    this.rate+=(target-this.rate)*Math.min(1,dt*9);
    if(this.current)this.current.setEffectiveTimeScale(this.rate);
    this.mixer.update(dt);
    const clip=this.current?.getClip();
    this.cloth?.update(dt,clip?.name,this.current?.time,clip?.duration);
    for(const [action,time] of this.fading){
      if(time<=dt){if(action!==this.current)action.stop();this.fading.delete(action);}
      else this.fading.set(action,time-dt);
    }
  }
  // The new rig keeps jaw and eyelid joints independent of the body mixer.
  // Speech amount comes from the game's actual voice analyser where available.
  updateFace(dt, speech=0) {
    this.jawAmount+=(Math.max(0,Math.min(1,speech))-this.jawAmount)*Math.min(1,dt*(speech>this.jawAmount?24:14));
    if(this.jaw&&this.jawRest){
      this.faceQuat.setFromAxisAngle(this.faceAxis,.24*this.jawAmount);
      this.jaw.quaternion.copy(this.jawRest).multiply(this.faceQuat);
    }
    this.blinkTime-=dt;
    if(this.blinkTime<=0){this.blinkRemaining=.155;this.blinkTime=2.7+Math.random()*2.3;}
    let blink=0;
    if(this.blinkRemaining>0){this.blinkRemaining=Math.max(0,this.blinkRemaining-dt);blink=Math.sin(Math.PI*(1-this.blinkRemaining/.155));}
    for(const {bone,rest} of this.eyes){
      bone.scale.copy(rest);bone.scale.y*=1-.91*blink;
    }
  }
  dispose() { this.cloth?.reset(); this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.model); }
}

export function fitModel(model, height) {
  model.updateMatrixWorld(true);
  const initial = new THREE.Box3().setFromObject(model);
  const size = initial.getSize(new THREE.Vector3());
  if (!Number.isFinite(size.y) || size.y < .001) throw new Error('Invalid model bounds');
  const container = new THREE.Group();
  container.add(model);
  container.scale.setScalar(height / size.y);
  container.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(container);
  const center = box.getCenter(new THREE.Vector3());
  container.position.set(-center.x, -box.min.y, -center.z);
  model.traverse(o => { if (o.isSkinnedMesh) o.frustumCulled = false; });
  return container;
}

// A separate scene guarantees the face cannot be hidden by walls, torch state or props.
export class ScareView {
  constructor(loadedContainer, clips) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x090509);
    this.model = clone(loadedContainer);
    this.scene.add(this.model);
    const head = this.model.getObjectByName('head'),left=this.model.getObjectByName('eye.L')||this.model.getObjectByName('eyeL'),right=this.model.getObjectByName('eye.R')||this.model.getObjectByName('eyeR');
    this.model.updateMatrixWorld(true);
    this.focus=left&&right?left.getWorldPosition(new THREE.Vector3()).lerp(right.getWorldPosition(new THREE.Vector3()),.5).add(new THREE.Vector3(0,-.085,0)):
      head ? head.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0,.17,0)) : new THREE.Vector3(0,2.05,0);
    this.camera = new THREE.PerspectiveCamera(50,1,.025,10);
    this.scene.add(new THREE.HemisphereLight(0xc8d9e8,0x40222a,1.6));
    const light = new THREE.DirectionalLight(0xffdbc0,3.0); light.position.set(-1,3,3);this.scene.add(light);
    const red = new THREE.PointLight(0xff3920,8,4,2);red.position.set(.8,2,0);this.scene.add(red);
    this.animator = new CharacterAnimator(this.model,clips);
    this.animator.trigger('Attack');
    this.elapsed=0;
  }
  draw(renderer, dt, aspect) {
    this.elapsed+=dt;
    this.animator.update(dt,'Attack');this.animator.updateFace(dt,.65*Math.sin(Math.min(1,this.elapsed/.8)*Math.PI));
    const p=Math.min(1,this.elapsed/.65);
    this.camera.aspect=aspect;
    this.camera.position.set(this.focus.x+Math.sin(this.elapsed*53)*.016,this.focus.y+Math.cos(this.elapsed*41)*.016,this.focus.z+1.04-.38*p);
    this.camera.lookAt(this.focus.x,this.focus.y,this.focus.z+.04);
    this.camera.updateProjectionMatrix();
    renderer.render(this.scene,this.camera);
  }
  dispose() { this.animator.dispose(); } // Geometry/materials are shared with loaded model.
}
