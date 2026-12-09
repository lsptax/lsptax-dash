import { Router } from "express";
import {
  addProperty,
  archiveProperty,
  cancelRequest,
  confirmAllProperties,
  confirmProperty,
  getMe,
  getProperties,
  getProperty,
  getSubmissions,
  restoreProperty,
  startDraft,
  submitDraft,
  updateProperty,
  updateRequest,
} from "../controller/clientPortalController.js";

// Mounted behind protectClient. Every handler scopes by the session clientId.
// Writes only create change requests; Property changes when staff approve them.
const router = Router();

router.get("/me", getMe);
router.get("/properties", getProperties);
router.post("/properties", addProperty);
router.post("/properties/confirm-all", confirmAllProperties);
router.get("/properties/:id", getProperty);
router.patch("/properties/:id", updateProperty);
router.post("/properties/:id/archive", archiveProperty);
router.post("/properties/:id/restore", restoreProperty);
router.post("/properties/:id/confirm", confirmProperty);
router.patch("/requests/:id", updateRequest);
router.delete("/requests/:id", cancelRequest);
router.post("/submission/draft", startDraft);
router.post("/submission/submit", submitDraft);
router.get("/submissions", getSubmissions);

export default router;
