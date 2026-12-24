import { z } from 'zod';
import { fitLines, fitText, firstN } from './ai-fit';

export const triageRoles = ['org_admin', 'complaints_manager', 'agent', 'qa_reviewer'] as const;
export const triageInput = z.object({orgId:z.string().uuid(),channel:z.enum(['email','phone','chat','letter','web_form','social_media','in_person']),language:z.string().regex(/^[a-z]{2}$/),text:z.string().trim().min(1).max(20000)}).strict();
export const aiTriageSchema = z.object({
  verdict:z.enum(['complaint','not_complaint','unsure']), confidence:z.number().min(0).max(1),
  reasons:firstN(z.object({quote:z.string().min(1).max(2000),why:fitText(500)}).strict(),12),
  product:z.enum(['payment_account','card','credit_transfer','direct_debit','e_money_wallet','merchant_acquiring','other']).nullable(),
  category:z.enum(['unauthorised_transaction','fraud_or_scam','fees_and_charges','account_blocked_or_closed','payment_delay_or_failure','refund_or_chargeback','customer_service','data_protection','other']).nullable(),
  root_cause_id:z.string().uuid().nullable(), vulnerability_signals:fitLines(12,300),
}).strict();
export type AiTriage = z.infer<typeof aiTriageSchema>;

export function luhnValid(value:string) {
  const digits=value.replace(/\D/g,''); if(!/^\d{13,19}$/.test(digits)||/^0+$/.test(digits))return false;
  let sum=0; for(let i=digits.length-1;i>=0;i--){let n=Number(digits[i]);if((digits.length-1-i)%2){n*=2;if(n>9)n-=9;}sum+=n;}return sum%10===0;
}
/** How cards are written: one block, 4-4-4-4 (up to 3 more digits), 4-6-5 (Amex) or 4-6-4. */
const CARD_SHAPE=/^(?:\d{13,19}|\d{4} \d{4} \d{4} \d{4}(?: \d{1,3})?|\d{4} \d{6} \d{4,5})$/;
/** Finds cards inside a run of digit groups, so an amount, year or security code next to the card does not hide it. */
function redactCards(run:string) {
  const parts=run.split(/([ -])/); let count=0,text='';
  for(let i=0;i<parts.length;i+=2){
    let size=0;
    for(const n of [5,4,3,1]){const groups=parts.slice(i,i+n*2-1).filter((_,k)=>k%2===0);if(groups.length===n&&CARD_SHAPE.test(groups.join(' '))&&luhnValid(groups.join(''))){size=n;break;}}
    text+=(size?'[CARD]':parts[i]??'');if(size){count++;i+=(size-1)*2;}
    text+=parts[i+1]??'';
  }
  return {text,count};
}
/** Metadata contains counts only: never original identifiers or excerpts. */
export function redactMessage(input:string) {
  const redactions:Record<string,number>={}; let text=input;
  const replace=(pattern:RegExp,kind:string,accept:(s:string)=>boolean=()=>true)=>{text=text.replace(pattern,match=>{if(!accept(match))return match;redactions[kind]=(redactions[kind]??0)+1;return `[${kind}]`;});};
  replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu,'EMAIL');
  const ibanLengths:Record<string,number>={GB:22,DE:22,FR:27,ES:24,PT:25,PL:28,NL:18,IT:27,LT:20,SE:24,DK:18,CZ:24,RO:24,IE:22,BE:16,AT:20,FI:18,GR:27,LU:20,MT:31,CY:28,EE:20,LV:21,SK:24,SI:19,HR:21,BG:22,HU:28,NO:15,IS:26,CH:21};
  text=text.replace(/(?<![\p{L}\p{N}])[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]){11,30}/giu,match=>{
    const wanted=ibanLengths[match.slice(0,2).toUpperCase()];if(!wanted)return match;
    let digits=0,end=0;for(const char of match){end+=char.length;if(/[A-Z0-9]/i.test(char))digits++;if(digits===wanted)break;}
    if(digits!==wanted)return match;redactions['IBAN']=(redactions['IBAN']??0)+1;return '[IBAN]'+match.slice(end);
  });
  // Cards first: "£50. 4111 1111 1111 1111" must not be protected below as one long amount.
  text=text.replace(/(?<![\p{L}\p{N}])\d+(?:[ -]\d+)*(?![\p{L}\p{N}])/gu,run=>{const r=redactCards(run);if(r.count)redactions['CARD']=(redactions['CARD']??0)+r.count;return r.text;});
  // Protect dates, currency amounts and structured references before number matching.
  const protectedValues:string[]=[];
  text=text.replace(/\b[A-Z]{2,12}-\d{2,4}-[A-Z0-9-]+\b|\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b|\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b|[€£$]\s*(?:\d{1,3}(?:[,. ]\d{3})+(?!\d)|\d+)(?:[.,]\d{1,2}(?!\d))?|\b(?:\d{1,3}(?:[,. ]\d{3})+|\d+)(?:[.,]\d{1,2})?\s*(?:EUR|GBP|USD|PLN|CZK|HUF|RON|SEK|DKK|NOK|CHF|BGN|ISK)\b/giu,match=>{protectedValues.push(match);return String.fromCodePoint(0xf0000+protectedValues.length-1);});
  replace(/(?<![\p{L}\p{N}])\d(?:[ -]?\d){12,18}(?![\p{L}\p{N}])/gu,'CARD',luhnValid);
  replace(/(?<![\p{L}\p{N}])(?:\+\d{1,3}[ .()-]*|\(\d{2,4}\)[ .-]*|\d{2,5}[ .-]+|0(?=\d{9,14}\b))\d(?:[ .()-]*\d){5,13}(?![\p{L}\p{N}])/gu,'PHONE',s=>{const n=s.replace(/\D/g,'').length;return n>=7&&n<=15;});
  replace(/(?<![\p{L}\p{N}])\d{8,}(?![\p{L}\p{N}])/gu,'NUMBER');
  text=text.replace(/[\u{f0000}-\u{ffffd}]/gu,s=>protectedValues[(s.codePointAt(0)??0)-0xf0000]??s);
  return {text,redactions};
}

