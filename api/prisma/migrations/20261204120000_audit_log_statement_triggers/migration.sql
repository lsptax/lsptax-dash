-- Audit trail, second version. Same AuditLog rows as before, written once per statement instead of once
-- per row: the actor is read from the statement's comment a single time and all changed rows are
-- inserted in one go, so bulk imports and batch updates stay fast.

DROP TRIGGER IF EXISTS "Client_audit" ON "Client";
DROP TRIGGER IF EXISTS "Property_audit" ON "Property";
DROP TRIGGER IF EXISTS "Invoice_audit" ON "Invoice";
DROP FUNCTION IF EXISTS audit_row_change();

-- Who made the current statement. The API's Prisma client ends every statement with a sqlcommenter
-- comment such as /*audit_source='...',audit_type='STAFF',audit_user='3'*/ (src/utils/auditContext.js).
-- A session can also say who it is with SET app.audit_actor = '{"type":"STAFF","userId":3}'; that wins
-- over a comment that only says SYSTEM, so a script using the app's Prisma client can still set it.
-- Otherwise the write is SYSTEM, with the connection's application_name as the source.
CREATE OR REPLACE FUNCTION audit_current_actor() RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
  tags text := substring(current_query() from '/\*([^*]*audit_type=[^*]*)\*/\s*;?\s*$');
  setting text := NULLIF(current_setting('app.audit_actor', true), '');
  tagged jsonb;
BEGIN
  IF tags IS NOT NULL THEN
    tagged := jsonb_strip_nulls(jsonb_build_object(
      'type', audit_url_decode(substring(tags from 'audit_type=''([^'']*)''')),
      'userId', audit_url_decode(substring(tags from 'audit_user=''([0-9]*)'''))::integer,
      'clientId', audit_url_decode(substring(tags from 'audit_client=''([0-9]*)'''))::integer,
      'source', audit_url_decode(substring(tags from 'audit_source=''([^'']*)'''))
    ));
    IF tagged ->> 'type' IS DISTINCT FROM 'SYSTEM' THEN RETURN tagged; END IF;
  END IF;
  IF setting IS NOT NULL THEN RETURN setting::jsonb; END IF;
  RETURN COALESCE(tagged, '{}'::jsonb);
END;
$$;

-- The client a changed row belongs to, so one query returns a client's whole trail.
CREATE OR REPLACE FUNCTION audit_owner_client(table_name text, row_data jsonb) RETURNS integer
LANGUAGE sql STABLE AS $$
  SELECT CASE table_name
    WHEN 'Client' THEN (row_data ->> 'id')::integer
    WHEN 'Property' THEN (row_data ->> 'clientId')::integer
    WHEN 'Invoice' THEN (
      SELECT p."clientId" FROM "Property" p WHERE p.id = (row_data ->> 'propertyId')::integer
    )
  END;
$$;

-- Statement trigger over the transition tables old_rows / new_rows. UPDATE rows keep only the columns
-- that changed, and an update that changes nothing but updatedAt is not logged.
CREATE OR REPLACE FUNCTION audit_statement_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor jsonb := audit_current_actor();
  actor_type text := COALESCE(actor ->> 'type', 'SYSTEM');
  actor_user integer := (actor ->> 'userId')::integer;
  actor_client integer := (actor ->> 'clientId')::integer;
  actor_source text := COALESCE(actor ->> 'source', NULLIF(current_setting('application_name', true), ''));
  -- Prisma reads timestamp(3) columns as UTC; the column default would use the session time zone.
  at_utc timestamp := timezone('UTC', now());
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO "AuditLog" ("tableName", "recordId", "clientId", "operation", "changedFields", "oldData",
                            "newData", "actorType", "actorUserId", "actorClientId", "source", "createdAt")
    SELECT TG_TABLE_NAME, (r.data ->> 'id')::integer, audit_owner_client(TG_TABLE_NAME, r.data), 'INSERT',
           '{}', NULL, r.data, actor_type, actor_user, actor_client, actor_source, at_utc
      FROM (SELECT to_jsonb(n) AS data FROM new_rows n) r;

  ELSIF TG_OP = 'DELETE' THEN
    INSERT INTO "AuditLog" ("tableName", "recordId", "clientId", "operation", "changedFields", "oldData",
                            "newData", "actorType", "actorUserId", "actorClientId", "source", "createdAt")
    SELECT TG_TABLE_NAME, (r.data ->> 'id')::integer, audit_owner_client(TG_TABLE_NAME, r.data), 'DELETE',
           '{}', r.data, NULL, actor_type, actor_user, actor_client, actor_source, at_utc
      FROM (SELECT to_jsonb(o) AS data FROM old_rows o) r;

  ELSE
    INSERT INTO "AuditLog" ("tableName", "recordId", "clientId", "operation", "changedFields", "oldData",
                            "newData", "actorType", "actorUserId", "actorClientId", "source", "createdAt")
    SELECT TG_TABLE_NAME, (pair.new_data ->> 'id')::integer, audit_owner_client(TG_TABLE_NAME, pair.new_data),
           'UPDATE', diff.changed, diff.old_diff, diff.new_diff,
           actor_type, actor_user, actor_client, actor_source, at_utc
      FROM (SELECT to_jsonb(o) AS old_data, to_jsonb(n) AS new_data
              FROM old_rows o JOIN new_rows n ON n.id = o.id) pair
      CROSS JOIN LATERAL (
        SELECT array_agg(e.key ORDER BY e.key) AS changed,
               jsonb_object_agg(e.key, pair.old_data -> e.key) AS old_diff,
               jsonb_object_agg(e.key, e.value) AS new_diff
          FROM jsonb_each(pair.new_data) AS e
         WHERE e.key <> 'updatedAt' AND (pair.old_data -> e.key) IS DISTINCT FROM e.value
      ) diff
     WHERE diff.changed IS NOT NULL;
  END IF;
  RETURN NULL;
END;
$$;

-- Postgres allows transition tables only on single-event triggers, so each table gets three.
CREATE TRIGGER "Client_audit_insert" AFTER INSERT ON "Client"
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION audit_statement_change();
CREATE TRIGGER "Client_audit_update" AFTER UPDATE ON "Client"
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION audit_statement_change();
CREATE TRIGGER "Client_audit_delete" AFTER DELETE ON "Client"
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION audit_statement_change();

CREATE TRIGGER "Property_audit_insert" AFTER INSERT ON "Property"
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION audit_statement_change();
CREATE TRIGGER "Property_audit_update" AFTER UPDATE ON "Property"
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION audit_statement_change();
CREATE TRIGGER "Property_audit_delete" AFTER DELETE ON "Property"
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION audit_statement_change();

CREATE TRIGGER "Invoice_audit_insert" AFTER INSERT ON "Invoice"
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION audit_statement_change();
CREATE TRIGGER "Invoice_audit_update" AFTER UPDATE ON "Invoice"
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION audit_statement_change();
CREATE TRIGGER "Invoice_audit_delete" AFTER DELETE ON "Invoice"
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION audit_statement_change();

-- Deleting a property cascades to its invoices. Delete them first, while the property still exists, so
-- their audit rows can still name the client they belonged to.
CREATE OR REPLACE FUNCTION property_delete_invoices_first() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM "Invoice" WHERE "propertyId" = OLD.id;
  RETURN OLD;
END;
$$;

CREATE TRIGGER "Property_delete_invoices_first" BEFORE DELETE ON "Property"
  FOR EACH ROW EXECUTE FUNCTION property_delete_invoices_first();
