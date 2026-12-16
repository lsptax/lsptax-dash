import prisma from "../../prisma/prismaClient.js";
import {
  approveClientSubmission,
  countPendingClientChanges,
  decideClientChange,
  getClientSubmission,
  listClientSubmissions,
} from "../services/clientChangeReviewService.js";
import { listAuditLog } from "../services/auditLogService.js";
import { getClientPortalActivity } from "../services/clientPortalActivityService.js";

function staffUserId(req) {
  const id = Number(req.user?.userId);
  return Number.isInteger(id) ? id : null;
}

export async function getClientSubmissions(req, res, next) {
  try {
    const [submissions, pendingCount] = await Promise.all([
      listClientSubmissions(prisma, { status: req.query.status, limit: req.query.limit }),
      countPendingClientChanges(prisma),
    ]);
    res.status(200).json({ submissions, pendingCount });
  } catch (error) {
    next(error);
  }
}

export async function getClientSubmissionDetail(req, res, next) {
  try {
    res.status(200).json(await getClientSubmission(prisma, req.params.id));
  } catch (error) {
    next(error);
  }
}

export async function getPendingClientChangeCount(req, res, next) {
  try {
    res.status(200).json({ pendingCount: await countPendingClientChanges(prisma) });
  } catch (error) {
    next(error);
  }
}

// Any clientId in the body is ignored: the change applies to the client stored on the request.
function decide(decision) {
  return async (req, res, next) => {
    try {
      const request = await decideClientChange(prisma, {
        requestId: req.params.id,
        decision,
        userId: staffUserId(req),
        note: req.body?.note,
        // Approve an edit even though the property changed after the client asked.
        force: req.body?.force === true,
        // Approve although the client still owes money from an earlier year.
        overrideDues: req.body?.overrideDues === true,
      });
      res.status(200).json(request);
    } catch (error) {
      next(error);
    }
  };
}

export const approveClientChange = decide("APPROVED");
export const rejectClientChange = decide("REJECTED");

export async function approveAllClientChanges(req, res, next) {
  try {
    res
      .status(200)
      .json(
        await approveClientSubmission(prisma, {
          submissionId: req.params.id,
          userId: staffUserId(req),
          overrideDues: req.body?.overrideDues === true,
        })
      );
  } catch (error) {
    next(error);
  }
}

export async function getPortalActivity(req, res, next) {
  try {
    res.status(200).json(await getClientPortalActivity(prisma));
  } catch (error) {
    next(error);
  }
}

export async function getAuditLog(req, res, next) {
  try {
    res.status(200).json(await listAuditLog(prisma, req.query));
  } catch (error) {
    next(error);
  }
}
