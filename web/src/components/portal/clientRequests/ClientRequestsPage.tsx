import { useState, type ElementType } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Archive, Check, CheckCheck, CircleDollarSign, Inbox, Pencil, Plus, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ApiError,
  approveAllClientChanges,
  approveClientChange,
  CLIENT_REQUESTS_QUERY_KEY,
  getClientPortalActivity,
  listClientSubmissions,
  OUTSTANDING_DUES,
  PROPERTY_CHANGED,
  rejectClientChange,
  type ClientChangeConflict,
  type ClientChangeFields,
  type ClientChangeRequest,
  type ClientPortalActivity,
  type ClientSubmission,
  type ClientSubmissionDues,
} from "@/api/clientChanges";
import { AUDIT_LOG_QUERY_KEY } from "@/components/portal/history/AuditTrail";
import { formatRelative } from "@/components/portal/history/historyFormat";
import { useToast } from "@/hooks/use-toast";
import { routes } from "@/routes/ROUTES";
import { cn } from "@/lib/utils";

const FIELDS: [keyof ClientChangeFields, string][] = [
  ["propertyAddress", "Address"],
  ["propertyName", "Property name"],
  ["accountNumber", "Account number"],
  ["cadCounty", "County"],
  ["cadCity", "City"],
  ["propertyType", "Property type"],
];

const PROPERTY_TYPE_LABELS: Record<string, string> = {
  RESIDENTIAL: "Residential",
  COMMERCIAL: "Commercial",
  BPP: "BPP",
  LAND: "Land",
};

