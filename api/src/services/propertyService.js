import prisma from "../../prisma/prismaClient.js";
import { pick } from "../config/constants.js";
import {
  buildLifecycleResponse,
  resolveLifecycleUpdate,
  LIFECYCLE_PATCH_FIELDS,
} from "../config/propertyLifecycle.js";
import { getHearingsByPropertyId } from "./hearingService.js";
import { paginate } from "../utils/pagination.js";
import { clientFilterWhere, clientNumberSearchTerm, sanitizeSearchTerm } from "../utils/search.js";
import { accountNumberSearchWhere, propertySearchWhere } from "../utils/propertySearch.js";
import { buildCadMailingAddressDisplay } from "../utils/propertyAddress.js";
import {
  invoiceToApiDto,
  resolveClientContingencyDefault,
} from "../utils/invoiceYearlyData.js";
import {
  isAssignableStaffType,
  parsePropertyType,
  propertyAccountTypeWhere,
} from "../utils/propertyClassification.js";
import {
  contactArchivePropertyChange,
  propertyArchiveData,
  propertyVisibilityWhere,
} from "../utils/propertyVisibility.js";

const propertyToDto = (p) => {
  const cadMailing = buildCadMailingAddressDisplay(p);
  return {
    clientId: p.clientId,
    clientNumber: p.clientNumber,
    propertyId: p.id,
    propertyAccount: p.accountNumber,
    propertyDetails: {
      assessor: p.cadCounty,
      address: [p.mailingAddress, p.mailingAddressCityTxZip],
      propertyAddress: p.propertyAddress,
    },
    cadOwner: {
      name: p.nameOnCad,
      address: cadMailing.full,
      line1: cadMailing.line1,
      line2: cadMailing.line2,
      county: p.cadCounty,
    },
    cadMailingAddressDisplay: cadMailing,
    addedOn: p.createdAt,
    status: p.isArchived,
  };
};

function normalizeAccountType(accountType) {
  const raw = sanitizeSearchTerm(accountType);
  if (!raw) return null;
  const v = raw.toLowerCase();
  if (v === "real") return "real";
  if (v === "bpp") return "bpp";
  if (v === "unassigned") return "unassigned";
  return "__invalid__";
}

function propertyAccountTypeFilter(accountType) {
  const normalized = normalizeAccountType(accountType);
  if (normalized === "__invalid__") return { __invalidAccountType: true };
  return propertyAccountTypeWhere(normalized);
}

function buildPropertyWhere({ isArchived, search, accountType, client = null, property = null }) {
  const baseWhere = propertyVisibilityWhere(Boolean(isArchived));
  const and = [];

  const searchWhere = propertySearchWhere(search);
  if (Object.keys(searchWhere).length) and.push(searchWhere);

  const clientNumber = clientNumberSearchTerm(client);
  if (clientNumber) {
    and.push({ clientNumber: { equals: clientNumber, mode: "insensitive" } });
  } else {
    const clientWhere = clientFilterWhere(client);
    if (clientWhere) and.push({ client: clientWhere });
  }

  const propertyWhere = accountNumberSearchWhere(property);
  if (Object.keys(propertyWhere).length) and.push(propertyWhere);

  const accountTypeWhere = propertyAccountTypeFilter(accountType);
  if (accountTypeWhere.__invalidAccountType) return { __invalidAccountType: true };
  if (Object.keys(accountTypeWhere).length) and.push(accountTypeWhere);

  return and.length ? { ...baseWhere, AND: and } : baseWhere;
}

export async function getProperties(limit, offset, search, accountType, client = null, property = null) {
  const where = buildPropertyWhere({ isArchived: false, search, accountType, client, property });
  if (where.__invalidAccountType) {
    const err = new Error("Invalid accountType. Allowed values: real, bpp, unassigned");
    err.statusCode = 400;
    throw err;
  }

  return paginate(prisma.property, {
    where,
    orderBy: { clientNumber: "asc" },
    select: {
      clientId: true,
      clientNumber: true,
      id: true,
      accountNumber: true,
      cadCounty: true,
      mailingAddress: true,
      mailingAddressCityTxZip: true,
      nameOnCad: true,
      cadMailingAddress: true,
      createdAt: true,
      isArchived: true,
    },
    limit,
    offset,
    transform: propertyToDto,
  });
}

