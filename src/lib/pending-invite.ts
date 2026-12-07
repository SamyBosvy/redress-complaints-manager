// The invitation token is kept in localStorage (not sessionStorage) so it survives the
// email-verification link, which opens in a new tab. Single-use and expires in 7 days.
const KEY = 'redress-invite';
export function savedInviteToken(): string {
  try { return window.localStorage.getItem(KEY) ?? window.sessionStorage.getItem(KEY) ?? ''; } catch { return ''; }
}
export function saveInviteToken(token: string) {
  try { window.localStorage.setItem(KEY, token); } catch { /* storage is optional */ }
}
export function clearInviteToken() {
  try { window.localStorage.removeItem(KEY); window.sessionStorage.removeItem(KEY); } catch { /* storage is optional */ }
}
