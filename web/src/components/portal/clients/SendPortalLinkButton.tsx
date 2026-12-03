import { useState } from "react";
import { KeyRound } from "lucide-react";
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
import { sendPortalLink } from "@/api/clientChanges";
import { useToast } from "@/hooks/use-toast";

/** Email the client a portal sign-in link and code. The server explains a refusal (no email, shared email, rate limit). */
export function SendPortalLinkButton({
  clientId,
  clientName,
  email,
}: {
  clientId: string | number;
  clientName: string;
  email?: string | null;
}) {
  const { toast } = useToast();
  const [pending, setPending] = useState(false);

  const send = async () => {
    setPending(true);
    try {
      toast({ title: "✓ Portal link sent", description: await sendPortalLink(clientId) });
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Portal link not sent",
        description: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setPending(false);
    }
  };

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" size="sm" disabled={pending}>
          <KeyRound className="mr-1.5 h-4 w-4" aria-hidden />
          Send portal link
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Send portal sign-in link</AlertDialogTitle>
          <AlertDialogDescription>
            {email?.trim()
              ? `${clientName || "This client"} gets an email at ${email.trim()} with a sign-in link and a 6-digit code. Both expire in 15 minutes.`
              : "This client has no email address. Add one on Edit Client Details first."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={send} disabled={pending || !email?.trim()}>
            Send link
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
