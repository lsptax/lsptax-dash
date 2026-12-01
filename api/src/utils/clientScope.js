/**
 * Every client portal read and write goes through clientScope(sessionClientId).
 * The id comes from the client JWT only, never from the request body or params.
 */

export class ClientScopeError extends Error {
  constructor() {
    // 404, not 403: the API must not reveal that another client's id exists.
    super("Not found");
    this.statusCode = 404;
  }
}

export function clientScope(sessionClientId) {
  const clientId = Number(sessionClientId);
  if (!Number.isInteger(clientId) || clientId <= 0) {
    throw new Error("clientScope needs the session clientId");
  }

  return {
    clientId,
    /** Prisma `where` limited to the session client. clientId is set last so `extra` cannot override it. */
    where(extra = {}) {
      return { ...extra, clientId };
    },
    /** Return the row when it belongs to the session client; throw a 404 error otherwise. */
    assertOwns(row) {
      if (!row || row.clientId !== clientId) throw new ClientScopeError();
      return row;
    },
  };
}
