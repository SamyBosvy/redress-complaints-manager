import { createFileRoute } from '@tanstack/react-router';
import { PolicyDocument } from '@/components/policy-document';
import { privacyHead } from '@/lib/privacy';
import { getRequestOrigin } from '@/lib/origin.functions';
export const Route=createFileRoute('/privacy')({
  staticData: { sitemap: true },loader:()=>getRequestOrigin(),head:({loaderData})=>privacyHead('Privacy notice','How the Redress live demo handles data.',loaderData),component:()=> <PolicyDocument title="Privacy notice" sections={[
  {heading:'Who runs this demo',text:'Redress is a portfolio project by Samy Bosvy. The live demo is not a commercial service and is not offered to real firms or their customers.'},
  {heading:'What data the demo holds',text:'Every complaint, customer, letter and figure in the demo is fictional. Visitors sign in with shared demo accounts, so no personal account is created. Please do not type real personal details into the demo or its public complaint form.'},
  {heading:'Daily reset',text:'The demo data is wiped and rebuilt every day. Anything entered by a visitor is deleted at the next reset.'},
  {heading:'Hosting and service providers',text:'The application, database and file storage run on a cloud hosting platform. Optional AI features send the text they need (for example an incoming message or a draft letter) to an AI model through that platform. Card numbers, IBANs, email addresses and phone numbers are masked first, and a person decides and sends everything.'},
  {heading:'Cookies and tracking',text:'Sign-in and app preferences use necessary browser storage only. Redress itself adds no analytics or advertising trackers.'},
  {heading:'How Redress would work for a real firm',text:'In production, each firm would act as controller of its complainants\' data, with Redress as its processor under a data processing agreement. The product already includes role-based access, organisation isolation, an append-only audit log, configurable retention (six years after closure by default), legal holds, subject-access exports and working-record erasure.'},
]}/>});
