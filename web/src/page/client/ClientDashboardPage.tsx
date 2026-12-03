import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Home, Plus, Send } from "lucide-react";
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
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  CLIENT_PORTAL_QUERY_KEY,
  CLIENT_PORTAL_QUERY_OPTIONS,
  addClientProperty,
  getClientMe,
  getClientProperties,
  startClientDraft,
  submitClientList,
  type ClientDraftSummary,
  type ClientPropertyList,
} from "@/api/clientPortal";
import { clientMeQueryKey } from "./ClientPortalLayout";
import ClientPropertyFormDialog from "./ClientPropertyFormDialog";
import ClientPropertyRow from "./ClientPropertyRow";
import ClientSubmissionHistory from "./ClientSubmissionHistory";
import { formatClientDate } from "./clientPropertyDisplay";
import { useClientListAction } from "./useClientListAction";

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
  if (draft.confirmed) lines.push(["Confirmed", String(draft.confirmed)]);
  lines.push(["Properties on your list after review", String(finalCount)]);
  return lines;
}

function ListStatusPanel({ data }: { data: ClientPropertyList }) {
  const { run, busy } = useClientListAction();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [justSubmitted, setJustSubmitted] = useState<string | null>(null);
  const changes = data.draft.totalChanges;

  if (!data.editable) {
    return (
      <Card className="border-border shadow-none">
        <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
            <div className="space-y-1">
              <p className="font-medium">
                {justSubmitted ?? "Your list was submitted"}
                {data.lastSubmittedAt && !justSubmitted ? ` on ${formatClientDate(data.lastSubmittedAt)}` : ""}.
              </p>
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
            className="shrink-0"
            onClick={() => run(startClientDraft).then(() => setJustSubmitted(null))}
          >
            Update my list
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-border shadow-none">
      <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <p className="font-medium">
            {changes > 0 ? `${plural(changes, "change")} ready to send` : "Review your list"}
          </p>
          <p className="text-sm text-muted-foreground">
            Confirm each property you want us to protest this year, fix any details that are wrong, remove ones
            you no longer own, and add any that are missing. Nothing changes on your account until our team
            approves it.
          </p>
        </div>
        <Button className="shrink-0" disabled={changes === 0 || busy} onClick={() => setConfirmOpen(true)}>
          <Send className="mr-2 h-4 w-4" aria-hidden />
          Submit Property List
        </Button>
      </CardContent>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Submit your {data.taxYear} property list?</AlertDialogTitle>
            <AlertDialogDescription>
              Our team will review each change. You can still send more changes later with Update my list.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <dl className="divide-y divide-border rounded-md border border-border text-sm">
            {summaryLines(data.draft, data.activeCount).map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-4 px-3 py-2">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-medium tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(event) => {
                event.preventDefault();
                run(async () => {
                  const result = await submitClientList();
                  setJustSubmitted(result.message.replace(/\.$/, ""));
                }, "Property list submitted").then(() => setConfirmOpen(false));
              }}
            >
              Submit
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

export default function ClientDashboardPage() {
  const { submit } = useClientListAction();
  const [adding, setAdding] = useState(false);
  const { data: me } = useQuery({
    queryKey: clientMeQueryKey,
    queryFn: getClientMe,
    ...CLIENT_PORTAL_QUERY_OPTIONS,
  });
  const { data, isLoading, isError } = useQuery({
    queryKey: clientPropertiesQueryKey,
    queryFn: getClientProperties,
    ...CLIENT_PORTAL_QUERY_OPTIONS,
  });
  const taxYear = data?.taxYear ?? 2027;

  return (
    <div className="space-y-8">
      <section>
        <p className="text-sm text-muted-foreground">Welcome</p>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          {me?.clientName || "Your account"}
        </h1>
      </section>

      <Card className="border-border shadow-none">
        <CardContent className="flex flex-wrap items-end justify-between gap-4 p-6">
          <div>
            <p className="text-sm text-muted-foreground">Tax year</p>
            <p className="text-3xl font-semibold tabular-nums">{taxYear}</p>
          </div>
          <div className="text-right">
            <p className="text-sm text-muted-foreground">Properties on your list</p>
            {isLoading ? (
              <Skeleton className="ml-auto mt-1 h-9 w-12" />
            ) : (
              <p className="text-3xl font-semibold tabular-nums">{data?.activeCount ?? "—"}</p>
            )}
          </div>
        </CardContent>
      </Card>

      {data && <ListStatusPanel data={data} />}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Your {taxYear} property list</h2>
          {data?.editable && (
            <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
              <Plus className="mr-1.5 h-4 w-4" aria-hidden />
              Add property
            </Button>
          )}
        </div>

        {isLoading ? (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-[72px] w-full rounded-lg" />
            ))}
          </div>
        ) : isError ? (
          <p className="text-sm text-destructive" role="alert">
            We couldn’t load your properties. Please refresh the page.
          </p>
        ) : !data || data.properties.length === 0 ? (
          <Card className="border-dashed shadow-none">
            <CardContent className="flex flex-col items-center gap-2 p-8 text-center">
              <Home className="h-8 w-8 text-muted-foreground" aria-hidden />
              <p className="text-sm text-muted-foreground">No properties are on your {taxYear} list yet.</p>
            </CardContent>
          </Card>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {data.properties.map((item) => (
              <ClientPropertyRow
                key={item.id ?? `new-${item.pendingAdd?.requestId}`}
                item={item}
                editable={data.editable}
              />
            ))}
          </ul>
        )}
      </section>

      {data && data.archived.length > 0 && (
        <section className="space-y-3">
          <div>
            <h2 className="text-lg font-semibold">Removed properties</h2>
            <p className="text-sm text-muted-foreground">
              Not on your {taxYear} list. Add one back if we should protest it this year.
            </p>
          </div>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {data.archived.map((item) => (
              <ClientPropertyRow key={item.id ?? "archived"} item={item} editable={data.editable} />
            ))}
          </ul>
        </section>
      )}

      <ClientSubmissionHistory />

      <ClientPropertyFormDialog
        open={adding}
        onOpenChange={setAdding}
        title="Add a property"
        description="Tell us about a property that’s missing from your list. Our team reviews it before adding it to your account."
        submitLabel="Add to my list"
        onSubmit={(fields) => submit(() => addClientProperty(fields), "Property added to your list")}
      />
    </div>
  );
}
