import { Router } from "express";
import { getMe, getProperties, getProperty } from "../controller/clientPortalController.js";

// Mounted behind protectClient. Every handler scopes by the session clientId.
const router = Router();

router.get("/me", getMe);
router.get("/properties", getProperties);
router.get("/properties/:id", getProperty);

export default router;