/** Word stems of a signal ("lost my job" → los, job), so "Job loss" from the AI is recognised as the same thing. */
const stems=(s:string)=>[...new Set((s.toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu)??[]).map(w=>w.slice(0,3)))];
/** Keyword signals first, then the AI's, leaving out an AI signal that only repeats one already listed. */
export function mergeSignals(fromRules:readonly string[],fromAi:readonly string[]):string[]{
  const out=[...new Set(fromRules)];
  for(const signal of fromAi){
    const a=stems(signal);
    const repeat=out.some(o=>{const b=stems(o);const [small,big]=a.length<=b.length?[a,b]:[b,a];return o.toLocaleLowerCase()===signal.toLocaleLowerCase()||(small.length>0&&small.every(x=>big.includes(x)));});
    if(!repeat)out.push(signal);
  }
  return out;
}
const terms = {
  explicit:['complaint','complain*','réclamation*','plainte*','reclamación*','queja*','reclamação','queixa*','reklamacj*','skarg*','klacht*','beschwerde*','reclamo*','skund*','klagomål*','klage*','stížnost*','reklamac*','reclamație*','plângere*','gearán*'],
  escalation:['ombudsman','médiateur','regulator','acpr','fspo','knf','afm','kifid','bafin','banco de portugal','banco de españa','central bank','lawyer','avocat*','abogado*','anwalt*','prawnik*','advocaat*','avvocato*','court','tribunal*','legal action'],
  dissatisfaction:['unacceptable','refund','compensation','still waiting','inadmissible','remboursement','toujours pas','reembolso','enttäuscht','unzufrieden','inacceptable','insatisfait*','insatisfecho*','inaceptable','niezadowol*','zwrot','odszkodowanie','ontevreden','onaanvaardbaar','terugbetaling','insatisfeito*','inaceitável','rimborso','insoddisfatt*','inaccettabile','nepatenkint*','missnöjd','utilfreds','nespokojen*','nemulțumit*','míshásta'],
  vulnerability:[
    'bereavement','passed away','died','hospital','hospitals','hospitalised','hospitalized','cancer','disability','disabled','mental health','depression','depressed',"can't afford",'cannot afford','lost my job','debt','domestic abuse','financial abuse','scam victim','elderly','dementia','suicide','suicidal','self-harm','self harm',
    'deuil','décédé*','mort','hôpital','handicap*','santé mentale','dépression','ne peux pas payer',"j’ai perdu mon emploi",'chômage','dette*','surendettement','violence domestique','violence conjugale','abus financier','arnaqué*','personne âgée','démence','automutilation',
    'duelo','fallecido*','murió','hospital','discapacidad','salud mental','depresión','no puedo pagar','perdí mi trabajo','deuda*','violencia doméstica','abuso financiero','víctima de estafa','anciano*','demencia','suicidio','autolesión',
    'trauer','verstorben','gestorben','krankenhaus','behinderung','psychische gesundheit','depression','kann nicht bezahlen','arbeitslos','schulden','häusliche gewalt','finanzieller missbrauch','betrugsopfer','ältere','demenz','suizid','selbstverletzung',
    'żałoba','zmarł*','szpital*','rak','niepełnospraw*','zdrowie psychiczne','depresj*','nie mogę zapłacić','straciłem pracę','straciłam pracę','dług*','przemoc domowa','przemoc ekonomiczna','ofiara oszustwa','starszy','demencj*','samobój*','samookalecz*',
    'rouw','overleden','ziekenhuis','kanker','handicap','geestelijke gezondheid','depressie','kan niet betalen','baan verloren','schulden','huiselijk geweld','financieel misbruik','slachtoffer van oplichting','ouderen','dementie','zelfmoord','zelfbeschadiging',
    'luto','faleceu','morreu','hospital','cancro','deficiência','saúde mental','depressão','não posso pagar','perdi o emprego','dívida*','violência doméstica','abuso financeiro','vítima de fraude','idoso*','demência','suicídio','automutilação',
    'lutto','deceduto*','morto','ospedale','cancro','disabilità','salute mentale','depressione','non posso pagare','perso il lavoro','debito','debiti','violenza domestica','abuso finanziario','vittima di truffa','anziano*','demenza','suicidio','autolesion*',
  ],
} as const;
/** Phones type ’ where keyboards type ': both must match the same keyword. */
const plainApostrophes=(s:string)=>s.replace(/[\u2018\u2019\u02bc\u2032\u00b4\uff07`]/g,"'");
export type RuleSignals = Record<keyof typeof terms,string[]>;
export function ruleSignals(text:string):RuleSignals {
  const normalized=plainApostrophes(text.normalize('NFC'));
  return Object.fromEntries(Object.entries(terms).map(([kind,words])=>[kind,words.filter(word=>{
    const stem=word.endsWith('*');const literal=plainApostrophes(stem?word.slice(0,-1):word).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    return new RegExp(`(?<![\\p{L}\\p{N}])${literal}${stem?'[\\p{L}]*':''}(?![\\p{L}\\p{N}])`,'iu').test(normalized);
  }).map(word=>word.replace('*',''))])) as RuleSignals;
}
export function validateAi(value:unknown,redacted:string,rootIds:readonly string[]) {
  const result=aiTriageSchema.parse(value);
  if(result.reasons.some(r=>!redacted.includes(r.quote)))throw new Error('AI quote is not exact');
  if(result.root_cause_id&&!rootIds.includes(result.root_cause_id))result.root_cause_id=null;
  return {...result,reasons:result.reasons.map(r=>({...r,why:redactMessage(r.why).text})),vulnerability_signals:result.vulnerability_signals.map(s=>redactMessage(s).text)};
}
export function mergeAssessment(rules:RuleSignals,ai:AiTriage|null,status:'ok'|'disabled'|'error') {
  let verdict:AiTriage['verdict']=ai?.verdict??(rules.dissatisfaction.length?'unsure':'not_complaint');
  if(rules.explicit.length||rules.escalation.length)verdict='complaint';
  else if(rules.dissatisfaction.length&&verdict==='not_complaint')verdict='unsure';
  const confidence=ai?Math.floor(ai.confidence*100)/100:0;
  const vulnerability_signals=mergeSignals(rules.vulnerability,ai?.vulnerability_signals??[]);
  const needs_person_reasons:string[]=[];
  if(verdict==='complaint')needs_person_reasons.push('Identified as a complaint.');
  if(verdict==='unsure')needs_person_reasons.push('Complaint identification is uncertain.');
  if(vulnerability_signals.length)needs_person_reasons.push('Possible customer vulnerability.');
  if(rules.escalation.length)needs_person_reasons.push('Escalation or legal action mentioned.');
  if(!ai)needs_person_reasons.push(status==='disabled'?'AI is off; keyword rules only.':'AI assessment unavailable; keyword rules only.');
  if(confidence<0.75)needs_person_reasons.push('Confidence is below 75%.');
  return {ai_status:status,verdict,confidence,reasons:ai?.reasons??[],suggested_product:ai?.product??null,suggested_category:ai?.category??null,suggested_root_cause_id:ai?.root_cause_id??null,vulnerability_signals,needs_person:needs_person_reasons.length>0,needs_person_reasons};
}
/** AI failure never prevents saving the deterministic assessment; no inference retries. */
export async function optionalAi(enabled:boolean,call:()=>Promise<unknown>,redacted:string,roots:readonly string[]) {
  if(!enabled)return {ai:null,status:'disabled' as const};
  try{return {ai:validateAi(await call(),redacted,roots),status:'ok' as const};}catch{return {ai:null,status:'error' as const};}
}
/** Copilot part 2: reasons an AI reply draft is not allowed. Empty means a draft may be generated. */
export type ReplyCandidate={decision:string;needs_person:boolean;verdict:string;ai_status:string;vulnerability_signals:unknown;reply_draft:string|null};
export function replyBlockers(row:ReplyCandidate,copilotEnabled:boolean) {
  const blockers:string[]=[];
  if(!copilotEnabled)blockers.push('AI is off for this firm.');
  if(row.reply_draft!==null)blockers.push('A reply has already been drafted.');
  if(row.decision!=='pending')blockers.push('This assessment has already been decided.');
  if(row.verdict!=='not_complaint')blockers.push('Complaints and uncertain messages are always answered by a person.');
  if(Array.isArray(row.vulnerability_signals)&&row.vulnerability_signals.length>0)blockers.push('Possible vulnerability: a person must reply.');
  if(row.ai_status!=='ok')blockers.push('The AI assessment did not complete.');
  if(row.needs_person)blockers.push('A person must handle this message.');
  return [...new Set(blockers)];
}
export const aiReplySchema=z.object({body:z.string().trim().min(1).max(8000)}).strict();
/** Generated text is re-redacted so the model cannot reintroduce identifiers. */
export function validateReply(value:unknown) {
  return redactMessage(aiReplySchema.parse(value).body).text;
}
