import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, CheckCheck, Home, Phone, Plus, Send } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { SITE_CONTACT } from "@/components/landing/content";
import {
  CLIENT_PORTAL_QUERY_KEY,
  CLIENT_PORTAL_QUERY_OPTIONS,
  addClientProperty,
  confirmAllClientProperties,
  getClientMe,
  getClientProperties,
  startClientDraft,
  submitClientList,
  type ClientDraftSummary,
  type ClientPropertyList,
  type ClientPropertyListItem,
} from "@/api/clientPortal";
import { ClientBalanceCard, ClientBalanceNotice, money } from "./ClientBalanceDue";
import { clientMeQueryKey } from "./ClientPortalLayout";
import ClientPropertyFormDialog from "./ClientPropertyFormDialog";
import ClientPropertyRow from "./ClientPropertyRow";
import { ClientHelpLine } from "./ClientSiteChrome";
import ClientSubmissionHistory from "./ClientSubmissionHistory";
import { addressCollator, formatClientDate, rowState } from "./clientPropertyDisplay";
import { useAnyListActionBusy, useClientListAction } from "./useClientListAction";

export const clientPropertiesQueryKey = [...CLIENT_PORTAL_QUERY_KEY, "properties"] as const;

function plural(count: number, one: string, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}

/** The lines of the "before you submit" summary; zero counts are left out. */
function summaryLines(draft: ClientDraftSummary, finalCount: number): [string, string][] {
  const lines: [string, string][] = [["Properties on your account now", String(draft.originalActiveCount)]];
  if (draft.added) lines.push(["Added", `+${draft.added}`]);
  if (draft.archived) lines.push(["Removed", `−${draft.archived}`]);
  if (draft.restored) lines.push(["Added back", `+${draft.restored}`]);
  if (draft.edited) lines.push(["Edited", String(draft.edited)]);
  if (draft.confirmed) lines.push(["Kept", String(draft.confirmed)]);
  lines.push(["Properties on your list after review", String(finalCount)]);
  return lines;
}

const byAddress = (a: ClientPropertyListItem, b: ClientPropertyListItem) =>
  addressCollator.compare(a.propertyAddress ?? "", b.propertyAddress ?? "");

type ReviewCounts = ReturnType<typeof reviewCounts>;

/** Progress over the properties already on the account: each one is either kept or removed. */
function reviewCounts(data: ClientPropertyList) {
  const states = [...data.properties, ...data.archived].map(rowState);
  const confirmed = states.filter((s) => s === "confirmed").length;
  const removing = states.filter((s) => s === "removing").length;
  const toReview = states.filter((s) => s === "toReview").length;
  const added = states.filter((s) => s === "new" || s === "addingBack").length;
  return { confirmed, removing, toReview, added, reviewed: confirmed + removing, total: confirmed + removing + toReview };
}

function WelcomeBanner({
  name,
  data,
  counts,
}: {
  name: string | undefined;
  data: ClientPropertyList | undefined;
  counts: ReviewCounts | null;
}) {
  const percent = counts && counts.total > 0 ? Math.round((counts.reviewed / counts.total) * 100) : 0;

  return (
    <section className="overflow-hidden rounded-2xl bg-site-navy px-5 py-6 text-white sm:px-8 sm:py-9">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-site-gold">
        {data ? `${data.taxYear} property review` : "Property review"}
      </p>
      <h1 className="mt-2 font-serif text-2xl font-semibold tracking-tight text-white sm:text-4xl">
        {name ? `Welcome, ${name}` : "Welcome"}
      </h1>
      <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-white/80 sm:mt-3 sm:text-base">
        These are the properties we plan to protest for you {data ? `in ${data.taxYear}` : "this year"}. Keep the ones you still own, remove the rest,
        and add anything that’s missing.
      </p>
      {data && !data.editable ? (
        <p className="mt-5 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm font-semibold">
          <CheckCircle2 className="h-4 w-4 text-site-gold" aria-hidden />
          List sent{data.lastSubmittedAt ? ` on ${formatClientDate(data.lastSubmittedAt)}` : ""}
        </p>
      ) : counts && counts.total > 0 ? (
        <div className="mt-5 max-w-md sm:mt-6">
          <div className="flex items-baseline justify-between text-sm">
            <span className="font-semibold">
              {counts.reviewed} of {counts.total} reviewed
            </span>
            <span className="text-white/70 tabular-nums">{percent}%</span>
          </div>
          <div
            className="mt-2 h-2.5 overflow-hidden rounded-full bg-white/15"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={counts.total}
            aria-valuenow={counts.reviewed}
            aria-label="Properties reviewed"
          >
            <div className="h-full rounded-full bg-site-gold transition-[width]" style={{ width: `${percent}%` }} />
          </div>
        </div>
      ) : null}
    </section>
  );
}

