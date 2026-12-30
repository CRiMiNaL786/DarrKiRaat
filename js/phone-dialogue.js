// Original fictional contacts. Local and deterministic: no network or real messaging.
const match=(t,re)=>re.test(t);
export function contactReply(chat, message, context, turn=0){
  const q=String(message).toLowerCase().replace(/[^a-z0-9\s]/g,' ');
  const {count=0,remaining=[],room='Central Corridor',stamina=100,hidden=false,inSafe=false,chased=false,suspicious=false,nearest='',photos=0}=context||{};
  const missionTask=context?.missionTask;
  const objective=missionTask?('Mission '+context.missionNumber+' — '+context.missionTitle+': '+missionTask+'.'):remaining.length?'Still missing: '+remaining.join(', ')+'.':'All four items are secured. Head to the north exit.';
  const tip=nearest?('Next objective: '+nearest+'. '):'';
  const status=chased?'Dostman is chasing you!':suspicious?'He is investigating a noise.':hidden?'You are hidden.':inSafe?'You are in a safe room.':'You are currently in '+room+'.';
  const danger=match(q,/dostman|mitraman|chase|behind|danger|darr|dar lag|scared|bach|help|suspicious|heard|noise|run|bhaag/);
  const location=match(q,/where|kahan|kidhar|location|map|room|exit|raasta|cctv|camera/);
  const food=match(q,/chai|doodh|patti|adrak|tea|khana|food|hungry|bhook/);
  const progress=match(q,/item|objective|mission|tape|collect|done|progress|secured|finish/);
  const thanks=match(q,/thank|shukriya|ok|theek|haan|yes|sure/);
  const tired=match(q,/stamina|tired|thak|rest|recover|exhaust/);
  if(chat==='editor'){
    if(danger||chased)return 'Amaan, TRP baad mein! '+status+' Break line of sight, walk quietly, or use SNAP if he is facing you.';
    if(tired)return 'Stamina '+Math.round(stamina)+'%. Stop sprinting for a bit. Safe rooms recover stamina faster.';
    if(match(q,/cctv|security|camera/))return 'Check the Security Room or Control Annex in the south wing. Their consoles show live feeds. Don’t get caught at the desk!';
    if(location||progress||food)return tip+objective+(missionTask?'':' ('+count+'/4).');
    if(match(q,/photo|snap|pic|shot/))return photos+' photos so far. A successful SNAP gives you five seconds to escape!';
    if(thanks)return ['Good. Keep the camera ready.','Copy that. Studio is waiting for your report.','And please, no unnecessary heroics!'][turn%3];
    return ['Copy, reporter. '+status+' '+tip+objective,'Breaking news is ready, but first bring the evidence. '+(missionTask?objective:count+'/4 items collected.'),'Roger. Send me your progress or ask where to go next.'][turn%3];
  }
  if(chat==='mummy'){
    if(danger||chased)return 'Amaan beta! Phone band kar aur pehle safe jagah pe ja. '+(chased?'Woh peeche hai!':'Dheere chalna.')+' Main yahin hoon ❤️';
    if(tired||stamina<35)return 'Beta, stamina sirf '+Math.round(stamina)+'% hai. Thoda sa ruk, paani pi aur saans le. Bhaagna band!';
    if(food&&missionTask)return 'Beta, '+objective+' Apna khayal rakhna ☕';
    if(food)return 'Chai zaroor banana, lekin pehle ghar waapas aa. Adrak Library mein aur doodh Canteen mein hai ☕';
    if(match(q,/love|miss|mummy|mom|maa|ammi|ghar|home/))return ['Main bhi tujhe miss karti hoon beta ❤️ Jaldi ghar aa.','Allah khair kare beta. Pehle apna khayal rakh.','Ghar pe garam chai aur khana tayyar hai. Bas aaraam se aa.'][turn%3];
    if(location||progress)return missionTask?('Beta, '+objective+' Dheere dheere jaana.'):count===4?'Sab mil gaya? Shabash! North Exit se seedha ghar aa.':'Abhi '+count+'/4 cheezein mili hain. '+tip+'Dheere dheere, beta.';
    if(thanks)return ['Mera achha beta ❤️','Bas sambhal ke rehna.','Haan beta, main wait kar rahi hoon.'][turn%3];
    return ['Beta main sun rahi hoon. '+status+' Safe room mile to thodi der aaram karna.','Koi hero banne ki zaroorat nahi hai, Amaan 😂','Pehle ghar aa, phir poori kahani sunana.'][turn%3];
  }
  if(chat==='group'){
    if(danger)return 'Raju: Bhai sprint ki awaaz corridor mein goonjti hai! Aakhri footstep wali jagah check karega. Walk kar.';
    if(match(q,/cctv|security|camera/))return 'Raju: South wing ke CCTV room mein console check kar. Feed select karke dekh!';
    if(location||progress)return 'Pinky: '+tip+objective;
    return ['Raju: Studio live hai, reporter missing hai 😂','Producer: Amaan, update bhej! '+(missionTask?objective:count+'/4 objectives.'),'Pinky: Chai cold ho gayi. Evidence pehle!'][turn%3];
  }
  if(match(q,/door|hide|safe|danger|run|dostman|mitraman/))return 'Insider: Closed doors reduce sound, but sprinting can still be heard around corners. Use tables or cupboards after breaking sight.';
  if(match(q,/cctv|security|camera/))return 'Insider: The Security Room and Control Annex both have live camera consoles. The two safe rooms are camera-free.';
  if(location||progress||food)return 'Insider: '+tip+objective+' Check the map for named rooms.';
  return ['Insider: I know this palace. Ask me about the exit, cameras or hiding.','Insider: The safe rooms are real. He cannot enter them.','Insider: Don’t trust a quiet corridor. Listen before you sprint.'][turn%3];
}
