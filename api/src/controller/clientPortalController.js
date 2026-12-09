import prisma from "../../prisma/prismaClient.js";
import { clientScope } from "../utils/clientScope.js";
import {
  addClientProperty,
  archiveClientProperty,
  cancelClientRequest,
  confirmAllClientProperties,
  confirmClientProperty,
  getClientProperty,
  listClientProperties,
  listClientSubmissions,
  restoreClientProperty,
  startClientDraft,
  submitClientDraft,
  updateClientProperty,
  updateClientRequest,
} from "../services/clientPortalService.js";

export function getMe(req, res) {
  res.status(200).json({ clientName: req.client.clientName, email: req.client.email });
}

/** Wrap a service call that takes (db, scope, ...) with the session scope. clientId never comes from the request. */
function handle(run, status = 200) {
  return async (req, res, next) => {
    try {
      res.status(status).json(await run(prisma, clientScope(req.clientAuth.clientId), req));
    } catch (error) {
      next(error);
    }
  };
}

export const getProperties = handle((db, scope) => listClientProperties(db, scope));
export const getProperty = handle((db, scope, req) => getClientProperty(db, scope, req.params.id));
export const addProperty = handle((db, scope, req) => addClientProperty(db, scope, req.body), 201);
export const updateProperty = handle((db, scope, req) =>
  updateClientProperty(db, scope, req.params.id, req.body)
);
export const archiveProperty = handle((db, scope, req) => archiveClientProperty(db, scope, req.params.id));
export const restoreProperty = handle((db, scope, req) => restoreClientProperty(db, scope, req.params.id));
export const confirmAllProperties = handle((db, scope) => confirmAllClientProperties(db, scope));
export const confirmProperty = handle((db, scope, req) => confirmClientProperty(db, scope, req.params.id));
export const updateRequest = handle((db, scope, req) => updateClientRequest(db, scope, req.params.id, req.body));
export const cancelRequest = handle((db, scope, req) => cancelClientRequest(db, scope, req.params.id));
export const startDraft = handle((db, scope) => startClientDraft(db, scope));
export const submitDraft = handle((db, scope, req) => submitClientDraft(db, scope, { note: req.body?.note }));
export const getSubmissions = handle((db, scope) => listClientSubmissions(db, scope));
