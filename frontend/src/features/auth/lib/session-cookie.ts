// One definition of todolist's own session cookie, shared by the write side
// (auth.ts's cookies.sessionToken) and the read side (identity.ts's getToken)
// - both must agree exactly.
//
// Deliberately not Auth.js's default `authjs.session-token`: that is the name
// the hub sets for `.blonskyi.dev`, so the browser sends it here too. A Cookie
// header carries no `Domain`, and the parser keeps the first of two identical
// names, so a same-named cookie would silently shadow this app's.
export const SESSION_COOKIE_NAME = 'todolist.session-token';
// 24h, matching login's own IdP session and refresh-token TTLs. Absolute from
// sign-in (identity.ts), though Auth.js re-issues the JWT with a fresh expiry:
// the backend forgets a deleted account after two days (Rule 31).
export const SESSION_MAX_AGE_S = 60 * 60 * 24;
export const SESSION_COOKIE_SECURE = process.env.NODE_ENV === 'production';
