import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Check, FileQuestion, Pencil, Trash2, Undo2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  CLIENT_PORTAL_QUERY_KEY,
  CLIENT_PORTAL_QUERY_OPTIONS,
  archiveClientProperty,
  cancelClientRequest,
  confirmClientProperty,
  editClientProperty,
  getClientProperty,
  type ClientPropertyDetail,
  type ClientPropertyFields,
} from "@/api/clientPortal";
import ClientPropertyFormDialog from "./ClientPropertyFormDialog";
import { ClientHelpLine } from "./ClientSiteChrome";
import { STATE_STYLE, clientPropertyTypeLabel, dash, propertyMetaLine, rowState } from "./clientPropertyDisplay";
import { useClientListAction } from "./useClientListAction";

type FieldName = keyof ClientPropertyFields;

const FIELD_ROWS: [FieldName, string][] = [
  ["propertyAddress", "Property address"],
  ["propertyName", "Property name"],
  ["accountNumber", "Account number"],
  ["cadCounty", "County"],
  ["cadCity", "City"],
  ["propertyType", "Property type"],
];

function display(field: FieldName, value: ClientPropertyFields[FieldName]) {
  return field === "propertyType"
    ? clientPropertyTypeLabel(value as ClientPropertyFields["propertyType"])
    : dash(value as string | null);
}

function currentFields(property: ClientPropertyDetail): ClientPropertyFields {
  return {
    propertyAddress: property.propertyAddress,
    propertyName: property.propertyName,
    accountNumber: property.accountNumber,
    cadCounty: property.cadCounty,
    cadCity: property.cadCity,
    propertyType: property.propertyType,
  };
}

/** One plain sentence on where this property stands, and whether our team has it yet. */
function statusSentence(property: ClientPropertyDetail) {
  const { pendingArchive, confirmation, editable, taxYear } = property;
  if (pendingArchive) {
    return pendingArchive.editable
      ? `You asked us to remove this property from your ${taxYear} list. Submit your list to send it to our team.`
      : "Your request to remove this property is with our team for review.";
  }
  if (confirmation) {
    if (confirmation.editable) {
      return `You’re keeping this property on your ${taxYear} list. Submit your list to send it to our team.`;
    }
    return confirmation.status === "APPROVED"
      ? `Our team approved keeping this property on your ${taxYear} list.`
      : `You kept this property on your ${taxYear} list. Our team is reviewing it.`;
  }
  return editable
    ? `Do you still own this property? Keep it on your ${taxYear} list, or remove it.`
    : "Your list was submitted. Choose Update my list on your dashboard to make more changes.";
}

const ACTION_BUTTON = "h-11 flex-1 rounded-full px-5 sm:flex-none";

/** Keep, remove, edit and undo for one property; the same choices and words as the dashboard list. */
function PropertyActions({ property }: { property: ClientPropertyDetail }) {
  const { run, submit, busy } = useClientListAction();
  const [editing, setEditing] = useState(false);
  const { editable, canEditDetails, confirmation, pendingEdit, pendingArchive } = property;
  const state = rowState(property);
  const proposed = { ...currentFields(property), ...(pendingEdit?.fields ?? {}) };
  const undo = (requestId: number, message: string) => run(() => cancelClientRequest(requestId), message);
  const canEdit = canEditDetails && state !== "removing" && (!pendingEdit || pendingEdit.editable);

  if (!editable) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {state === "toReview" && (
        <>
          <Button
            className={ACTION_BUTTON}
            disabled={busy}
            onClick={() => run(() => confirmClientProperty(property.id), "Property kept on your list")}
          >
            <Check className="mr-1.5 h-4 w-4" aria-hidden />
            Keep
          </Button>
          <Button
            variant="outline"
            className={ACTION_BUTTON}
            disabled={busy}
            onClick={() => run(() => archiveClientProperty(property.id), "Property marked for removal")}
          >
            <Trash2 className="mr-1.5 h-4 w-4" aria-hidden />
            Remove
          </Button>
        </>
      )}
      {state === "confirmed" && (
        <Button
          variant="outline"
          className={ACTION_BUTTON}
          disabled={busy}
          onClick={() => run(() => archiveClientProperty(property.id), "Property marked for removal")}
        >
          <Trash2 className="mr-1.5 h-4 w-4" aria-hidden />
          Remove
        </Button>
      )}
      {pendingArchive?.editable && (
        <Button
          variant="outline"
          className={ACTION_BUTTON}
          disabled={busy}
          onClick={() => undo(pendingArchive.requestId, "Property kept on your list")}
        >
          <Undo2 className="mr-1.5 h-4 w-4" aria-hidden />
          Keep it
        </Button>
      )}
      {confirmation?.editable && (
        <Button variant="ghost" className={ACTION_BUTTON} disabled={busy} onClick={() => undo(confirmation.requestId, "Undone")}>
          <Undo2 className="mr-1.5 h-4 w-4" aria-hidden />
          Undo
        </Button>
      )}
      {canEdit && (
        <Button variant="ghost" className={ACTION_BUTTON} disabled={busy} onClick={() => setEditing(true)}>
          <Pencil className="mr-1.5 h-4 w-4" aria-hidden />
          Edit details
        </Button>
      )}
      {pendingEdit?.editable && (
        <Button variant="ghost" className={ACTION_BUTTON} disabled={busy} onClick={() => undo(pendingEdit.requestId, "Edits undone")}>
          <Undo2 className="mr-1.5 h-4 w-4" aria-hidden />
          Undo edits
        </Button>
      )}
      <ClientPropertyFormDialog
        open={editing}
        onOpenChange={setEditing}
        title="Edit property details"
        description="Our team reviews every change before it updates your account."
        submitLabel="Save"
        initial={proposed}
        onSubmit={(fields) =>
          submit(
            () => editClientProperty(property.id, fields),
            (result) => ("withdrawn" in result ? "No changes left to send for this property" : "Edit saved to your list")
          )
        }
      />
    </div>
  );
}

