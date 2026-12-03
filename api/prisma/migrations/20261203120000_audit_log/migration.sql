-- CreateEnum
CREATE TYPE "AuditOperation" AS ENUM ('INSERT', 'UPDATE', 'DELETE');

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" BIGSERIAL NOT NULL,
    "tableName" TEXT NOT NULL,
    "recordId" INTEGER NOT NULL,
    "clientId" INTEGER,
    "operation" "AuditOperation" NOT NULL,
    "changedFields" TEXT[],
    "oldData" JSONB,
    "newData" JSONB,
    "actorType" TEXT NOT NULL,
    "actorUserId" INTEGER,
    "actorClientId" INTEGER,
    "source" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AuditLog_tableName_recordId_createdAt_idx" ON "AuditLog"("tableName", "recordId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_clientId_createdAt_idx" ON "AuditLog"("clientId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_actorUserId_createdAt_idx" ON "AuditLog"("actorUserId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- Decodes %XX escapes in a sqlcommenter value (Prisma URL-encodes them).
CREATE OR REPLACE FUNCTION audit_url_decode(input text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT convert_from(decode(string_agg(
           CASE WHEN m[1] IS NOT NULL THEN substr(m[1], 2) ELSE encode(convert_to(m[2], 'UTF8'), 'hex') END,
           '' ORDER BY ord), 'hex'), 'UTF8')
    FROM regexp_matches(input, '(%[0-9A-Fa-f]{2})|([^%]+|%)', 'g') WITH ORDINALITY AS t(m, ord);
$$;

-- Who made the current statement. The API's Prisma client ends every statement with a sqlcommenter
-- comment such as /*audit_source='...',audit_type='STAFF',audit_user='3'*/ (src/utils/auditContext.js).
-- Without one, a session can say who it is with SET app.audit_actor = '{"type":"STAFF","userId":3}'.
-- Otherwise the write is SYSTEM, with the connection's application_name as the source.
CREATE OR REPLACE FUNCTION audit_current_actor() RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
  tags text := substring(current_query() from '/\*([^*]*audit_type=[^*]*)\*/\s*;?\s*$');
  setting text := NULLIF(current_setting('app.audit_actor', true), '');
BEGIN
  IF tags IS NOT NULL THEN
    RETURN jsonb_strip_nulls(jsonb_build_object(
      'type', audit_url_decode(substring(tags from 'audit_type=''([^'']*)''')),
      'userId', audit_url_decode(substring(tags from 'audit_user=''([0-9]*)'''))::integer,
      'clientId', audit_url_decode(substring(tags from 'audit_client=''([0-9]*)'''))::integer,
      'source', audit_url_decode(substring(tags from 'audit_source=''([^'']*)'''))
    ));
  END IF;
  IF setting IS NOT NULL THEN RETURN setting::jsonb; END IF;
  RETURN '{}'::jsonb;
END;
$$;

-- Row trigger behind the audit trail.
CREATE OR REPLACE FUNCTION audit_row_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor jsonb := audit_current_actor();
  old_row jsonb;
  new_row jsonb;
  old_diff jsonb;
  new_diff jsonb;
  changed text[] := '{}';
  owner_id integer;
BEGIN
  IF TG_OP <> 'INSERT' THEN old_row := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN new_row := to_jsonb(NEW); END IF;

  IF TG_OP = 'UPDATE' THEN
    -- Keep only the columns that changed. A write that changes nothing but updatedAt is not logged.
    SELECT array_agg(n.key ORDER BY n.key),
           jsonb_object_agg(n.key, old_row -> n.key),
           jsonb_object_agg(n.key, n.value)
      INTO changed, old_diff, new_diff
      FROM jsonb_each(new_row) AS n
     WHERE n.key <> 'updatedAt' AND (old_row -> n.key) IS DISTINCT FROM n.value;
    IF changed IS NULL THEN RETURN NULL; END IF;
  ELSE
    old_diff := old_row;
    new_diff := new_row;
  END IF;

  IF TG_TABLE_NAME = 'Client' THEN
    owner_id := (COALESCE(new_row, old_row) ->> 'id')::integer;
  ELSIF TG_TABLE_NAME = 'Property' THEN
    owner_id := (COALESCE(new_row, old_row) ->> 'clientId')::integer;
  ELSIF TG_TABLE_NAME = 'Invoice' THEN
    SELECT p."clientId" INTO owner_id FROM "Property" p
     WHERE p.id = (COALESCE(new_row, old_row) ->> 'propertyId')::integer;
  END IF;

  INSERT INTO "AuditLog" (
    "tableName", "recordId", "clientId", "operation", "changedFields", "oldData", "newData",
    "actorType", "actorUserId", "actorClientId", "source", "createdAt"
  ) VALUES (
    TG_TABLE_NAME,
    (COALESCE(new_row, old_row) ->> 'id')::integer,
    owner_id,
    TG_OP::"AuditOperation",
    changed,
    old_diff,
    new_diff,
    COALESCE(actor ->> 'type', 'SYSTEM'),
    (actor ->> 'userId')::integer,
    (actor ->> 'clientId')::integer,
    COALESCE(actor ->> 'source', NULLIF(current_setting('application_name', true), '')),
    -- Prisma reads timestamp(3) columns as UTC; the column default would use the session time zone.
    timezone('UTC', now())
  );
  RETURN NULL;
END;
$$;

CREATE TRIGGER "Client_audit" AFTER INSERT OR UPDATE OR DELETE ON "Client"
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();

CREATE TRIGGER "Property_audit" AFTER INSERT OR UPDATE OR DELETE ON "Property"
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();

CREATE TRIGGER "Invoice_audit" AFTER INSERT OR UPDATE OR DELETE ON "Invoice"
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();
