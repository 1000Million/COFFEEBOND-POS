import {auth} from '../firebase';
import {readDesktopClock} from './desktopClock';
import {observe,establishStationAuthority,verifyStationTime,sameForeground,type Observation} from './authority';
import {digest,sign,type Snapshot} from './journal';
import {stationRequest} from './localPrint';

// Provisioned outside the browser and embedded in this release. Rotation requires
// verification of the station's new public identity and a new Staff release.
const sector51='L0qB13uuPxHvv089YtGQ';
const productionStation='fb42ab9b-2c9b-4264-a81c-4a8364ffd818';
const productionPin='e7b1ba66815ab5495a1d4a0032d506bb0afb2039849039587c786baf221fa912';
const localTest=import.meta.env.VITE_OFFLINE_LOCAL_ONLY==='true'
  && import.meta.env.VITE_FIREBASE_PROJECT_ID==='demo-coffee-bond-offline' && location.hostname==='127.0.0.1';
type StationSnapshot=Snapshot & {printStationPublicKey?:string};
type Sample={started:Observation;serverTime:number};
type ClockCheck={key:string;started:Observation;ok:boolean};
const keyOf=(s:Snapshot)=>JSON.stringify([s.id,s.uid,s.storeId,s.deviceId,s.expiresAt]);
let lastCheck:ClockCheck|null=null;
let checking:{key:string;job:Promise<Sample>}|null=null;
let resuming:{key:string;job:Promise<void>}|null=null;
const recovery=import.meta.env.VITE_TILL_RECOVERY_ONLY==='true';
const unavailable='Reconnect to authorize new Cash. The original offline session clock is unavailable. Saved bills and receipts are available.';

// The UI may offer setup after a failed proof. No authority decision depends on this error type.
export class UnverifiedRestartClock extends Error {
 constructor() { super(unavailable); }
}

async function attest(snapshot:StationSnapshot) {
 const expectedId=localTest?import.meta.env.VITE_TILL_TEST_STATION_ID:productionStation;
 const pin=localTest?import.meta.env.VITE_TILL_TEST_STATION_PIN:productionPin;
 if(!pin || snapshot.storeId!==sector51 || snapshot.tableWorkflowVersion!==1 || !snapshot.printStationPublicKey
   || !snapshot.printStationId || snapshot.printStationId!==expectedId || snapshot.tableOwnership?.deviceId!==snapshot.deviceId
   || snapshot.tableOwnership?.storeId!==sector51 || document.visibilityState!=='visible' || auth.currentUser?.uid!==snapshot.uid) throw Error(unavailable);
 const der=Uint8Array.from(atob(snapshot.printStationPublicKey.replace(/-----[^-]+-----|\s/g,'')),ch=>ch.charCodeAt(0));
 const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',der)),n=>n.toString(16).padStart(2,'0')).join('');
 if(actual!==pin)throw Error(unavailable);
 const nonce=crypto.randomUUID(), snapshotDigest=await digest(snapshot);
 const challenge={action:'RESUME',nonce,snapshotId:snapshot.id,snapshotDigest,uid:snapshot.uid,storeId:sector51,deviceId:snapshot.deviceId};
 const signature=await sign(challenge);
 const started=observe();
 const reply=await stationRequest('resume',{challenge,signature},snapshot,nonce);
 if(reply.state!=='RESUMED' || reply.nonce!==nonce || reply.snapshotId!==snapshot.id || reply.snapshotDigest!==snapshotDigest
   || reply.uid!==snapshot.uid || reply.storeId!==sector51 || reply.deviceId!==snapshot.deviceId || reply.stationId!==expectedId
   || reply.expiresAt!==snapshot.expiresAt || document.visibilityState!=='visible' || auth.currentUser?.uid!==snapshot.uid) throw Error(unavailable);
 return {started,serverTime:reply.serverTime as number};
}

// The cached check only labels the indicator. A resumed document always asks the
// witness for a new signed challenge and never establishes authority from this cache.
function sample(snapshot:Snapshot) {
 const key=keyOf(snapshot);
 if(recovery || document.visibilityState!=='visible' || auth.currentUser?.uid!==snapshot.uid) return Promise.reject(Error(unavailable));
 if(checking?.key===key)return checking.job;
 const started=observe();
 const job=readDesktopClock(snapshot).catch(()=>{
   if(!snapshot.printStationId)throw Error(unavailable);
   return attest(snapshot);
 }).then(result=>{
   if(!sameForeground(started) || auth.currentUser?.uid!==snapshot.uid) throw Error(unavailable);
   verifyStationTime(snapshot,result.started,result.serverTime);
   if(checking?.job===job)lastCheck={key,started,ok:true};
   return result;
 }).catch(()=>{
   if(checking?.job===job)lastCheck={key,started,ok:false};
   throw Error(unavailable);
 }).finally(()=>{if(checking?.job===job)checking=null;});
 checking={key,job};return job;
}

export async function checkClockContinuity(snapshot:Snapshot,force=false) {
 const key=keyOf(snapshot);
 if(force && checking?.key===key)await checking.job.catch(()=>{});
 const recent=lastCheck;
 if(!force && recent?.key===key && sameForeground(recent.started)
   && performance.now()-recent.started.mono < (recent.ok?30000:15000)) return recent.ok;
 try {await sample(snapshot);return true;} catch {return false;}
}

export function resumeOfflineSession(snapshot:Snapshot):Promise<void> {
 const key=keyOf(snapshot);
 if(resuming?.key===key)return resuming.job;
 if(lastCheck?.key===key && !lastCheck.ok && sameForeground(lastCheck.started) && performance.now()-lastCheck.started.mono<3000)
   return Promise.reject(new UnverifiedRestartClock());
 const job=sample(snapshot).catch(()=>{throw new UnverifiedRestartClock();}).then(result=>establishStationAuthority(snapshot,result.started,result.serverTime))
   .finally(()=>{if(resuming?.job===job)resuming=null;});
 resuming={key,job};return job;
}
