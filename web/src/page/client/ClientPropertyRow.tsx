import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, Pencil, RotateCcw, Trash2, Undo2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  archiveClientProperty,
  cancelClientRequest,
  confirmClientProperty,
  editClientProperty,
  editClientRequest,
  restoreClientProperty,
  type ClientChangeRequest,
  type ClientPropertyFields,
  type ClientPropertyListItem,
} from "@/api/clientPortal";
import ClientPropertyFormDialog from "./ClientPropertyFormDialog";
import { STATE_STYLE, dash, propertyMetaLine, rowState } from "./clientPropertyDisplay";
import { useClientListAction } from "./useClientListAction";

/** The property as the client will see it once a pending edit is approved. */
function proposedFields(item: ClientPropertyListItem): ClientPropertyFields {
  return {
    propertyAddress: item.propertyAddress,
    propertyName: item.propertyName,
    accountNumber: item.accountNumber,
    cadCounty: item.cadCounty,
    cadCity: item.cadCity,
    propertyType: item.propertyType,
    ...(item.pendingEdit?.fields ?? {}),
  };
}

const ROW_BUTTON = "h-10 rounded-full px-4";

interface Props {
  item: ClientPropertyListItem;
  /** False after the list is submitted; rows then show status only. */
  editable: boolean;
  /** False hides Edit on existing properties. A new property's own details stay editable. */
  canEditDetails: boolean;
}

