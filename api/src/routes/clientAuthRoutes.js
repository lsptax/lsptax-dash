import { Router } from "express";
import { logoutClient, requestLogin, verifyLogin } from "../controller/clientAuthController.js";
import { protectClient } from "../middleware/clientAuth.js";

// Client portal sign-in. Separate from staff /auth: no passwords, and tokens carry aud "client".
const router = Router();

router.post("/request", requestLogin);
router.post("/verify", verifyLogin);
router.post("/logout", protectClient, logoutClient);

export default router;