function BackLink() {
  return (
    <Link
      to="/client"
      className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      Back to your properties
    </Link>
  );
}

export default function ClientPropertyPage() {
  const { id = "" } = useParams();
  const { data: property, isLoading, isError, refetch } = useQuery({
    queryKey: [...CLIENT_PORTAL_QUERY_KEY, "property", id],
    queryFn: () => getClientProperty(id),
    ...CLIENT_PORTAL_QUERY_OPTIONS,
  });

  if (isLoading) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <BackLink />
        <Skeleton className="h-52 w-full rounded-2xl" />
        <Skeleton className="h-48 w-full rounded-2xl" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <BackLink />
        <div className="space-y-3 rounded-2xl border border-border bg-card p-5" role="alert">
          <p className="text-sm text-destructive">We couldn’t load this property.</p>
          <Button variant="outline" className="rounded-full" onClick={() => refetch()}>
            Try again
          </Button>
          <ClientHelpLine className="text-sm text-muted-foreground" />
        </div>
      </div>
    );
  }

  if (!property) {
    return (
      <div className="flex flex-col items-center py-16 text-center" role="status">
        <FileQuestion className="mb-4 h-12 w-12 text-muted-foreground" aria-hidden />
        <h1 className="mb-2 text-xl font-semibold">Property not found</h1>
        <p className="mb-6 max-w-sm text-sm text-muted-foreground">
          This property isn’t on your account, or the link is out of date.
        </p>
        <Button asChild variant="outline" className="rounded-full">
          <Link to="/client">Back to your properties</Link>
        </Button>
      </div>
    );
  }

  const edits = property.pendingEdit?.fields ?? {};
  const state = rowState(property);
  const style = STATE_STYLE[state];
  const shown = { ...currentFields(property), ...edits };
  const meta = propertyMetaLine(shown);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <BackLink />

      <section className={cn("rounded-2xl border border-l-4 border-border bg-card p-5 sm:p-7", style.rail)}>
        <div className="flex flex-wrap items-center gap-2">
          {style.chip && (
            <Badge variant="secondary" className={style.chip.className}>
              {style.chip.label}
            </Badge>
          )}
          {property.pendingEdit && <Badge variant="outline">Edited</Badge>}
        </div>
        <h1 className="mt-2 break-words font-serif text-2xl font-semibold tracking-tight text-site-navy sm:text-3xl">
          {dash(shown.propertyAddress)}
        </h1>
        {meta && <p className="mt-1 break-words text-sm text-muted-foreground">{meta}</p>}
        <p className="mt-4 rounded-xl bg-muted px-4 py-3 text-[15px] leading-relaxed text-foreground">
          {statusSentence(property)}
        </p>
        <div className="mt-4">
          <PropertyActions property={property} />
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card">
        <h2 className="border-b border-border px-5 py-4 text-lg font-semibold text-site-navy sm:px-7">
          Property details
        </h2>
        <dl className="grid gap-x-6 sm:grid-cols-2">
          {FIELD_ROWS.map(([field, label]) => {
            const changed = Object.prototype.hasOwnProperty.call(edits, field);
            return (
              <div
                key={field}
                className={cn(
                  "border-b border-border px-5 py-4 last:border-b-0 sm:px-7",
                  field === "propertyAddress" && "sm:col-span-2"
                )}
              >
                <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">{label}</dt>
                <dd className="mt-1 break-words text-[15px] font-medium text-foreground">
                  {display(field, changed ? edits[field] ?? null : property[field])}
                  {changed && (
                    <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                      Now on file: {display(field, property[field])}
                    </span>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
      </section>

      <section className="rounded-2xl border border-dashed border-border px-5 py-4 text-sm text-muted-foreground sm:px-7">
        <p>Your protest status for this property will show here as your case moves forward.</p>
        <ClientHelpLine className="mt-2" />
      </section>
    </div>
  );
}
