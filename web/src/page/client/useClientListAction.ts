import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CLIENT_PORTAL_QUERY_KEY } from "@/api/clientPortal";
import { useToast } from "@/hooks/use-toast";

/**
 * Run a list change, then reload every client portal query so the list, counts and property pages agree.
 * Shows the server's message when the change is refused (for example, after the list was submitted).
 */
export function useClientListAction() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: CLIENT_PORTAL_QUERY_KEY });
  }

  async function run(action: () => Promise<unknown>, successMessage?: string) {
    if (busy) return false;
    setBusy(true);
    try {
      await action();
      await refresh();
      if (successMessage) toast({ title: successMessage });
      return true;
    } catch (error) {
      toast({
        variant: "destructive",
        title: "That didn’t work",
        description: error instanceof Error ? error.message : "Please try again.",
      });
      await refresh();
      return false;
    } finally {
      setBusy(false);
    }
  }

  /** For form dialogs, which show the error themselves: refresh on success and let failures throw. */
  async function submit<T>(action: () => Promise<T>, successMessage: string | ((result: T) => string)) {
    const result = await action();
    await refresh();
    toast({ title: typeof successMessage === "function" ? successMessage(result) : successMessage });
  }

  return { run, submit, busy };
}
