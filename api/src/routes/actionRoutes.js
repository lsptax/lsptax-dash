import { Router } from "express";
import {
  addClient,
  editClient,
  deleteClient,
} from "../controller/clientController.js";
import {
  addProspect,
  editProspect,
  deleteProspect,
  changeProspectStatus,
  convertProspectToClient,
  addPropertyToProspect,
  deleteProspectProperty,
  getProspectEmailRecipients,
  sendProspectEmail,
} from "../controller/prospectController.js";
import {
  addPropertyToClient,
  editProperty,
  editProspectProperty,
  deleteProperty,
} from "../controller/propertyController.js";
import {
  addHearing,
  editHearing,
  deleteHearing,
} from "../controller/hearingController.js";
import { toggleArchiveEntity } from "../controller/archiveController.js";
import {
  approveAllClientChanges,
  approveClientChange,
  rejectClientChange,
} from "../controller/clientChangeController.js";
import { invitePortalClient } from "../controller/clientAuthController.js";
import { previewSignedPdf, signController } from "../controller/signController.js";
import { downloadSignedPdf } from "../controller/docuSignUtils.js";

const router = Router();
router.post("/add-client", addClient);
router.post("/edit-client", editClient);
router.post("/delete-client", deleteClient);

router.post("/add-prospect", addProspect);
router.post("/delete-prospect", deleteProspect);
router.put("/edit-prospect", editProspect);
router.post("/move-to-client", convertProspectToClient);
router.post("/change-prospect-status", changeProspectStatus);
router.post("/add-prospect-property", addPropertyToProspect);
router.post("/delete-prospect-property", deleteProspectProperty);
router.post("/prospect-email/recipients", getProspectEmailRecipients);
router.post("/prospect-email/send", sendProspectEmail);

router.post("/add-property", addPropertyToClient);
router.post("/delete-property", deleteProperty);
router.put("/edit-property", editProperty);
router.put("/edit-prospect-property", editProspectProperty);

router.post("/sign-aoa", signController);
router.post("/preview-signed-pdf", previewSignedPdf);
router.post("/download-signed-pdf", downloadSignedPdf);

router.post("/archive-entity", toggleArchiveEntity);

router.post("/add-hearing", addHearing);
router.put("/edit-hearing", editHearing);
router.post("/delete-hearing", deleteHearing);

// Client portal: send a sign-in link, and decide client change requests.
router.post("/client-portal/invite", invitePortalClient);
router.post("/client-changes/:id/approve", approveClientChange);
router.post("/client-changes/:id/reject", rejectClientChange);
router.post("/client-submissions/:id/approve-all", approveAllClientChanges);

export default router;
