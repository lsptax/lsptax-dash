import { Router } from "express";
import { logoutClient, requestLogin, verifyLogin } from "../controller/clientAuthController.js";
import { protectClient } from "../middleware/clientAuth.js";
import { createRateLimit } from "../middleware/rateLimit.js";

// Client portal sign-in. Separate from staff /auth: no passwords, and tokens carry aud "client".
const router = Router();

const FIFTEEN_MINUTES = 15 * 60 * 1000;
// Per caller IP, on top of the per-client limits in clientAuthService.
const requestLimit = createRateLimit({ windowMs: FIFTEEN_MINUTES, max: 10 });
const verifyLimit = createRateLimit({ windowMs: FIFTEEN_MINUTES, max: 30 });

router.post("/request", requestLimit, requestLogin);
router.post("/verify", verifyLimit, verifyLogin);
router.post("/logout", protectClient, logoutClient);

export default router;
