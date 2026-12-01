-- CreateEnum
CREATE TYPE "PropertyListSubmissionStatus" AS ENUM ('DRAFT', 'SUBMITTED');

-- CreateEnum
CREATE TYPE "PropertyChangeAction" AS ENUM ('ADD', 'UPDATE', 'ARCHIVE', 'RESTORE', 'CONFIRM');

-- CreateEnum
CREATE TYPE "PropertyChangeStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "PortalLoginCode" (
    "id" SERIAL NOT NULL,
    "clientId" INTEGER NOT NULL,
    "codeHash" TEXT NOT NULL,
    "linkTokenHash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PortalLoginCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PropertyListSubmission" (
    "id" SERIAL NOT NULL,
    "clientId" INTEGER NOT NULL,
    "taxYear" INTEGER NOT NULL,
    "status" "PropertyListSubmissionStatus" NOT NULL DEFAULT 'DRAFT',
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PropertyListSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PropertyChangeRequest" (
    "id" SERIAL NOT NULL,
    "submissionId" INTEGER NOT NULL,
    "clientId" INTEGER NOT NULL,
    "propertyId" INTEGER,
    "action" "PropertyChangeAction" NOT NULL,
    "payload" JSONB,
    "before" JSONB,
    "status" "PropertyChangeStatus" NOT NULL DEFAULT 'PENDING',
    "decidedByUserId" INTEGER,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PropertyChangeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PortalLoginCode_linkTokenHash_key" ON "PortalLoginCode"("linkTokenHash");

-- CreateIndex
CREATE INDEX "PortalLoginCode_clientId_createdAt_idx" ON "PortalLoginCode"("clientId", "createdAt");

-- CreateIndex
CREATE INDEX "PropertyListSubmission_clientId_taxYear_status_idx" ON "PropertyListSubmission"("clientId", "taxYear", "status");

-- CreateIndex
CREATE INDEX "PropertyChangeRequest_submissionId_idx" ON "PropertyChangeRequest"("submissionId");

-- CreateIndex
CREATE INDEX "PropertyChangeRequest_clientId_status_idx" ON "PropertyChangeRequest"("clientId", "status");

-- CreateIndex
CREATE INDEX "PropertyChangeRequest_propertyId_idx" ON "PropertyChangeRequest"("propertyId");

-- AddForeignKey
ALTER TABLE "PortalLoginCode" ADD CONSTRAINT "PortalLoginCode_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyListSubmission" ADD CONSTRAINT "PropertyListSubmission_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyChangeRequest" ADD CONSTRAINT "PropertyChangeRequest_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "PropertyListSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyChangeRequest" ADD CONSTRAINT "PropertyChangeRequest_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyChangeRequest" ADD CONSTRAINT "PropertyChangeRequest_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyChangeRequest" ADD CONSTRAINT "PropertyChangeRequest_decidedByUserId_fkey" FOREIGN KEY ("decidedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

