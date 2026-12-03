import { formatDateTime } from '@/lib/dates';
import { Link } from '@tanstack/react-router';
import { AtSign, UserPlus, ClipboardCheck, RotateCcw, AlertTriangle, Bell } from 'lucide-react';
import { notificationLink, notificationLabel, relativeNotificationTime, type NotificationRow } from '@/lib/notifications';
export function NotificationItem({note,actor,onOpen}:{note:NotificationRow & {complaints?:{reference:string}|null};actor:string;onOpen:()=>void}){
  const link=notificationLink(note);
  const Icon=note.kind==='mention'?AtSign:note.kind==='assigned'?UserPlus:note.kind.startsWith('qa_')?ClipboardCheck:note.kind.startsWith('reopen')?RotateCcw:note.kind.startsWith('deadline_')?AlertTriangle:Bell;
  return <div className={`flex min-w-0 gap-3 py-3 ${note.read_at?'text-muted-foreground':''}`}><Icon aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-primary"/><div className="min-w-0 flex-1"><p className="text-xs text-muted-foreground">{notificationLabel(note.kind)} · {actor}</p>{link?<Link to="/app/c/$id" params={{id:link.id}} search={link.notes?{tl:'notes'}:{}} onClick={onOpen} className="break-words text-sm hover:underline">{note.title}</Link>:<p className="break-words text-sm">{note.title}</p>}<p className="mt-1 text-xs text-muted-foreground">{note.complaints?.reference && `${note.complaints.reference} · `}<time dateTime={note.created_at} title={formatDateTime(note.created_at)}>{relativeNotificationTime(note.created_at)}</time></p></div></div>;
}