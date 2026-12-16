// Thrown wherever Google tells us our OAuth grant is gone: a token refresh
// answered with `invalid_grant` (the User revoked us) or `unauthorized_client`
// (the token belongs to our previous OAuth client), or a Calendar API call
// answered with 401. Each makes the stored connection unusable until the User
// reconnects (business-rules.md Rule 29).
export class GoogleGrantRevokedError extends Error {
  constructor(reason: string) {
    super(`Google revoked todolist's Calendar grant: ${reason}`);
    this.name = 'GoogleGrantRevokedError';
  }
}
