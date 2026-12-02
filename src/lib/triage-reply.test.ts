import {describe,it,expect} from 'vitest';
import {replyBlockers,validateReply,type ReplyCandidate} from './triage';
const ok:ReplyCandidate={decision:'pending',needs_person:false,verdict:'not_complaint',ai_status:'ok',vulnerability_signals:[],reply_draft:null};
describe('reply draft eligibility',()=>{
  it('allows an ordinary query that needs no person',()=>expect(replyBlockers(ok,true)).toEqual([]));
  it('never drafts for complaints or uncertain messages',()=>{for(const verdict of ['complaint','unsure'])expect(replyBlockers({...ok,verdict,needs_person:true},true)[0]).toContain('always answered by a person');});
  it('never drafts when vulnerability is flagged',()=>expect(replyBlockers({...ok,vulnerability_signals:['Bereavement'],needs_person:true},true)).toContain('Possible vulnerability: a person must reply.'));
  it('never drafts when AI is off, failed, or a person is otherwise required',()=>{expect(replyBlockers(ok,false)).toContain('AI is off for this firm.');expect(replyBlockers({...ok,ai_status:'error'},true)).toContain('The AI assessment did not complete.');expect(replyBlockers({...ok,needs_person:true},true)).toContain('A person must handle this message.');});
  it('one draft per assessment, only while pending',()=>{expect(replyBlockers({...ok,reply_draft:'Hi'},true)).toContain('A reply has already been drafted.');expect(replyBlockers({...ok,decision:'dismissed'},true)).toContain('This assessment has already been decided.');});
});
describe('reply draft validation',()=>{
  it('accepts a body and re-redacts identifiers the model adds',()=>expect(validateReply({body:'Write to help@firm.eu or call +33 6 12 34 56 78. Ref RDR-2026-000123.'})).toBe('Write to [EMAIL] or call [PHONE]. Ref RDR-2026-000123.'));
  it('rejects empty, oversized or extra fields',()=>{expect(()=>validateReply({body:' '})).toThrow();expect(()=>validateReply({body:'a'.repeat(8001)})).toThrow();expect(()=>validateReply({body:'Hi',send:true})).toThrow();expect(()=>validateReply('Hi')).toThrow();});
});
