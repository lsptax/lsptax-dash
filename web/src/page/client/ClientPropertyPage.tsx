import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Check, FileQuestion, Pencil, Trash2, Undo2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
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
import { clientPropertyTypeLabel, dash } from "./clientPropertyDisplay";
import { useClientListAction } from "./useClientListAction";

type FieldName = keyof ClientPropertyFields;

const FIELD_ROWS: [FieldName, string][] = [
  ["propertyAddress", "Property address"],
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
    accountNumber: property.accountNumber,
    cadCounty: property.cadCounty,
    cadCity: property.cadCity,
    propertyType: property.propertyType,
  };
}

/** Confirm, edit, remove, and undo for one property, with the pending state spelled out. */
function PropertyActions({ property }: { property: ClientPropertyDetail }) {
  const { run, submit, busy } = useClientListAction();
  const [editing, setEditing] = useState(false);
  const { editable, confirmation, pendingEdit, pendingArchive } = property;
  const proposed = { ...currentFields(property), ...(pendingEdit?.fields ?? {}) };
  const undo = (requestId: number, message: string) => run(() => cancelClientRequest(requestId), message);

  const notes: string[] = [];
  if (pendingArchive) notes.push(pendingArchive.editable ? "Marked for removal from your list." : "Removal sent to our team for review.");
  if (pendingEdit) notes.push(pendingEdit.editable ? "Your edits are saved on your list." : "Your edits were sent to our team for review.");
  if (confirmation) notes.push("Confirmed for this year.");
  if (!editable) notes.push("Your list was submitted. Choose Update my list on your dashboard to make more changes.");

  return (
    <div className="space-y-3">
      {notes.length > 0 && (
        <ul className="space-y-1 text-sm text-muted-foreground">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      {editable && (
        <div className="flex flex-wrap gap-2">
          {!confirmation && !pendingArchive && (
            <Button size="sm" disabled={busy} onClick={() => run(() => confirmClientProperty(property.id), "Property confirmed for this year")}>
              <Check className="mr-1.5 h-4 w-4" aria-hidden />
              Confirm for this year
            </Button>
          )}
          {!pendingArchive && (!pendingEdit || pendingEdit.editable) && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)}>
              <Pencil className="mr-1.5 h-4 w-4" aria-hidden />
              Edit details
            </Button>
          )}
          {!pendingArchive && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => archiveClientProperty(property.id), "Property marked for removal")}>
              <Trash2 className="mr-1.5 h-4 w-4" aria-hidden />
              Remove from my list
            </Button>
          )}
          {pendingArchive?.editable && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => undo(pendingArchive.requestId, "Property kept on your list")}>
              <Undo2 className="mr-1.5 h-4 w-4" aria-hidden />
              Keep this property
            </Button>
          )}
          {pendingEdit?.editable && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => undo(pendingEdit.requestId, "Edits undone")}>
              <Undo2 className="mr-1.5 h-4 w-4" aria-hidden />
              Undo my edits
            </Button>
          )}
          {confirmation?.editable && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => undo(confirmation.requestId, "Confirmation undone")}>
              <Undo2 className="mr-1.5 h-4 w-4" aria-hidden />
              Undo confirm
            </Button>
          )}
        </div>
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
  const { data: property, isLoading, isError } = useQuery({
    queryKey: [...CLIENT_PORTAL_QUERY_KEY, "property", id],
    queryFn: () => getClientProperty(id),
    ...CLIENT_PORTAL_QUERY_OPTIONS,
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <BackLink />
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="h-48 w-full rounded-lg" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="space-y-6">
        <BackLink />
        <p className="text-sm text-destructive" role="alert">
          We couldn’t load this property. Please refresh the page.
        </p>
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
        <Button asChild variant="outline">
          <Link to="/client">Back to your properties</Link>
        </Button>
      </div>
    );
  }

  const edits = property.pendingEdit?.fields ?? {};
  const badge = property.pendingArchive ? "Removing" : property.confirmation ? "Confirmed" : "Existing";

  return (
    <div className="space-y-6">
      <BackLink />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="min-w-0 break-words text-2xl font-semibold tracking-tight">
          {dash(property.propertyAddress)}
        </h1>
        <div className="flex gap-1.5">
          <Badge variant={badge === "Removing" ? "outline" : "secondary"}>{badge}</Badge>
          {property.pendingEdit && <Badge>Edited</Badge>}
        </div>
      </div>
      <Card className="border-border shadow-none">
        <CardContent className="p-0">
          <dl className="divide-y divide-border">
            {FIELD_ROWS.map(([field, label]) => {
              const changed = Object.prototype.hasOwnProperty.call(edits, field);
              return (
                <div key={field} className="grid gap-1 px-5 py-4 sm:grid-cols-3 sm:gap-4">
                  <dt className="text-sm text-muted-foreground">{label}</dt>
                  <dd className="break-words text-sm font-medium text-foreground sm:col-span-2">
                    {changed ? (
                      <>
                        {display(field, edits[field] ?? null)}
                        <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                          Now on file: {display(field, property[field])}
                        </span>
                      </>
                    ) : (
                      display(field, property[field])
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        </CardContent>
      </Card>
      <PropertyActions property={property} />
      <p className="text-sm text-muted-foreground">
        Your protest status for this property will show here as your case moves forward.
      </p>
    </div>
  );
}
