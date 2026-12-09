import { useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CLIENT_PORTAL_QUERY_KEY } from "@/api/clientPortal";
import { useToast } from "@/hooks/use-toast";

// Count of list changes in flight across every component, so Submit can wait for a Keep that is still saving.
let inFlight = 0;
const listeners = new Set<() => void>();
function setInFlight(delta: number) {
  inFlight += delta;
  listeners.forEach((listener) => listener());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** True while any list change on the page is saving or reloading. */
export function useAnyListActionBusy() {
  return useSyncExternalStore(subscribe, () => inFlight > 0);
}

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
    setInFlight(1);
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
      setInFlight(-1);
    }
  }

  /** For form dialogs, which show the error themselves: refresh on success and let failures throw. */
  async function submit<T>(action: () => Promise<T>, successMessage: string | ((result: T) => string)) {
    setInFlight(1);
    try {
      const result = await action();
      await refresh();
      toast({ title: typeof successMessage === "function" ? successMessage(result) : successMessage });
    } finally {
      setInFlight(-1);
    }
  }

  return { run, submit, busy };
}
