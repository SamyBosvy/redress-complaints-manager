import {describe,it,expect,vi} from 'vitest';
import {redactMessage,ruleSignals,mergeAssessment,validateAi,optionalAi,triageInput,aiTriageSchema,type AiTriage} from './triage';
import {PRODUCTS,CATEGORIES} from './complaints';
const ai:AiTriage={verdict:'not_complaint',confidence:0.9,reasons:[{quote:'Hello',why:'A greeting.'}],product:null,category:null,root_cause_id:null,vulnerability_signals:[]};
describe('triage redaction',()=>{
  it('redacts identifiers before transmission, with count-only metadata',()=>{const r=redactMessage('Email sam@example.com IBAN DE89370400440532013000 card 4111 1111 1111 1111 phone +33 6 12 34 56 78 number 12345678');expect(r.text).toBe('Email [EMAIL] IBAN [IBAN] card [CARD] phone [PHONE] number [NUMBER]');expect(r.redactions).toEqual({EMAIL:1,IBAN:1,CARD:1,PHONE:1,NUMBER:1});});
  it.each(['GB82 WEST 1234 5698 7654 32','FR14 2004 1010 0505 0001 3M02 606','LT121000011101001000'])('redacts formatted IBAN %s without eating following words',iban=>expect(redactMessage(`${iban} please refund me`).text).toBe('[IBAN] please refund me'));
  it('only labels Luhn-valid cards as CARD',()=>{expect(redactMessage('4111111111111112').text).toBe('[NUMBER]');expect(redactMessage('4111111111111111').text).toBe('[CARD]');expect(redactMessage('0000000000000000').text).toBe('[NUMBER]');});
  it.each(['+1 (202) 555-0123','(020) 7123 4567','202-555-0123','0612345678'])('redacts phone %s',phone=>expect(redactMessage(phone).text).toBe('[PHONE]'));
  it('preserves amounts, dates, references and names',()=>{const input='Sam owes €12345678.90 on 2026-12-01 or 01/12/2026; RDR-2026-000123; 10000000 EUR.';expect(redactMessage(input).text).toBe(input);});
  it.each([
    ['£50. 4111 1111 1111 1111','£50. [CARD]'],['£20 4111111111111111','£20 [CARD]'],['4111 1111 1111 1111 EUR 20','[CARD] EUR 20'],['4111-1111-1111-1111 20 EUR','[CARD] 20 EUR'],
    ['in 2026 4111 1111 1111 1111','in 2026 [CARD]'],['4111 1111 1111 1111 123 £5','[CARD] 123 £5'],['Amex 3782 822463 10005, €12','Amex [CARD], €12'],['£50 12345678','£50 [NUMBER]'],
  ])('finds an identifier next to an amount: %s',(input,output)=>expect(redactMessage(input).text).toBe(output));
  it.each(['£1,234.56','€1.234,56','1 234 567,89 EUR','£5','$ 20.00','250 PLN, 12,50 GBP','2026-12-01 to 2026-12-31'])('keeps the amount or date: %s',input=>expect(redactMessage(input).text).toBe(input));
  it('redacts Unicode email addresses',()=>expect(redactMessage('józef@exemple.fr').text).toBe('[EMAIL]'));
});
describe('Unicode multilingual keyword rules',()=>{
  it.each(['Complaint','Je dépose une réclamation','une plainte','reclamación','queja','reclamação','queixa','reklamacja','skargę','klacht','Beschwerde','reclamo','skundas','klagomål','klage','stížnost','reklamace','reclamație','plângere','gearán'])('identifies explicit complaint: %s',text=>expect(ruleSignals(text).explicit.length).toBeGreaterThan(0));
  it('handles decomposed accents',()=>expect(ruleSignals('réclamation').explicit).toContain('réclamation'));
  it.each(['ACPR','FSPO','ombudsman','médiateur','Banco de España','Central Bank','prawnik','avvocato','legal action'])('identifies escalation: %s',text=>expect(ruleSignals(text).escalation.length).toBeGreaterThan(0));
  it.each(['hospital and depression','dépression et chômage','no puedo pagar','Krankenhaus','szpital','kan niet betalen','não posso pagar','non posso pagare'])('flags vulnerability: %s',text=>expect(ruleSignals(text).vulnerability.length).toBeGreaterThan(0));
  it.each([["I can't afford this","can't afford"],['I can’t afford this',"can't afford"],["j'ai perdu mon emploi",'j’ai perdu mon emploi'],['j’ai perdu mon emploi','j’ai perdu mon emploi']])('matches either apostrophe: %s',(text,signal)=>expect(ruleSignals(text).vulnerability).toContain(signal));
  it('does not match substrings or payment terminology',()=>{const r=ruleSignals('payment terminal, uncourteous, studied, direct debit, hospitality');expect(r.escalation).toEqual([]);expect(r.vulnerability).toEqual([]);expect(r.explicit).toEqual([]);});
});
describe('advisory guardrails',()=>{
  it.each(['I complain','I will go to court'])('rules override AI non-complaint: %s',text=>expect(mergeAssessment(ruleSignals(text),ai,'ok').verdict).toBe('complaint'));
  it('dissatisfaction cannot be labelled not a complaint by AI',()=>expect(mergeAssessment(ruleSignals('still waiting for refund'),ai,'ok').verdict).toBe('unsure'));
  it('requires a person for unsure',()=>expect(mergeAssessment(ruleSignals('hello'),{...ai,verdict:'unsure'},'ok').needs_person).toBe(true));
  it('requires a person for vulnerability despite non-complaint verdict',()=>expect(mergeAssessment(ruleSignals('hello'),{...ai,vulnerability_signals:['Bereavement']},'ok').needs_person).toBe(true));
  it('requires a person below 0.75, but not at 0.75',()=>{expect(mergeAssessment(ruleSignals('hello'),{...ai,confidence:0.74},'ok').needs_person).toBe(true);expect(mergeAssessment(ruleSignals('hello'),{...ai,confidence:0.75},'ok').needs_person).toBe(false);});
  it('AI off and AI failure always require a person',()=>{for(const status of ['disabled','error'] as const)expect(mergeAssessment(ruleSignals('hello'),null,status).needs_person).toBe(true);});
  it('never rounds a below-threshold confidence into an exemption',()=>expect(mergeAssessment(ruleSignals('hello'),{...ai,confidence:0.749},'ok').needs_person).toBe(true));
});
describe('AI output validation and fallback',()=>{
  it('rejects inexact quotes and extra fields',()=>{expect(()=>validateAi(ai,'Goodbye',[])).toThrow('exact');expect(()=>validateAi({...ai,command:'log'},'Hello',[])).toThrow();});
  it('requires confidence between zero and one',()=>expect(()=>validateAi({...ai,confidence:1.01},'Hello',[])).toThrow());
  it('rejects unknown classification codes',()=>expect(()=>validateAi({...ai,product:'loans'},'Hello',[])).toThrow());
  it('root cause must be from the active firm catalogue',()=>{const id='11111111-1111-4111-8111-111111111111';expect(validateAi({...ai,root_cause_id:id},'Hello',[]).root_cause_id).toBeNull();expect(validateAi({...ai,root_cause_id:id},'Hello',[id]).root_cause_id).toBe(id);});
  it('AI disabled makes no AI call',async()=>{const call=vi.fn();expect((await optionalAi(false,call,'Hello',[])).status).toBe('disabled');expect(call).not.toHaveBeenCalled();});
  it('AI call failure falls back once with no retry',async()=>{const call=vi.fn().mockRejectedValue(new Error('Failure'));expect(await optionalAi(true,call,'Hello',[])).toEqual({ai:null,status:'error'});expect(call).toHaveBeenCalledTimes(1);});
  it('invalid AI output falls back to rules',async()=>expect((await optionalAi(true,async()=>({...ai,confidence:2}),'Hello',[])).status).toBe('error'));
  it('valid mock output is accepted',async()=>expect((await optionalAi(true,async()=>ai,'Hello',[])).status).toBe('ok'));
  it('matches existing product and category codes',()=>{expect(aiTriageSchema.shape.product.unwrap().options).toEqual(Object.keys(PRODUCTS));expect(aiTriageSchema.shape.category.unwrap().options).toEqual(Object.keys(CATEGORIES));});
  it('validates active org id and 20,000 character input limit',()=>{const input={orgId:'11111111-1111-4111-8111-111111111111',channel:'email',language:'fr',text:'a'.repeat(20000)};expect(triageInput.safeParse(input).success).toBe(true);expect(triageInput.safeParse({...input,text:'a'.repeat(20001)}).success).toBe(false);expect(triageInput.safeParse({...input,orgId:'bad'}).success).toBe(false);});
});
import { mergeSignals } from './triage';
describe('mergeSignals', () => {
  it('lists a vulnerability once when the keyword rule and the AI name the same thing', () => {
    expect(mergeSignals(['lost my job'], ['Job loss', 'Bereavement'])).toEqual(['lost my job', 'Bereavement']);
    expect(mergeSignals(['debt'], ['Debt', 'Mental health'])).toEqual(['debt', 'Mental health']);
  });
});
