import prisma from "../../prisma/prismaClient.js";
import { clientScope } from "../utils/clientScope.js";
import { getClientProperty, listClientProperties } from "../services/clientPortalService.js";

export function getMe(req, res) {
  res.status(200).json({ clientName: req.client.clientName, email: req.client.email });
}

export async function getProperties(req, res, next) {
  try {
    res.status(200).json(await listClientProperties(prisma, clientScope(req.clientAuth.clientId)));
  } catch (error) {
    next(error);
  }
}

export async function getProperty(req, res, next) {
  try {
    res
      .status(200)
      .json(await getClientProperty(prisma, clientScope(req.clientAuth.clientId), req.params.id));
  } catch (error) {
    next(error);
  }
}
