import { CLIENT_PORTAL_TAX_YEAR } from "../utils/clientPortalFields.js";
import { loadDuesByClient } from "./clientDuesService.js";

/**
 * Staff overview of the portal season (Client requests page): how far clients have got with this year's list.
 * Everything is derived from rows the portal already writes, so there is nothing extra to record:
 *
 * - invited: clients who were emailed a sign-in link, by staff "Send portal link" or by asking for one on the
 *   login page (PortalLoginCode rows, never pruned). Emails sent outside the dashboard are not counted.
 * - loggedIn: clients who used a sign-in link or code at least once.
 * - startedList: clients who saved at least one answer (keep, remove, add) on this year's list.
 * - submitted: clients who sent this year's list.
 * - pendingRequests / approvedRequests: changes on submitted lists this year; pendingLists: lists with one waiting.
 * - withDues: active clients who owe on an earlier year's sent invoice; withDuesSubmitted: those who also sent a list.
 */
export async function getClientPortalActivity(db) {
  const year = CLIENT_PORTAL_TAX_YEAR;
  const activeClient = { type: "CLIENT", isArchived: false };

  const [activeClients, invited, loggedIn, started, submitted, pendingRequests, approvedRequests, pendingLists, dues] =
    await Promise.all([
      db.client.findMany({ where: activeClient, select: { id: true } }),
      db.portalLoginCode.groupBy({ by: ["clientId"] }),
      db.portalLoginCode.groupBy({ by: ["clientId"], where: { consumedAt: { not: null } } }),
      // A draft can be left empty after the client undoes every answer, so it must still hold a request.
      db.propertyListSubmission.groupBy({ by: ["clientId"], where: { taxYear: year, requests: { some: {} } } }),
      db.propertyListSubmission.groupBy({ by: ["clientId"], where: { taxYear: year, status: "SUBMITTED" } }),
      db.propertyChangeRequest.count({
        where: { status: "PENDING", submission: { taxYear: year, status: "SUBMITTED" } },
      }),
      db.propertyChangeRequest.count({ where: { status: "APPROVED", submission: { taxYear: year } } }),
      db.propertyListSubmission.count({
        where: { taxYear: year, status: "SUBMITTED", requests: { some: { status: "PENDING" } } },
      }),
      loadDuesByClient(db, null),
    ]);

  const activeIds = new Set(activeClients.map((c) => c.id));
  const countActive = (rows) => rows.filter((row) => activeIds.has(row.clientId)).length;
  const submittedIds = new Set(submitted.map((row) => row.clientId));
  const owing = [...dues.keys()].filter((id) => activeIds.has(id));

  return {
    taxYear: year,
    activeClients: activeIds.size,
    invited: countActive(invited),
    loggedIn: countActive(loggedIn),
    startedList: countActive(started),
    submitted: countActive(submitted),
    pendingLists,
    pendingRequests,
    approvedRequests,
    withDues: owing.length,
    withDuesSubmitted: owing.filter((id) => submittedIds.has(id)).length,
  };
}