const ACTION_META: Record<ClientChangeRequest["action"], { title: string; icon: ElementType; tone: string }> = {
  ADD: { title: "Add a new property", icon: Plus, tone: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" },
  UPDATE: { title: "Edit property details", icon: Pencil, tone: "bg-sky-500/15 text-sky-600 dark:text-sky-400" },
  ARCHIVE: { title: "Remove from the list", icon: Archive, tone: "bg-rose-500/15 text-rose-600 dark:text-rose-400" },
  RESTORE: { title: "Add back to the list", icon: RotateCcw, tone: "bg-violet-500/15 text-violet-600 dark:text-violet-400" },
  CONFIRM: { title: "Confirm for this year", icon: CheckCheck, tone: "bg-muted text-muted-foreground" },
};

const STATUS_PILL: Record<ClientChangeRequest["status"], { label: string; className: string }> = {
  PENDING: { label: "Waiting", className: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  APPROVED: { label: "Approved", className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  REJECTED: { label: "Rejected", className: "bg-rose-500/15 text-rose-700 dark:text-rose-300" },
};

function show(field: keyof ClientChangeFields, value: string | null | undefined) {
  if (!value?.trim()) return "—";
  return field === "propertyType" ? PROPERTY_TYPE_LABELS[value] ?? value : value;
}

function sameTrimmed(a: unknown, b: unknown) {
  const clean = (value: unknown) => (typeof value === "string" ? value.trim() || null : value ?? null);
  return clean(a) === clean(b);
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function yearsText(years: number[]) {
  return years.length ? years.join(", ") : "an earlier year";
}

/** Red flag on a list whose client still owes on an earlier year's invoice. */
function DuesFlag({ dues, clientId }: { dues: ClientSubmissionDues; clientId: number }) {
  return (
    <Link
      to={routes.client.detail(clientId)}
      className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-semibold text-white hover:bg-red-700"
      title="Check the payment (e.g. Zelle) and record it on the invoice before approving"
    >
      <CircleDollarSign className="h-3.5 w-3.5" aria-hidden />
      Unpaid balance {usd.format(dues.totalDue)} · {yearsText(dues.years)}
    </Link>
  );
}

/** Asked before approving for a client who owes money; approving waits until the payment is recorded. */
function DuesDialog({
  open,
  dues,
  count,
  onClose,
  onApproveAnyway,
  pending,
}: {
  open: boolean;
  dues: ClientSubmissionDues | null;
  /** Number of changes being approved, for Approve all. */
  count?: number;
  onClose: () => void;
  onApproveAnyway: () => void;
  pending: boolean;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>This client has an unpaid balance</AlertDialogTitle>
          <AlertDialogDescription>
            {dues ? `${usd.format(dues.totalDue)} is still due from ${yearsText(dues.years)}. ` : ""}
            Check whether the payment came in (for example by Zelle) and record it on the invoice; the flag clears
            on its own. Approve only once the balance is paid.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:gap-0">
          <AlertDialogCancel disabled={pending}>Not yet</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={(event) => {
              event.preventDefault();
              onApproveAnyway();
            }}
          >
            {count != null ? `Approve all ${count} anyway` : "Approve anyway"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function formatWhen(iso: string | null) {
  return iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";
}

/** Refresh the queue, the sidebar badge, history, and every list that shows properties. */
function useRefreshAfterDecision() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [CLIENT_REQUESTS_QUERY_KEY, AUDIT_LOG_QUERY_KEY, ["properties"], ["clients"], ["dashboard"]].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey })
      )
    );
}

/** Edit: what is on file now next to what the client asked for, flagging fields changed since they asked. */
function EditComparison({ request }: { request: ClientChangeRequest }) {
  const payload = request.payload ?? {};
  // Older requests may list a field whose only difference is stray whitespace in the stored value.
  const changed = FIELDS.filter(
    ([field]) => Object.prototype.hasOwnProperty.call(payload, field) && !sameTrimmed(payload[field], request.before?.[field])
  );
  if (changed.length === 0) return null;
  const pending = request.status === "PENDING";

  return (
    <div className="mt-3 overflow-hidden rounded-md border border-border text-sm">
      <div className="hidden grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)] bg-muted/50 px-3 py-1.5 text-xs font-medium text-muted-foreground sm:grid">
        <span>Field</span>
        <span>{pending ? "On file now" : "Before"}</span>
        <span>Requested</span>
      </div>
      {changed.map(([field, label]) => {
        const onFile = pending && request.property ? request.property[field] : request.before?.[field];
        const stale = pending && request.property && !sameTrimmed(request.property[field], request.before?.[field]);
        return (
          <div
            key={field}
            className="grid gap-1 border-t border-border px-3 py-2 first:border-t-0 sm:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)] sm:gap-3 sm:first:border-t"
          >
            <span className="text-muted-foreground">{label}</span>
            <span className="min-w-0 break-words text-muted-foreground">
              {show(field, onFile)}
              {stale && (
                <span className="mt-0.5 flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden />
                  Changed after the request (client saw {show(field, request.before?.[field])})
                </span>
              )}
            </span>
            <span className="min-w-0 break-words font-medium">{show(field, payload[field])}</span>
          </div>
        );
      })}
    </div>
  );
}

function AddDetails({ request }: { request: ClientChangeRequest }) {
  return (
    <dl className="mt-3 grid gap-x-6 gap-y-1.5 rounded-md border border-border px-3 py-2 text-sm sm:grid-cols-2">
      {FIELDS.map(([field, label]) => (
        <div key={field} className="flex min-w-0 gap-2">
          <dt className="w-28 shrink-0 text-muted-foreground">{label}</dt>
          <dd className="min-w-0 break-words font-medium">{show(field, request.payload?.[field])}</dd>
        </div>
      ))}
    </dl>
  );
}

function RejectDialog({
  open,
  onOpenChange,
  onReject,
  pending,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReject: (note: string) => void;
  pending: boolean;
}) {
  const [note, setNote] = useState("");
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setNote("");
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reject this change</DialogTitle>
          <DialogDescription>The property record stays as it is.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="reject-note">Note to the client (optional)</Label>
          <textarea
            id="reject-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={1000}
            rows={3}
            className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            placeholder="e.g. This account belongs to another owner."
          />
          <p className="text-xs text-muted-foreground">The client sees this note in their portal.</p>
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={pending} onClick={() => onReject(note)}>
            Reject
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Shown when an edit would overwrite fields that changed after the client asked. */
function ConflictDialog({
  conflicts,
  onClose,
  onApproveAnyway,
  onReject,
  pending,
}: {
  conflicts: ClientChangeConflict[] | null;
  onClose: () => void;
  onApproveAnyway: () => void;
  onReject: () => void;
  pending: boolean;
}) {
  const label = (field: keyof ClientChangeFields) => FIELDS.find(([f]) => f === field)?.[1] ?? field;
  return (
    <AlertDialog open={conflicts !== null} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent className="sm:max-w-xl">
        <AlertDialogHeader>
          <AlertDialogTitle>This property changed after the client asked</AlertDialogTitle>
          <AlertDialogDescription>
            Approving writes the client’s values over what is on file now.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="overflow-hidden rounded-md border border-border text-sm">
          <div className="grid grid-cols-4 gap-2 bg-muted/50 px-3 py-1.5 text-xs font-medium text-muted-foreground">
            <span>Field</span>
            <span>Client saw</span>
            <span>On file now</span>
            <span>Client wants</span>
          </div>
          {(conflicts ?? []).map((conflict) => (
            <div key={conflict.field} className="grid grid-cols-4 gap-2 border-t border-border px-3 py-2">
              <span className="text-muted-foreground">{label(conflict.field)}</span>
              <span className="break-words text-muted-foreground">{show(conflict.field, conflict.before)}</span>
              <span className="break-words font-medium text-amber-700 dark:text-amber-300">
                {show(conflict.field, conflict.current)}
              </span>
              <span className="break-words font-medium">{show(conflict.field, conflict.proposed)}</span>
            </div>
          ))}
        </div>
        <AlertDialogFooter className="gap-2 sm:gap-0">
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button variant="outline" disabled={pending} onClick={onReject}>
            Reject instead
          </Button>
          <AlertDialogAction
            disabled={pending}
            onClick={(event) => {
              event.preventDefault();
              onApproveAnyway();
            }}
          >
            Approve anyway
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function RequestRow({
  request,
  skippedReason,
  dues,
}: {
  request: ClientChangeRequest;
  skippedReason?: string;
  dues: ClientSubmissionDues | null;
}) {
  const { toast } = useToast();
  const refresh = useRefreshAfterDecision();
  const [rejectOpen, setRejectOpen] = useState(false);
  const [conflicts, setConflicts] = useState<ClientChangeConflict[] | null>(null);
  const [duesOpen, setDuesOpen] = useState(false);
  // Kept so "Approve anyway" on a later conflict does not ask about the balance again.
  const [overrideDues, setOverrideDues] = useState(false);

  const onError = (error: Error) =>
    toast({ variant: "destructive", title: "Couldn’t save the decision", description: error.message });

  const approve = useMutation({
    mutationFn: (options: { force: boolean; overrideDues: boolean }) => {
      setOverrideDues(options.overrideDues);
      return approveClientChange(request.id, options);
    },
    onSuccess: async () => {
      setConflicts(null);
      setDuesOpen(false);
      await refresh();
      toast({ title: "✓ Change approved" });
    },
    onError: (error: Error) => {
      if (error instanceof ApiError && error.details?.code === PROPERTY_CHANGED) {
        setDuesOpen(false);
        setConflicts(error.details.conflicts ?? []);
        return;
      }
      if (error instanceof ApiError && error.details?.code === OUTSTANDING_DUES) {
        // The balance appeared after this page loaded: reload so the flag and amount show.
        setDuesOpen(true);
        void refresh();
        return;
      }
      onError(error);
    },
  });
  const reject = useMutation({
    mutationFn: (note: string) => rejectClientChange(request.id, note),
    onSuccess: async () => {
      setRejectOpen(false);
      await refresh();
      toast({ title: "Change rejected" });
    },
    onError,
  });

  const meta = ACTION_META[request.action];
  const Icon = meta.icon;
  const address = request.property?.propertyAddress ?? request.payload?.propertyAddress ?? null;
  const pending = request.status === "PENDING";
  const busy = approve.isPending || reject.isPending;
  const pill = STATUS_PILL[request.status];

  return (
    <li className={cn("flex gap-3 px-4 py-4", !pending && "bg-muted/20", skippedReason && "bg-amber-500/5")}>
      <span className={cn("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full", meta.tone)}>
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{meta.title}</span>
              <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", pill.className)}>{pill.label}</span>
            </div>
            <p className="mt-0.5 break-words text-sm">
              {request.propertyId ? (
                <Link to={routes.properties.view(request.propertyId)} className="text-muted-foreground hover:text-foreground hover:underline">
                  {address || `Property #${request.propertyId}`}
                </Link>
              ) : request.action === "ADD" ? (
                <span className="text-muted-foreground">{address || "New property"}</span>
              ) : (
                <span className="text-muted-foreground">Property no longer exists</span>
              )}
            </p>
          </div>
          {pending && (
            <div className="flex shrink-0 gap-2">
              <Button
                size="sm"
                disabled={busy}
                onClick={() => (dues ? setDuesOpen(true) : approve.mutate({ force: false, overrideDues: false }))}
              >
                <Check className="mr-1 h-4 w-4" aria-hidden />
                Approve
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setRejectOpen(true)}>
                <X className="mr-1 h-4 w-4" aria-hidden />
                Reject
              </Button>
            </div>
          )}
        </div>

        {request.action === "UPDATE" && <EditComparison request={request} />}
        {request.action === "ADD" && pending && <AddDetails request={request} />}

        {skippedReason && pending && (
          <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
            Not applied by Approve all: {skippedReason}
          </p>
        )}
        {!pending && (
          <p className="mt-2 text-xs text-muted-foreground">
            {request.status === "APPROVED" ? "Approved" : "Rejected"}
            {request.decidedBy ? ` by ${request.decidedBy.name}` : ""} · {formatWhen(request.decidedAt)}
            {request.decisionNote ? ` · “${request.decisionNote}”` : ""}
          </p>
        )}
      </div>

      <RejectDialog
        open={rejectOpen}
        onOpenChange={setRejectOpen}
        onReject={(note) => reject.mutate(note)}
        pending={reject.isPending}
      />
      <ConflictDialog
        conflicts={conflicts}
        onClose={() => setConflicts(null)}
        onApproveAnyway={() => approve.mutate({ force: true, overrideDues })}
        onReject={() => {
          setConflicts(null);
          setRejectOpen(true);
        }}
        pending={busy}
      />
      <DuesDialog
        open={duesOpen}
        dues={dues}
        onClose={() => setDuesOpen(false)}
        onApproveAnyway={() => approve.mutate({ force: false, overrideDues: true })}
        pending={busy}
      />
    </li>
  );
}

/** "10 now − 2 removed + 5 added = 13 after review" as compact chips. */
function CountFormula({ counts }: { counts: ClientSubmission["counts"] }) {
  const chip = "rounded-md bg-muted px-2 py-0.5 tabular-nums";
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-sm">
      <span className={chip}>{counts.original} on file</span>
      {counts.archived > 0 && <span className={cn(chip, "text-rose-600 dark:text-rose-400")}>− {counts.archived} removed</span>}
      {counts.added > 0 && <span className={cn(chip, "text-emerald-600 dark:text-emerald-400")}>+ {counts.added} added</span>}
      {counts.restored > 0 && <span className={cn(chip, "text-violet-600 dark:text-violet-400")}>+ {counts.restored} added back</span>}
      <span className="text-muted-foreground">=</span>
      <span className={cn(chip, "bg-primary/10 font-semibold text-foreground")}>{counts.final} after review</span>
      {counts.edited > 0 && <span className="text-xs text-muted-foreground">· {counts.edited} edited</span>}
      {counts.confirmed > 0 && <span className="text-xs text-muted-foreground">· {counts.confirmed} confirmed</span>}
    </div>
  );
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join("");
}

function SubmissionCard({ submission }: { submission: ClientSubmission }) {
  const { toast } = useToast();
  const refresh = useRefreshAfterDecision();
  const [skipped, setSkipped] = useState<Map<number, string>>(new Map());
  const [duesOpen, setDuesOpen] = useState(false);
  const approveAll = useMutation({
    mutationFn: (overrideDues: boolean) => approveAllClientChanges(submission.id, { overrideDues }),
    onSuccess: async ({ approved, skipped: notApplied }) => {
      setDuesOpen(false);
      setSkipped(new Map(notApplied.map((s) => [s.requestId, s.message])));
      await refresh();
      toast({
        title: `✓ Approved ${approved} change${approved === 1 ? "" : "s"}`,
        description: notApplied.length
          ? `${notApplied.length} need a look: the property changed since the client asked. They are still waiting.`
          : undefined,
      });
    },
    onError: (error: Error) => {
      if (error instanceof ApiError && error.details?.code === OUTSTANDING_DUES) {
        // The balance appeared after this page loaded.
        setDuesOpen(true);
        void refresh();
        return;
      }
      toast({ variant: "destructive", title: "Couldn’t approve the list", description: error.message });
    },
  });

  const name = submission.client.clientName || `Client #${submission.clientId}`;
  const { counts } = submission;
  const total = submission.requests.length;
  const decided = total - counts.pending;
  // Waiting changes first, so the ones that need a decision are at the top.
  const requests = [...submission.requests].sort(
    (a, b) => Number(b.status === "PENDING") - Number(a.status === "PENDING") || a.id - b.id
  );

  return (
    <Card className="overflow-hidden shadow-none">
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
            {initials(name) || "?"}
          </span>
          <div className="min-w-0 space-y-2">
            <div>
              <Link to={routes.client.detail(submission.clientId)} className="break-words text-base font-semibold hover:underline">
                {name}
              </Link>
              {submission.client.clientNumber && (
                <span className="ml-1.5 text-sm text-muted-foreground">#{submission.client.clientNumber}</span>
              )}
              {submission.dues && (
                <span className="ml-2 align-middle">
                  <DuesFlag dues={submission.dues} clientId={submission.clientId} />
                </span>
              )}
              <p className="text-xs text-muted-foreground" title={formatWhen(submission.submittedAt)}>
                {submission.taxYear} list · sent {formatRelative(submission.submittedAt)}
                {submission.client.email ? ` · ${submission.client.email}` : ""}
              </p>
            </div>
            <CountFormula counts={counts} />
            {submission.clientNote && (
              <blockquote className="whitespace-pre-line break-words rounded-md border-l-4 border-primary/40 bg-muted/60 px-3 py-2 text-sm">
                <span className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Note from client
                </span>
                {submission.clientNote}
              </blockquote>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-col gap-2 sm:items-end">
          {counts.pending > 0 && submission.dues && (
            <Button size="sm" variant="outline" disabled={approveAll.isPending} onClick={() => setDuesOpen(true)}>
              <CheckCheck className="mr-1.5 h-4 w-4" aria-hidden />
              Approve all {counts.pending}
            </Button>
          )}
          {counts.pending > 0 && !submission.dues && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button size="sm" disabled={approveAll.isPending}>
                  <CheckCheck className="mr-1.5 h-4 w-4" aria-hidden />
                  Approve all {counts.pending}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Approve all {counts.pending} waiting changes?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Every waiting change on {name}’s list is written to their properties now. Adds create new
                    properties, removals archive them, and edits update only the fields the client changed. An edit to a
                    property that changed since the client asked is skipped and stays waiting for you.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={() => approveAll.mutate(false)}>Approve all</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
          <div className="w-full sm:w-40" aria-label={`${decided} of ${total} decided`}>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${total ? (decided / total) * 100 : 0}%` }} />
            </div>
            <p className="mt-1 text-xs text-muted-foreground sm:text-right">
              {decided} of {total} decided
            </p>
          </div>
        </div>
      </div>
      <ul className="divide-y divide-border border-t border-border">
        {requests.map((request) => (
          <RequestRow
            key={request.id}
            request={request}
            skippedReason={skipped.get(request.id)}
            dues={submission.dues}
          />
        ))}
      </ul>
      <DuesDialog
        open={duesOpen}
        dues={submission.dues}
        count={counts.pending}
        onClose={() => setDuesOpen(false)}
        onApproveAnyway={() => approveAll.mutate(true)}
        pending={approveAll.isPending}
      />
    </Card>
  );
}

function ActivityTile({ label, value, hint, tone }: { label: string; value: number; hint?: string; tone?: "danger" }) {
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-2xl font-semibold tabular-nums", tone === "danger" && value > 0 && "text-red-600 dark:text-red-400")}>
        {value.toLocaleString()}
      </p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Season progress: invited → logged in → started → submitted, the review queue, and who still owes. */
function PortalActivity() {
  const { data, isLoading, isError } = useQuery({
    queryKey: [...CLIENT_REQUESTS_QUERY_KEY, "activity"],
    queryFn: getClientPortalActivity,
  });
  if (isError) return null;
  if (isLoading || !data) return <Skeleton className="h-24 w-full rounded-lg" />;
  const a: ClientPortalActivity = data;
  // Out of all active clients: some are invited outside the dashboard, so "of invited" could pass 100%.
  const pct = (n: number) => (a.activeClients ? `${Math.round((n / a.activeClients) * 100)}% of active clients` : undefined);
  return (
    <section aria-labelledby="portal-activity-heading" className="space-y-2">
      <h2 id="portal-activity-heading" className="text-sm font-semibold text-muted-foreground">
        {a.taxYear} portal activity
      </h2>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
        <ActivityTile label="Invited" value={a.invited} hint={`of ${a.activeClients.toLocaleString()} active clients`} />
        <ActivityTile label="Logged in" value={a.loggedIn} hint={pct(a.loggedIn)} />
        <ActivityTile label="Opened the form" value={a.startedList} hint="saved at least one answer" />
        <ActivityTile label="Submitted list" value={a.submitted} hint={pct(a.submitted)} />
        <ActivityTile
          label="Pending requests"
          value={a.pendingRequests}
          hint={`across ${a.pendingLists} list${a.pendingLists === 1 ? "" : "s"}`}
        />
        <ActivityTile label="Approved requests" value={a.approvedRequests} />
        <ActivityTile
          label="Clients with unpaid balance"
          value={a.withDues}
          hint={`${a.withDuesSubmitted} of them submitted`}
          tone="danger"
        />
      </div>
    </section>
  );
}

const ClientRequestsPage = () => {
  const [status, setStatus] = useState<"open" | "all">("open");
  const { data, isLoading, isError } = useQuery({
    queryKey: [...CLIENT_REQUESTS_QUERY_KEY, status],
    queryFn: () => listClientSubmissions(status),
  });
  const waitingLists = data?.submissions.filter((s) => s.counts.pending > 0).length ?? 0;

  return (
    <div className="space-y-6 px-4 py-4 sm:px-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Client requests</h1>
          <p className="text-sm text-muted-foreground">
            {data && data.pendingCount > 0
              ? `${data.pendingCount} change${data.pendingCount === 1 ? "" : "s"} waiting${status === "open" ? ` across ${waitingLists} list${waitingLists === 1 ? "" : "s"}` : ""}. Nothing changes on a property until you approve it.`
              : "Property lists clients send from the portal. Nothing changes on a property until you approve it."}
          </p>
        </div>
        <div className="inline-flex rounded-lg border border-border p-0.5" role="group" aria-label="Show">
          {(["open", "all"] as const).map((value) => (
            <Button
              key={value}
              size="sm"
              variant={status === value ? "secondary" : "ghost"}
              onClick={() => setStatus(value)}
              aria-pressed={status === value}
            >
              {value === "open" ? "Waiting for review" : "All lists"}
            </Button>
          ))}
        </div>
      </div>

      <PortalActivity />

      {isLoading ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-48 w-full rounded-lg" />
          ))}
        </div>
      ) : isError ? (
        <p className="text-sm text-destructive" role="alert">
          Couldn’t load client requests. Please refresh the page.
        </p>
      ) : !data || data.submissions.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border p-12 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
            <Inbox className="h-6 w-6 text-muted-foreground" aria-hidden />
          </span>
          <p className="font-medium">{status === "open" ? "You’re all caught up" : "No lists yet"}</p>
          <p className="text-sm text-muted-foreground">
            {status === "open" ? "No client lists are waiting for review." : "No client has sent a list from the portal yet."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {data.submissions.map((submission) => (
            <SubmissionCard key={submission.id} submission={submission} />
          ))}
        </div>
      )}
    </div>
  );
};

export default ClientRequestsPage;
