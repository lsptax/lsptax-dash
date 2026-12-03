import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronRight, MoreHorizontal, Pencil, RotateCcw, Trash2, Undo2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { clientPropertyTypeLabel, countyCityLine, dash } from "./clientPropertyDisplay";
import { useClientListAction } from "./useClientListAction";

/** The property as the client will see it once a pending edit is approved. */
export function proposedFields(item: ClientPropertyListItem): ClientPropertyFields {
  return {
    propertyAddress: item.propertyAddress,
    accountNumber: item.accountNumber,
    cadCounty: item.cadCounty,
    cadCity: item.cadCity,
    propertyType: item.propertyType,
    ...(item.pendingEdit?.fields ?? {}),
  };
}

interface StatusBadge {
  label: string;
  tone: "default" | "secondary" | "outline";
}

function statusBadges(item: ClientPropertyListItem): StatusBadge[] {
  const badges: StatusBadge[] = [];
  if (item.pendingAdd) badges.push({ label: "New", tone: "default" });
  else if (item.isArchived && item.pendingRestore) badges.push({ label: "Adding back", tone: "default" });
  else if (item.isArchived) badges.push({ label: "Removed", tone: "outline" });
  else if (item.pendingArchive) badges.push({ label: "Removing", tone: "outline" });
  else badges.push({ label: "Existing", tone: "secondary" });
  if (item.pendingEdit) badges.push({ label: "Edited", tone: "default" });
  if (item.confirmation) badges.push({ label: "Confirmed", tone: "secondary" });
  return badges;
}

function pendingChanges(item: ClientPropertyListItem): ClientChangeRequest[] {
  return [item.pendingAdd, item.pendingEdit, item.pendingArchive, item.pendingRestore, item.confirmation].filter(
    (change): change is ClientChangeRequest => change !== null
  );
}

const UNDO_LABEL: Record<ClientChangeRequest["action"], string> = {
  ADD: "Remove this new property",
  UPDATE: "Undo my edits",
  ARCHIVE: "Keep this property",
  RESTORE: "Undo adding back",
  CONFIRM: "Undo confirm",
};

interface Props {
  item: ClientPropertyListItem;
  /** False after the list is submitted; rows then show status only. */
  editable: boolean;
}

export default function ClientPropertyRow({ item, editable }: Props) {
  const { run, submit, busy } = useClientListAction();
  const [editing, setEditing] = useState(false);

  const id = item.id;
  const fields = proposedFields(item);
  const changes = pendingChanges(item);
  const undoable = changes.filter((change) => change.editable);
  const waitingForReview = changes.some((change) => !change.editable);
  const isActive = !item.isArchived && !item.pendingArchive;
  const canConfirm = editable && id !== null && isActive && !item.pendingAdd && !item.confirmation;
  const canEdit = editable && isActive && (item.pendingAdd ? item.pendingAdd.editable : !item.pendingEdit || item.pendingEdit.editable);
  const canRemove = editable && id !== null && isActive && !item.pendingAdd;
  const canRestore = editable && id !== null && item.isArchived && !item.pendingRestore;
  const hasMenu = canEdit || canRemove || canRestore || (editable && undoable.length > 0);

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

  const address = (
    <>
      <p className="break-words font-medium text-foreground">{dash(fields.propertyAddress)}</p>
      <p className="mt-0.5 break-words text-sm text-muted-foreground">
        {clientPropertyTypeLabel(fields.propertyType)} · {countyCityLine(fields.cadCounty, fields.cadCity)} · Account{" "}
        {dash(fields.accountNumber)}
      </p>
    </>
  );

  return (
    <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        {id !== null && !item.isArchived ? (
          <Link
            to={`/client/properties/${id}`}
            className="group block rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex items-start gap-1">
              <span className="min-w-0 flex-1">{address}</span>
              <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground group-hover:text-foreground" aria-hidden />
            </span>
          </Link>
        ) : (
          address
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {statusBadges(item).map((badge) => (
            <Badge key={badge.label} variant={badge.tone}>
              {badge.label}
            </Badge>
          ))}
          {waitingForReview && <span className="text-xs text-muted-foreground">Waiting for our team to review</span>}
        </div>
      </div>

      {(canConfirm || hasMenu) && (
        <div className="flex shrink-0 items-center gap-2">
          {canConfirm && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => run(() => confirmClientProperty(id!), "Property confirmed for this year")}
            >
              <Check className="mr-1.5 h-4 w-4" aria-hidden />
              Confirm
            </Button>
          )}
          {hasMenu && (
            // Not modal: a modal menu that opens the edit dialog leaves the page unclickable after it closes.
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="ghost" disabled={busy} aria-label={`More actions for ${dash(fields.propertyAddress)}`}>
                  <MoreHorizontal className="h-4 w-4" aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {canEdit && (
                  <DropdownMenuItem onSelect={() => setEditing(true)}>
                    <Pencil className="mr-2 h-4 w-4" aria-hidden />
                    Edit details
                  </DropdownMenuItem>
                )}
                {canRemove && (
                  <DropdownMenuItem
                    onSelect={() => run(() => archiveClientProperty(id!), "Property marked for removal")}
                  >
                    <Trash2 className="mr-2 h-4 w-4" aria-hidden />
                    Remove from my list
                  </DropdownMenuItem>
                )}
                {canRestore && (
                  <DropdownMenuItem onSelect={() => run(() => restoreClientProperty(id!), "Property added back")}>
                    <RotateCcw className="mr-2 h-4 w-4" aria-hidden />
                    Add back to my list
                  </DropdownMenuItem>
                )}
                {editable &&
                  undoable.map((change) => (
                    <DropdownMenuItem
                      key={change.requestId}
                      onSelect={() => run(() => cancelClientRequest(change.requestId), "Change undone")}
                    >
                      <Undo2 className="mr-2 h-4 w-4" aria-hidden />
                      {UNDO_LABEL[change.action]}
                    </DropdownMenuItem>
                  ))}
              </DropdownMenuContent>
            </DropdownMenu>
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
