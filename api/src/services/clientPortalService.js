import {
  CLIENT_PORTAL_TAX_YEAR,
  clientPropertySelect,
  pickClientProperty,
} from "../utils/clientPortalFields.js";
import { ClientScopeError } from "../utils/clientScope.js";

/** The session client's active properties for the portal year. Archived properties are left out of the count. */
export async function listClientProperties(db, scope) {
  const rows = await db.property.findMany({
    where: scope.where({ isArchived: false }),
    select: clientPropertySelect(),
    orderBy: [{ propertyAddress: "asc" }, { id: "asc" }],
  });

  return {
    taxYear: CLIENT_PORTAL_TAX_YEAR,
    activeCount: rows.length,
    properties: rows.map((row) => ({ ...pickClientProperty(row), listStatus: "EXISTING" })),
  };
}

/** One of the session client's properties. A missing id and another client's id are the same 404. */
export async function getClientProperty(db, scope, rawId) {
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) throw new ClientScopeError();

  const row = await db.property.findFirst({
    where: scope.where({ id }),
    select: { ...clientPropertySelect(), clientId: true, isArchived: true },
  });
  scope.assertOwns(row);

  return { ...pickClientProperty(row), isArchived: row.isArchived };
}
