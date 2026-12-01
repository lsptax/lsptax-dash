import { Button } from "@/components/ui/button";
import { Trash2 } from "lucide-react";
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
import { deleteClient } from "@/api/api";
import { useToast } from "@/hooks/use-toast";
import { ClientArchiveButton, useRefreshClientCounts } from "../ClientArchiveButton";

export type ClientRow = {
  isArchived: boolean;
  clientId: string;
  clientNumber: string;
  clientName: string;
  email: string;
  type: string;
  mobile: string;
};

export function ClientActionsCell({
  clientNum,
  clientId,
  clientName,
  isArchived,
}: {
  clientNum: string;
  clientId: string;
  clientName: string;
  isArchived: boolean;
}) {
  const { toast } = useToast();
  const refreshCounts = useRefreshClientCounts();

  const handleDelete = async () => {
    try {
      await deleteClient(Number(clientId));
      await refreshCounts();
      toast({
        title: "✓ Client deleted successfully",
        description: "The client has been deleted from the system.",
      });
    } catch {
      toast({
        variant: "destructive",
        title: "Failed to delete the client",
        description: "An unexpected error occurred. Please try again.",
      });
    }
  };

  return (
    <div className="flex gap-2">
      <ClientArchiveButton
        compact
        clientId={clientId}
        clientNum={clientNum}
        clientName={clientName}
        isArchived={isArchived}
      />
      {isArchived && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="destructive" size="sm" aria-label="Delete client">
                <Trash2 size={8} />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete Client</AlertDialogTitle>
                <AlertDialogDescription>
                  This will permanently delete client {clientName} (#{clientNum}) and
                  all associated properties and invoices. This action cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={handleDelete}
                  className="bg-red-600 hover:bg-red-700"
                >
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
      )}
    </div>
  );
}