export async function getArchiveProperties(limit, offset, search, accountType, client = null, property = null) {
  const where = buildPropertyWhere({ isArchived: true, search, accountType, client, property });
  if (where.__invalidAccountType) {
    const err = new Error("Invalid accountType. Allowed values: real, bpp, unassigned");
    err.statusCode = 400;
    throw err;
  }

  return paginate(prisma.property, {
    where,
    orderBy: { clientNumber: "asc" },
    select: {
      clientId: true,
      clientNumber: true,
      id: true,
      accountNumber: true,
      cadCounty: true,
      mailingAddress: true,
      mailingAddressCityTxZip: true,
      nameOnCad: true,
      cadMailingAddress: true,
      createdAt: true,
      isArchived: true,
    },
    limit,
    offset,
    transform: propertyToDto,
  });
}

export async function getPropertyDetails(propertyId) {
  const property = await prisma.property.findUnique({
    where: { id: parseInt(propertyId) },
    include: {
      client: true,
      invoices: true,
      consultant: { select: { id: true, name: true, email: true, type: true } },
    },
  });
  if (!property) return null;

  const { client, invoices, ...propertyOnly } = property;
  const lifecycle = buildLifecycleResponse(propertyOnly);
  const {
    lifecyclePhase: _lifecyclePhase,
    lifecycleStep: _lifecycleStep,
    lifecycleHistory: _lifecycleHistory,
    lifecycleCompletedAt: _lifecycleCompletedAt,
    lifecycleNotes: _lifecycleNotes,
    ...propertyDetails
  } = propertyOnly;
  const hearings = await getHearingsByPropertyId(propertyId);
  const cadMailing = buildCadMailingAddressDisplay(propertyOnly);

  return {
    propertyDetails: {
      ...propertyDetails,
      cadMailingAddressDisplay: cadMailing,
    },
    client: client
      ? {
          ...client,
          contingencyFee:
            client.contingencyFee != null ? Number(client.contingencyFee) : null,
          flatFee: client.flatFee != null ? Number(client.flatFee) : null,
        }
      : client,
    invoices: invoices.map((inv) =>
      invoiceToApiDto(
        inv,
        resolveClientContingencyDefault(client),
        propertyOnly.flatFee
      )
    ),
    lifecycle,
    hearings,
  };
}

export async function getPropertiesByClientId(clientId) {
  const properties = await prisma.property.findMany({
    where: { clientId: parseInt(clientId) },
    select: {
      clientId: true,
      clientNumber: true,
      id: true,
      accountNumber: true,
      cadCounty: true,
      mailingAddress: true,
      mailingAddressCityTxZip: true,
      nameOnCad: true,
      cadMailingAddress: true,
      cadCity: true,
      createdAt: true,
      isArchived: true,
      contactOwner: true,
    },
  });
  return properties.map((p) => ({
    ...propertyToDto(p),
    propertyDetails: {
      assessor: p.contactOwner,
      address: [p.mailingAddress, p.mailingAddressCityTxZip],
      propertyAddress: p.propertyAddress,
    },
  }));
}

export async function updateProperty(propertyId, data, allowedFields) {
  const id = parseInt(propertyId);
  const safeData = pick(data, allowedFields);

  const hasLifecyclePatch = LIFECYCLE_PATCH_FIELDS.some((k) =>
    Object.prototype.hasOwnProperty.call(safeData, k)
  );

  if (hasLifecyclePatch) {
    const lifecyclePatch = pick(safeData, LIFECYCLE_PATCH_FIELDS);
    for (const k of LIFECYCLE_PATCH_FIELDS) delete safeData[k];

    const existing = await prisma.property.findUnique({
      where: { id },
      select: {
        lifecyclePhase: true,
        lifecycleStep: true,
        lifecycleNotes: true,
        lifecycleHistory: true,
      },
    });
    if (!existing) {
      const err = new Error("Property not found");
      err.statusCode = 404;
      throw err;
    }
    const { data: lifecycleData, error } = resolveLifecycleUpdate(
      existing,
      lifecyclePatch
    );
    if (error) {
      const err = new Error(error);
      err.statusCode = 400;
      throw err;
    }
    Object.assign(safeData, lifecycleData);
  }

  await applyPropertyClassification(safeData);

  return prisma.property.update({
    where: { id },
    data: safeData,
  });
}

export async function updatePropertyMany(propertyId, data, allowedFields) {
  const safeData = pick(data, allowedFields);
  // Bulk path can't safely resolve lifecycle history; require single-property update for lifecycle.
  for (const k of LIFECYCLE_PATCH_FIELDS) delete safeData[k];
  await applyPropertyClassification(safeData);
  return prisma.property.updateMany({
    where: { id: parseInt(propertyId) },
    data: safeData,
  });
}