function SubmitDialog({
  data,
  open,
  onOpenChange,
  onSubmitted,
}: {
  data: ClientPropertyList;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the server's confirmation once this dialog has fully closed. */
  onSubmitted: (message: string) => void;
}) {
  const { run, busy } = useClientListAction();
  const [note, setNote] = useState("");
  // Set on a successful submit and handed over only after the close finishes: opening the confirmation while this
  // dialog is still closing makes the two modals fight over focus and body pointer-events, freezing the page.
  const submittedMessage = useRef<string | null>(null);
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          const message = submittedMessage.current;
          if (message === null) return;
          submittedMessage.current = null;
          // The Submit button that would take focus back is gone (the list is locked now).
          event.preventDefault();
          onSubmitted(message);
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Submit your {data.taxYear} property list?</AlertDialogTitle>
          <AlertDialogDescription>
            Our team will review each change. You can still send more changes later with Update my list.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {data.dues.totalDue > 0 && (
          <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            You have an outstanding balance of {money(data.dues.totalDue)}. You can still submit; we’ll
            proceed with your property tax protest once it has been paid and verified.
          </p>
        )}
        <dl className="divide-y divide-border rounded-md border border-border text-sm">
          {summaryLines(data.draft, data.activeCount).map(([label, value]) => (
            <div key={label} className="flex items-center justify-between gap-4 px-3 py-2">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-medium tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="space-y-1.5">
          <Label htmlFor="client-note">
            Note to our team <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <textarea
            id="client-note"
            rows={4}
            maxLength={data.clientNoteMaxLength}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Anything we should know, such as a new mailing address or a question."
            aria-describedby="client-note-hint"
            className="w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-base placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 sm:text-sm"
            disabled={busy}
          />
          <p id="client-note-hint" className="text-xs text-muted-foreground">
            Our team reads this when they review your list.
          </p>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Keep reviewing</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            onClick={(event) => {
              event.preventDefault();
              run(async () => {
                const result = await submitClientList(note);
                submittedMessage.current = result.message;
                onOpenChange(false);
                setNote("");
              });
            }}
          >
            Submit
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Shown once the list is in: reassures the client that nothing more is needed from them. */
function SubmittedDialog({ message, onClose }: { message: string | null; onClose: () => void }) {
  return (
    <AlertDialog open={message !== null} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 sm:mx-0">
            <CheckCircle2 className="h-6 w-6 text-emerald-600" aria-hidden />
          </div>
          <AlertDialogTitle>Thank you for submitting your property details!</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 text-sm text-muted-foreground">
              <p>{message}</p>
              <p>
                Any updates regarding your property confirmation or tax protest process will be communicated through
                your Client Portal.
              </p>
              <p>We appreciate your continued trust in Lone Star Property Tax!</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction>Close</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const SUBMIT_BUTTON = "rounded-full bg-site-gold font-bold text-site-navy hover:bg-site-gold-hover";

/**
 * Phones only: progress and Submit stuck to the bottom of the screen while the list scrolls, so the client never
 * hunts for it. Sticky, not fixed, so it comes to rest above the footer instead of covering it.
 */
function MobileSubmitBar({
  data,
  counts,
  onSubmit,
}: {
  data: ClientPropertyList;
  counts: ReviewCounts;
  onSubmit: () => void;
}) {
  const saving = useAnyListActionBusy();
  const changes = data.draft.totalChanges;
  return (
    <div className="sticky bottom-0 z-30 -mx-4 border-t border-site-line bg-white/95 px-4 py-3 backdrop-blur lg:hidden">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
        <p className="min-w-0 text-sm">
          <span className="font-semibold text-site-navy">
            {counts.reviewed} of {counts.total} reviewed
          </span>
          {changes === 0 && (
            <span className="block text-xs text-muted-foreground">Keep, remove or add a property</span>
          )}
        </p>
        <Button className={`h-11 shrink-0 px-5 ${SUBMIT_BUTTON}`} disabled={changes === 0 || saving} onClick={onSubmit}>
          <Send className="mr-2 h-4 w-4" aria-hidden />
          Submit
        </Button>
      </div>
    </div>
  );
}

/** Counts, the Submit button (or the submitted state), and how to reach the office. */
function ReviewPanel({
  data,
  counts,
  onSubmit,
}: {
  data: ClientPropertyList;
  counts: ReviewCounts;
  onSubmit: () => void;
}) {
  const { run } = useClientListAction();
  const busy = useAnyListActionBusy();
  const changes = data.draft.totalChanges;

  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      {data.editable ? (
        <>
          <h2 className="text-lg font-semibold text-site-navy">Your review</h2>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            {[
              ["To review", counts.toReview],
              ["Kept", counts.confirmed],
              ["Removing", counts.removing],
              ["Adding", counts.added],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl bg-muted px-3 py-2.5">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="text-xl font-semibold tabular-nums text-site-navy">{value}</dd>
              </div>
            ))}
          </dl>
          <Button
            // Phones use the sticky bar's Submit instead.
            className={`mt-5 hidden h-12 w-full text-base lg:inline-flex ${SUBMIT_BUTTON}`}
            disabled={changes === 0 || busy}
            onClick={onSubmit}
          >
            <Send className="mr-2 h-4 w-4" aria-hidden />
            Submit my list
          </Button>
          <p className="mt-2 hidden text-center text-xs text-muted-foreground lg:block">
            {changes === 0
              ? "Keep, remove or add a property first."
              : counts.toReview > 0
                ? `${plural(counts.toReview, "property", "properties")} not reviewed yet. You can still submit.`
                : "Nothing changes on your account until our team approves it."}
          </p>
        </>
      ) : (
        <>
          <div className="flex gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden />
            <div className="space-y-1">
              <h2 className="text-lg font-semibold text-site-navy">Your list was sent</h2>
              <p className="text-sm text-muted-foreground">
                {data.awaitingReviewCount > 0
                  ? `Our team is reviewing ${plural(data.awaitingReviewCount, "change")}. Your account updates once each one is approved.`
                  : "Our team has reviewed every change."}
              </p>
            </div>
          </div>
          <Button
            variant="outline"
            disabled={busy}
            className="mt-4 h-11 w-full rounded-full"
            onClick={() => run(startClientDraft)}
          >
            Update my list
          </Button>
        </>
      )}

      <div className="mt-5 border-t border-border pt-4 text-sm">
        <p className="font-semibold text-site-navy">Questions?</p>
        <a
          href={SITE_CONTACT.phoneHref}
          className="mt-1 inline-flex items-center gap-2 font-semibold text-site-navy underline-offset-4 hover:underline"
        >
          <Phone className="h-4 w-4 text-site-gold-ink" aria-hidden />
          {SITE_CONTACT.phone}
        </a>
        <p className="mt-0.5 text-muted-foreground">{SITE_CONTACT.hours}</p>
      </div>
    </div>
  );
}

export default function ClientDashboardPage() {
  const { run, submit, busy } = useClientListAction();
  const { toast } = useToast();
  const [adding, setAdding] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);
  const { data: me } = useQuery({
    queryKey: clientMeQueryKey,
    queryFn: getClientMe,
    ...CLIENT_PORTAL_QUERY_OPTIONS,
  });
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: clientPropertiesQueryKey,
    queryFn: getClientProperties,
    ...CLIENT_PORTAL_QUERY_OPTIONS,
  });
  const counts = useMemo(() => (data ? reviewCounts(data) : null), [data]);
  const toReview = counts?.toReview ?? 0;
  const sorted = useMemo(
    () => data && { properties: [...data.properties].sort(byAddress), archived: [...data.archived].sort(byAddress) },
    [data]
  );
  const rowProps = data ? { editable: data.editable, canEditDetails: data.canEditDetails } : null;

  return (
    <div className="space-y-6">
      <WelcomeBanner name={me?.clientName ?? undefined} data={data} counts={counts} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="min-w-0 space-y-8">
          {data && <ClientBalanceCard dues={data.dues} taxYear={data.taxYear} />}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-semibold text-site-navy">
                Your properties{data ? <span className="text-muted-foreground"> ({data.properties.length})</span> : null}
              </h2>
              {data?.editable && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" className="h-10 rounded-full px-4" onClick={() => setAdding(true)}>
                    <Plus className="mr-1.5 h-4 w-4" aria-hidden />
                    Add property
                  </Button>
                  {toReview > 1 && (
                    <Button
                      className="h-10 rounded-full px-4"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          const { confirmed } = await confirmAllClientProperties();
                          toast({ title: `${plural(confirmed, "property", "properties")} kept` });
                        })
                      }
                    >
                      <CheckCheck className="mr-1.5 h-4 w-4" aria-hidden />
                      Keep all {toReview}
                    </Button>
                  )}
                </div>
              )}
            </div>

            {isLoading ? (
              <div className="space-y-2">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-[76px] w-full rounded-xl" />
                ))}
              </div>
            ) : isError ? (
              <div className="space-y-3 rounded-xl border border-border bg-card p-5" role="alert">
                <p className="text-sm text-destructive">We couldn’t load your properties.</p>
                <Button variant="outline" className="rounded-full" onClick={() => refetch()}>
                  Try again
                </Button>
                <ClientHelpLine className="text-sm text-muted-foreground" />
              </div>
            ) : !data || data.properties.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-card p-10 text-center">
                <Home className="h-8 w-8 text-muted-foreground" aria-hidden />
                <p className="text-sm text-muted-foreground">
                  No properties are on your {data ? `${data.taxYear} ` : ""}list yet.
                </p>
                {data?.editable && (
                  <Button className="rounded-full" onClick={() => setAdding(true)}>
                    <Plus className="mr-1.5 h-4 w-4" aria-hidden />
                    Add your first property
                  </Button>
                )}
              </div>
            ) : (
              <ul className="space-y-2">
                {sorted!.properties.map((item) => (
                  <ClientPropertyRow key={item.id ?? `new-${item.pendingAdd?.requestId}`} item={item} {...rowProps!} />
                ))}
              </ul>
            )}
          </section>

          {data && data.archived.length > 0 && (
            <section className="space-y-3">
              <div>
                <h2 className="text-xl font-semibold text-site-navy">Removed from your list</h2>
                <p className="text-sm text-muted-foreground">
                  We won’t protest these in {data.taxYear}. Add one back if you still own it.
                </p>
              </div>
              <ul className="space-y-2">
                {sorted!.archived.map((item) => (
                  <ClientPropertyRow key={item.id ?? "archived"} item={item} {...rowProps!} />
                ))}
              </ul>
            </section>
          )}

          <ClientSubmissionHistory />
        </div>

        {data && (
          <aside className="lg:sticky lg:top-24">
            <ReviewPanel data={data} counts={counts!} onSubmit={() => setSubmitOpen(true)} />
          </aside>
        )}
      </div>

      {data?.editable && <MobileSubmitBar data={data} counts={counts!} onSubmit={() => setSubmitOpen(true)} />}
      {data && (
        <SubmitDialog
          data={data}
          open={submitOpen}
          onOpenChange={setSubmitOpen}
          onSubmitted={setSubmittedMessage}
        />
      )}
      <SubmittedDialog message={submittedMessage} onClose={() => setSubmittedMessage(null)} />
      {data && <ClientBalanceNotice dues={data.dues} taxYear={data.taxYear} />}

      <ClientPropertyFormDialog
        open={adding}
        onOpenChange={setAdding}
        title="Add a property"
        submitLabel="Add to my list"
        onSubmit={(fields) => submit(() => addClientProperty(fields), "Property added to your list")}
      />
    </div>
  );
}
