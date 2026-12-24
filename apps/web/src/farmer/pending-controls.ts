import type {ControlDraft} from "../types";
import { isRecord, kept, readBack, visit } from "./storage.ts";
export type PendingControl = {draft:ControlDraft; revision:string; requestId:string; uncertain?:boolean; context?:{alertId:string;occurrenceId:string}|null;
  /** When it was last sent. */ sentAt?:number;
  /** The line itself failed. Otherwise the farm took the request and gave no answer in time: it may still be at work on it. */ dropped?:boolean;
  /** How often the question was put again after a lookup that did not find it. */ round?:number;
  /** The farm had it on record before it was last sent: a "no" to that sending says nothing of the earlier one. */ onRecord?:boolean;
  /** It was sent before and had no answer, whether or not the farm had it when it was looked for: the same holds of a "no" to the next sending. */ earlier?:boolean;
  /** Sent again and turned down while the earlier one stood on record without its machine's answer: looking again may never tell more. */ refused?:boolean};
/** What a screen needs of a kept request to name it and to look it up. */
const isPending=(p:unknown):p is PendingControl=>isRecord(p)&&typeof p.requestId==="string"&&isRecord(p.draft)&&typeof p.draft.target==="string"
  &&(p.draft.zoneId==null||typeof p.draft.zoneId==="string")&&(typeof p.draft.value==="number"||typeof p.draft.value==="boolean");
const prefix=(farm:string)=>`farmer.control.${farm}.`;
const key=(farm:string,p:PendingControl)=>prefix(farm)+p.requestId;
export function pendingControls(farm:string):PendingControl[]{
  // Preserve uncertain requests saved by the previous interface version.
  try {const old=JSON.parse(visit.get("farmer.pendingControl")??"null");
    if((old?.draft?.farmId===farm || (!old?.draft?.farmId && farm==="farm-wasabi-a"))&&old?.requestId&&old?.draft?.target){rememberControl(farm,old);visit.remove("farmer.pendingControl");}
  } catch { /* Keep unreadable legacy data available for diagnosis. */ }
  // One that cannot be read says nothing about any machine, and would stand in the way of every one that can.
  return kept.keys().filter(k=>k.startsWith(prefix(farm))).flatMap(k=>readBack(kept.get(k),isPending)??[]);
}
export function rememberControl(farm:string,p:PendingControl){kept.set(key(farm,p),JSON.stringify({...p,uncertain:true}));}
export function forgetControl(farm:string,p:PendingControl){kept.remove(key(farm,p));}

// Requests whose answer is still awaited. They outlive the screen that sent them: leaving it and coming back finds them on their way, not unknown.
const flights=new Map<string,Promise<unknown>>();
/** Sends a request once: asked for again while it is on its way, it is the same one. */
export function sendControl<T>(requestId:string,send:()=>Promise<T>):Promise<T>{
  const flying=flights.get(requestId) as Promise<T>|undefined;
  if(flying) return flying;
  const flight=send().finally(()=>flights.delete(requestId));
  flights.set(requestId,flight);
  return flight;
}
export const controlInFlight=<T>(requestId:string)=>flights.get(requestId) as Promise<T>|undefined;
/** Sent, not on its way any more, and without an answer. */
export const unconfirmedControls=(farm:string)=>pendingControls(farm).filter(p=>!flights.has(p.requestId));
/** The briefing's item for a request (ai-brief.ts makes it from the machine). */
export const pendingItemId=(p:Pick<PendingControl,"draft">)=>`pending:${p.draft.zoneId??null}:${p.draft.target}`;