export default function ClientPropertyRow({ item, editable, canEditDetails }: Props) {
  const { run, submit, busy } = useClientListAction();
  const [editing, setEditing] = useState(false);

  const id = item.id;
  const fields = proposedFields(item);
  const state = rowState(item);
  const style = STATE_STYLE[state];
  const waitingForReview = [item.pendingAdd, item.pendingEdit, item.pendingArchive, item.pendingRestore, item.confirmation]
    .filter((change): change is ClientChangeRequest => change !== null)
    .some((change) => change.status === "PENDING" && !change.editable);
  const onDraft = (change: ClientChangeRequest | null): change is ClientChangeRequest =>
    editable && change !== null && change.editable;
  const canEdit =
    editable &&
    (state === "new"
      ? item.pendingAdd!.editable
      : canEditDetails &&
        (state === "toReview" || state === "confirmed") &&
        (!item.pendingEdit || item.pendingEdit.editable));
  const undo = (change: ClientChangeRequest, message: string) =>
    run(() => cancelClientRequest(change.requestId), message);

  async function saveEdit(next: ClientPropertyFields) {
    if (item.pendingAdd) {
      await submit(() => editClientRequest(item.pendingAdd!.requestId, next), "New property updated");
    } else if (id !== null) {
      await submit(
        () => editClientProperty(id, next),
        (result) => ("withdrawn" in result ? "No changes left to send for this property" : "Edit saved to your list")
      );
    }
  }

  const meta = propertyMetaLine(fields);
  const address = dash(fields.propertyAddress);

  return (
    <li
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-3 rounded-xl border border-l-4 border-border bg-card px-4 py-3.5 sm:flex-nowrap sm:gap-4 sm:px-5 sm:py-4",
        style.rail
      )}
    >
      <div className="min-w-0 flex-1 basis-48">
        <div className="flex flex-wrap items-center gap-2">
          {id !== null && !item.isArchived ? (
            <Link
              to={`/client/properties/${id}`}
              className="break-words text-base font-semibold text-site-navy underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {address}
            </Link>
          ) : (
            <span className="break-words text-base font-semibold text-site-navy">{address}</span>
          )}
          {style.chip && (
            <Badge variant="secondary" className={style.chip.className}>
              {style.chip.label}
            </Badge>
          )}
          {item.pendingEdit && <Badge variant="outline">Edited</Badge>}
        </div>
        {meta && <p className="mt-1 break-words text-sm text-muted-foreground">{meta}</p>}
        {waitingForReview && <p className="mt-1 text-xs text-muted-foreground">Waiting for our team to review</p>}
      </div>

      {editable && (
        <div
          className={cn(
            "flex shrink-0 items-center gap-2",
            state === "toReview" && "basis-full sm:basis-auto [&>button]:flex-1 sm:[&>button]:flex-none"
          )}
        >
          {state === "toReview" && id !== null && (
            <>
              <Button
                className={ROW_BUTTON}
                disabled={busy}
                aria-label={`Keep ${address}`}
                onClick={() => run(() => confirmClientProperty(id), "Property kept on your list")}
              >
                <Check className="mr-1.5 h-4 w-4" aria-hidden />
                Keep
              </Button>
              <Button
                variant="outline"
                className={ROW_BUTTON}
                disabled={busy}
                aria-label={`Remove ${address}`}
                onClick={() => run(() => archiveClientProperty(id), "Property marked for removal")}
              >
                <Trash2 className="mr-1.5 h-4 w-4" aria-hidden />
                Remove
              </Button>
            </>
          )}
          {state === "confirmed" && id !== null && (
            <Button
              variant="ghost"
              className={ROW_BUTTON}
              disabled={busy}
              aria-label={`Remove ${address}`}
              onClick={() => run(() => archiveClientProperty(id), "Property marked for removal")}
            >
              <Trash2 className="mr-1.5 h-4 w-4" aria-hidden />
              Remove
            </Button>
          )}
          {canEdit && (
            <Button variant="ghost" className={ROW_BUTTON} disabled={busy} onClick={() => setEditing(true)}>
              <Pencil className="mr-1.5 h-4 w-4" aria-hidden />
              Edit
            </Button>
          )}
          {state === "confirmed" && onDraft(item.confirmation) && (
            <Button
              variant="ghost"
              className={ROW_BUTTON}
              disabled={busy}
              onClick={() => undo(item.confirmation!, "Undone")}
            >
              <Undo2 className="mr-1.5 h-4 w-4" aria-hidden />
              Undo
            </Button>
          )}
          {state === "new" && onDraft(item.pendingAdd) && (
            <Button
              variant="ghost"
              className={ROW_BUTTON}
              disabled={busy}
              onClick={() => undo(item.pendingAdd!, "New property removed")}
            >
              <Trash2 className="mr-1.5 h-4 w-4" aria-hidden />
              Remove
            </Button>
          )}
          {state === "removing" && onDraft(item.pendingArchive) && (
            <Button
              variant="outline"
              className={ROW_BUTTON}
              disabled={busy}
              onClick={() => undo(item.pendingArchive!, "Property kept on your list")}
            >
              <Undo2 className="mr-1.5 h-4 w-4" aria-hidden />
              Keep it
            </Button>
          )}
          {state === "removed" && id !== null && (
            <Button
              variant="outline"
              className={ROW_BUTTON}
              disabled={busy}
              onClick={() => run(() => restoreClientProperty(id), "Property added back")}
            >
              <RotateCcw className="mr-1.5 h-4 w-4" aria-hidden />
              Add back
            </Button>
          )}
          {state === "addingBack" && onDraft(item.pendingRestore) && (
            <Button
              variant="ghost"
              className={ROW_BUTTON}
              disabled={busy}
              onClick={() => undo(item.pendingRestore!, "Undone")}
            >
              <Undo2 className="mr-1.5 h-4 w-4" aria-hidden />
              Undo
            </Button>
          )}
          {onDraft(item.pendingEdit) && (
            <Button
              variant="ghost"
              className={ROW_BUTTON}
              disabled={busy}
              onClick={() => undo(item.pendingEdit!, "Edits undone")}
            >
              <Undo2 className="mr-1.5 h-4 w-4" aria-hidden />
              Undo edits
            </Button>
          )}
        </div>
      )}

      <ClientPropertyFormDialog
        open={editing}
        onOpenChange={setEditing}
        title={item.pendingAdd ? "Edit new property" : "Edit property details"}
        description="Our team reviews every change before it updates your account."
        submitLabel="Save"
        initial={fields}
        onSubmit={saveEdit}
      />
    </li>
  );
}
