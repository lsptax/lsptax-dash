import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { archiveItem } from "@/api/api";
import { useToast } from "@/hooks/use-toast";

const propertiesPhrase = (count: number) => `${count} ${count === 1 ? "property" : "properties"}`;

const COPY = {
  archive: {
    title: "Archive Client",
    action: "Archive",
    done: "✓ Client archived successfully",
    already: "The client was already archived.",
    withProperties: (n: number) => `The client and ${propertiesPhrase(n)} are archived.`,
    alone: "The client has been archived.",
    failed: "Failed to archive the client",
  },
  restore: {
    title: "Move Client to Active",
    action: "Move to Active",
    done: "✓ Client moved to active successfully",
    already: "The client was already active.",
    withProperties: (n: number) => `The client and ${propertiesPhrase(n)} are active again.`,
    alone: "The client is now active.",
    failed: "Failed to move the client to active",
  },
};

/** Invalidate every list and count that includes clients or their properties. */
export function useRefreshClientCounts() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["clients"] }),
      queryClient.invalidateQueries({ queryKey: ["properties"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      queryClient.invalidateQueries({ queryKey: ["hearings"] }),
      queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] }),
    ]);
}

/**
 * Set a client archived or active. Sends the wanted state rather than flipping, so a stale page
 * can never do the opposite of its label, and ignores clicks while a request is in flight.
 */
export function useClientArchiveToggle(clientId: string | number) {
  const { toast } = useToast();
  const refreshCounts = useRefreshClientCounts();
  const [pending, setPending] = useState(false);

  const setArchived = async (archived: boolean) => {
    if (pending) return false;
    const copy = archived ? COPY.archive : COPY.restore;
    setPending(true);
    try {
      const result = await archiveItem("client", Number(clientId), archived);
      const record = result?.record ?? {};
      const propertyCount = Number(record.archivedPropertyCount ?? 0);
      await refreshCounts();
      toast({
        title: copy.done,
        description: record.unchanged
          ? copy.already
          : propertyCount > 0
            ? copy.withProperties(propertyCount)
            : copy.alone,
      });
      return true;
    } catch (error) {
      toast({
        variant: "destructive",
        title: copy.failed,
        description: error instanceof Error && error.message ? error.message : "Please try again.",
      });
      return false;
    } finally {
      setPending(false);
    }
  };

  return { setArchived, pending };
}

/**
 * Archive / Move to Active with confirmation. `compact` is the icon-only archive button used in
 * the client list rows; the default is the labelled button for the client page header.
 */
export function ClientArchiveButton({
  clientId,
  clientNum,
  clientName,
  isArchived,
  compact = false,
  onChanged,
}: {
  clientId: string | number;
  clientNum?: string | null;
  clientName: string;
  isArchived: boolean;
  compact?: boolean;
  onChanged?: () => void;
}) {
  const { setArchived, pending } = useClientArchiveToggle(clientId);
  const copy = isArchived ? COPY.restore : COPY.archive;
  const who = clientNum ? `${clientName} (#${clientNum})` : clientName;

  const run = async () => {
    if (await setArchived(!isArchived)) onChanged?.();
  };

  const Icon = isArchived ? ArchiveRestore : Archive;

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        {compact && !isArchived ? (
          <Button variant="outline" size="sm" aria-label="Archive client" disabled={pending}>
            <Archive size={8} />
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled={pending}>
            {!compact && <Icon className="mr-1.5 h-4 w-4" aria-hidden />}
            {copy.action}
          </Button>
        )}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{copy.title}</AlertDialogTitle>
          <AlertDialogDescription>
            {isArchived
              ? `Are you sure you want to move client ${who} to active? Properties archived with the client come back. Properties archived on their own stay archived.`
              : `Are you sure you want to archive client ${who}? Active properties are archived with the client. Properties that were already archived stay archived.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={run}
            disabled={pending}
            className={
              isArchived
                ? "bg-green-600 hover:bg-green-700"
                : "bg-primary text-primary-foreground hover:bg-primary/90"
            }
          >
            {copy.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
