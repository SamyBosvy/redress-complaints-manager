import { createFileRoute } from '@tanstack/react-router';
import { PolicyDocument } from '@/components/policy-document';
import { privacyHead } from '@/lib/privacy';
import { getRequestOrigin } from '@/lib/origin.functions';
export const Route=createFileRoute('/dpa')({
  staticData: { sitemap: true },loader:()=>getRequestOrigin(),head:({loaderData})=>privacyHead('Data processing','How Redress is designed to process complaint data for a firm.',loaderData),component:()=> <PolicyDocument title="Data processing" sections={[
  {heading:'Roles',text:'For a real deployment, the firm would be controller of its complaint data and Redress its processor, acting only on the firm\'s documented instructions. The live demo has no real controller: all data is fictional.'},
  {heading:'What is processed',text:'Complaints, correspondence, evidence, outcomes, statutory deadlines and audit history. Data subjects are complainants, their representatives and the firm\'s authorised staff.'},
  {heading:'Security built into the product',text:'Access is authenticated, role-scoped and isolated per organisation in the database itself. Files are held in private storage. Audit entries are append-only, and restricted cases are visible only to staff granted access.'},
  {heading:'Rights assistance and retention',text:'Redress provides subject-access review exports, working-record erasure and automatic anonymisation after the firm\'s retention period. Legal holds postpone anonymisation.'},
  {heading:'Exit',text:'Org Admins can export their organisation\'s data at any time. Deletion follows a 30-day grace period; the audit trail is kept for regulatory record-keeping.'},
]}/>});