export async function addPropertyToClient(clientId, propertyData) {
  const client = await prisma.client.findUnique({
    where: { id: parseInt(clientId, 10) },
  });
  if (!client) return null;

  const defaults = {
    statusNotes: "",
    otherNotes: "",
    nameOnCad: "",
    mailingAddress: "",
    mailingAddressCityTxZip: "",
    propertyAddress: "",
    cadMailingAddress: "",
    cadCity: "",
    cadZipCode: "",
    cadCounty: "",
    accountNumber: "",
    contactOwner: "",
    subcontractOwner: "",
    bppFee: "",
    flatFee: "",
    aoaSigned: "",
    hearingDate: "",
  };
  const { clientId: _skipId, clientNumber: _skipNum, ...rest } = propertyData || {};
  const data = { ...defaults, ...rest };
  await applyPropertyClassification(data);
  return prisma.property.create({
    data: {
      ...data,
      clientId: client.id,
      clientNumber: client.clientNumber,
    },
  });
}

async function applyPropertyClassification(data) {
  if (Object.prototype.hasOwnProperty.call(data, "propertyType")) {
    const parsed = parsePropertyType(data.propertyType);
    if (!parsed.ok) {
      const err = new Error("propertyType must be Residential, Commercial, BPP, or Land");
      err.statusCode = 400;
      throw err;
    }
    data.propertyType = parsed.value;
  }

  if (!Object.prototype.hasOwnProperty.call(data, "consultantId")) return;
  const raw = data.consultantId;
  if (raw == null || String(raw).trim() === "") {
    data.consultantId = null;
    return;
  }
  const consultantId = Number(raw);
  if (!Number.isInteger(consultantId) || consultantId < 1) {
    const err = new Error("consultantId must be a staff user id");
    err.statusCode = 400;
    throw err;
  }
  const consultant = await prisma.user.findUnique({
    where: { id: consultantId },
    select: { id: true, type: true },
  });
  if (!consultant || !isAssignableStaffType(consultant.type)) {
    const err = new Error("consultantId must be an owner, admin, or staff user");
    err.statusCode = 400;
    throw err;
  }
  data.consultantId = consultantId;
}

export async function deleteProperty(propertyId) {
  const property = await prisma.property.findUnique({
    where: { id: parseInt(propertyId) },
  });
  if (!property) return null;
  await prisma.invoice.deleteMany({ where: { propertyId: property.id } });
  await prisma.property.delete({ where: { id: parseInt(propertyId) } });
  return property;
}

const CONTACT_ARCHIVE_TABLES = new Set(["client", "prospect"]);

/**
 * Archive or restore a record. With `targetArchived` (true/false) the record is set to that state,
 * and a record already in it is returned unchanged; without it the state flips (older callers).
 */
export async function toggleArchive(model, id, tableName, targetArchived) {
  const recordId = parseInt(id, 10);
  if (!Number.isFinite(recordId)) return null;
  const record = await model.findUnique({ where: { id: recordId } });
  if (!record) return null;
  const nextArchived = typeof targetArchived === "boolean" ? targetArchived : !record.isArchived;
  if (nextArchived === record.isArchived) {
    return { ...record, archivedPropertyCount: 0, unchanged: true };
  }

  if (!CONTACT_ARCHIVE_TABLES.has(tableName)) {
    const data =
      tableName === "property" || tableName === "prospectProperty"
        ? propertyArchiveData(nextArchived)
        : { isArchived: nextArchived };
    return model.update({
      where: { id: recordId },
      data,
    });
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.client.update({
      where: { id: recordId },
      data: { isArchived: nextArchived },
    });
    const properties = await tx.property.updateMany(
      contactArchivePropertyChange(recordId, nextArchived)
    );
    return { ...updated, archivedPropertyCount: properties.count };
  });
}

export function getArchiveTableMapping() {
  return {
    client: prisma.client,
    // Prospects are stored in the Client table with type="PROSPECT"
    prospect: prisma.client,
    invoice: prisma.invoice,
    property: prisma.property,
    prospectProperty: prisma.property,
  };
}

export async function getPropertiesForExport({
  accountType,
  client = null,
  property = null,
  search = null,
  archived = false,
} = {}) {
  const where = buildPropertyWhere({
    isArchived: Boolean(archived),
    search,
    accountType,
    client,
    property,
  });
  if (where.__invalidAccountType) {
    const err = new Error("Invalid accountType. Allowed values: real, bpp, unassigned");
    err.statusCode = 400;
    throw err;
  }
  return prisma.property.findMany({ where });
}
