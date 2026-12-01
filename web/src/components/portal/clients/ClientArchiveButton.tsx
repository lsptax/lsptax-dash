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

const propertyCountFrom = (result: { record?: { archivedPropertyCount?: number } }) =>
  Number(result?.record?.archivedPropertyCount ?? 0);

const propertiesPhrase = (count: number) => `${count} ${count === 1 ? "property" : "properties"}`;

/**
 * Archive or restore a client (the API toggles), refresh the lists and counts that include it,
 * and show the result. Shared by the client list row and the client page.
 */
export function useClientArchiveToggle(clientId: string | number) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const refreshCounts = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["clients"] }),
      queryClient.invalidateQueries({ queryKey: ["properties"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      queryClient.invalidateQueries({ queryKey: ["hearings"] }),
      queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] }),
    ]);

  const archive = async () => {
    try {
      const propertyCount = propertyCountFrom(await archiveItem("client", Number(clientId)));
      await refreshCounts();
      toast({
        title: "✓ Client archived successfully",
        description:
          propertyCount > 0
            ? `The client and ${propertiesPhrase(propertyCount)} are archived.`
            : "The client has been archived.",
      });
      return true;
    } catch {
      toast({
        variant: "destructive",
        title: "Failed to archive the client",
        description: "An unexpected error occurred. Please try again.",
      });
      return false;
    }
  };

  const moveToActive = async () => {
    try {
      const propertyCount = propertyCountFrom(await archiveItem("client", Number(clientId)));
      await refreshCounts();
      toast({
        title: "✓ Client moved to active successfully",
        description:
          propertyCount > 0
            ? `The client and ${propertiesPhrase(propertyCount)} are active again.`
            : "The client is now active.",
      });
      return true;
    } catch {
      toast({
        variant: "destructive",
        title: "Failed to move the client to active",
        description: "An unexpected error occurred. Please try again.",
      });
      return false;
    }
  };

  return { archive, moveToActive };
}

export function ArchiveClientDescription({ clientName, clientNum }: { clientName: string; clientNum: string }) {
  return (
    <>
      Are you sure you want to archive client {clientName} (#{clientNum})? Active properties are
      archived with the client. Properties that were already archived stay archived.
    </>
  );
}

export function MoveClientToActiveDescription({
  clientName,
  clientNum,
}: {
  clientName: string;
  clientNum: string;
}) {
  return (
    <>
      Are you sure you want to move client {clientName} (#{clientNum}) to active? Properties
      archived with the client come back. Properties archived on their own stay archived.
    </>
  );
}

/** Labelled Archive / Move to Active button with confirmation, for the client page header. */
export function ClientArchiveButton({
  clientId,
  clientNum,
  clientName,
  isArchived,
  onChanged,
}: {
  clientId: string | number;
  clientNum: string;
  clientName: string;
  isArchived: boolean;
  onChanged?: () => void;
}) {
  const { archive, moveToActive } = useClientArchiveToggle(clientId);

  const run = async () => {
    if (await (isArchived ? moveToActive() : archive())) onChanged?.();
  };

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" size="sm">
          {isArchived ? (
            <ArchiveRestore className="mr-1.5 h-4 w-4" aria-hidden />
          ) : (
            <Archive className="mr-1.5 h-4 w-4" aria-hidden />
          )}
          {isArchived ? "Move to Active" : "Archive"}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{isArchived ? "Move Client to Active" : "Archive Client"}</AlertDialogTitle>
          <AlertDialogDescription>
            {isArchived ? (
              <MoveClientToActiveDescription clientName={clientName} clientNum={clientNum} />
            ) : (
              <ArchiveClientDescription clientName={clientName} clientNum={clientNum} />
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={run}
            className={
              isArchived
                ? "bg-green-600 hover:bg-green-700"
                : "bg-primary text-primary-foreground hover:bg-primary/90"
            }
          >
            {isArchived ? "Move to Active" : "Archive"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
