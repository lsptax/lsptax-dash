import { useState, type ElementType } from "react";
import { Link } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, History, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { listAuditLog, type AuditEntry, type AuditLogParams } from "@/api/clientChanges";
import { routes } from "@/routes/ROUTES";
import { cn } from "@/lib/utils";
import { dayKey, dayLabel, formatTime, sourceLabel } from "./historyFormat";

export const AUDIT_LOG_QUERY_KEY = ["audit-log"] as const;

const FIELD_LABELS: Record<string, string> = {
  propertyAddress: "Property address",
  propertyName: "Property name",
  accountNumber: "Account number",
  cadCounty: "County",
  cadCity: "City",
  cadZipCode: "CAD zip",
  cadMailingAddress: "CAD mailing address",
  propertyType: "Property type",
  isArchived: "Archived",
  archivedWithClient: "Archived with client",
  clientName: "Client name",
  clientNumber: "Client #",
  phoneNumber: "Phone",
  billingEmail: "Billing email",
  mailingAddressCityTxZip: "Mailing city / zip",
  nameOnCad: "Name on CAD",
  contingencyFee: "Contingency fee",
  flatFee: "Flat fee",
  bppFee: "BPP fee",
  consultantId: "Consultant (user id)",
  isPaid: "Paid",
  amountPaid: "Amount paid",
  invoiceAmount: "Invoice amount",
  lifecyclePhase: "Protest phase",
  lifecycleStep: "Protest step",
  lifecycleNotes: "Protest notes",
  lifecycleHistory: "Protest history log",
  lifecycleCompletedAt: "Protest updated at",
};

// Bookkeeping columns that say nothing a reader needs on a create or delete.
const HIDDEN_SNAPSHOT_FIELDS = new Set(["id", "createdAt", "updatedAt"]);
const LONG_TEXT = 140;

function auditFieldLabel(field: string) {
  if (FIELD_LABELS[field]) return FIELD_LABELS[field];
  const words = field.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function shortValue(value: unknown): string {
  if (value == null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return `${value.length} entr${value.length === 1 ? "y" : "ies"}`;
  if (typeof value === "object") return "Details";
  return String(value);
}

/** A value from a row snapshot. Lists, objects and long text start collapsed. */
function AuditValue({ value, tone }: { value: unknown; tone?: "old" | "new" }) {
  const [open, setOpen] = useState(false);
  const isStructured = value != null && typeof value === "object";
  const text = isStructured ? JSON.stringify(value, null, 2) : shortValue(value);
  const expandable = isStructured || text.length > LONG_TEXT;
  const toneClass =
    tone === "old"
      ? "bg-rose-500/10 text-rose-700 line-through decoration-rose-500/40 dark:text-rose-300"
      : tone === "new"
        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
        : "";

  if (!expandable) {
    return <span className={cn("rounded px-1.5 py-0.5 break-words", toneClass)}>{text}</span>;
  }
  return (
    <span className="inline-flex min-w-0 max-w-full flex-col items-start gap-1">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-left hover:underline", toneClass)}
      >
        {open ? <ChevronDown className="h-3 w-3 shrink-0" aria-hidden /> : <ChevronRight className="h-3 w-3 shrink-0" aria-hidden />}
        {isStructured ? shortValue(value) : `${text.slice(0, LONG_TEXT)}…`}
      </button>
      {open && (
        <pre className="max-h-64 max-w-full overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-2 text-xs">
          {text}
        </pre>
      )}
    </span>
  );
}

const OPERATION_META: Record<AuditEntry["operation"], { verb: string; icon: ElementType; tone: string }> = {
  INSERT: { verb: "created", icon: Plus, tone: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" },
  UPDATE: { verb: "changed", icon: Pencil, tone: "bg-sky-500/15 text-sky-600 dark:text-sky-400" },
  DELETE: { verb: "deleted", icon: Trash2, tone: "bg-rose-500/15 text-rose-600 dark:text-rose-400" },
};

const TABLE_LABEL: Record<AuditEntry["table"], string> = {
  client: "client",
  property: "property",
  invoice: "invoice",
};

const ACTOR_PILL: Record<AuditEntry["actorType"], string> = {
  STAFF: "Staff",
  CLIENT: "Client",
  SYSTEM: "System",
};

function recordHref(entry: AuditEntry): string | null {
  if (entry.operation === "DELETE") return null;
  if (entry.table === "client") return routes.client.detail(entry.recordId);
  if (entry.table === "property") return routes.properties.view(entry.recordId);
  const propertyId = (entry.newData ?? entry.oldData)?.propertyId;
  return propertyId != null ? routes.properties.view(String(propertyId)) : null;
}

function ChangeDiff({ entry }: { entry: AuditEntry }) {
  return (
    <dl className="mt-2 space-y-1.5 text-sm">
      {entry.changedFields.map((field) => (
        <div key={field} className="grid gap-x-3 gap-y-0.5 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]">
          <dt className="text-muted-foreground">{auditFieldLabel(field)}</dt>
          <dd className="flex min-w-0 flex-wrap items-start gap-1.5">
            <AuditValue value={entry.oldData?.[field]} tone="old" />
            <span className="text-muted-foreground" aria-label="changed to">
              →
            </span>
            <AuditValue value={entry.newData?.[field]} tone="new" />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function SnapshotFields({ entry }: { entry: AuditEntry }) {
  const [open, setOpen] = useState(false);
  const data = (entry.operation === "DELETE" ? entry.oldData : entry.newData) ?? {};
  const fields = Object.entries(data).filter(
    ([key, value]) =>
      !HIDDEN_SNAPSHOT_FIELDS.has(key) && value != null && value !== "" && !(Array.isArray(value) && value.length === 0)
  );
  if (fields.length === 0) return null;
  return (
    <div className="mt-1.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        aria-expanded={open}
      >
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        {open ? "Hide" : "Show"} {fields.length} field{fields.length === 1 ? "" : "s"}
        {entry.operation === "DELETE" ? " it had" : ""}
      </button>
      {open && (
        <dl className="mt-2 space-y-1 rounded-md border border-border p-2 text-sm">
          {fields.map(([key, value]) => (
            <div key={key} className="grid gap-x-3 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]">
              <dt className="text-muted-foreground">{auditFieldLabel(key)}</dt>
              <dd className="min-w-0">
                <AuditValue value={value} />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function AuditEntryItem({ entry, showRecord = true }: { entry: AuditEntry; showRecord?: boolean }) {
  const meta = OPERATION_META[entry.operation];
  const Icon = meta.icon;
  const href = recordHref(entry);
  const label = entry.recordLabel || `${TABLE_LABEL[entry.table]} #${entry.recordId}`;
  const source = sourceLabel(entry.source);
  // Archiving or restoring on its own reads better as its own verb than "changed archived".
  const archiveOnly =
    entry.operation === "UPDATE" && entry.changedFields.every((f) => f === "isArchived" || f === "archivedWithClient");
  const verb = archiveOnly ? (entry.newData?.isArchived ? "archived" : "restored") : meta.verb;
  const fieldsSummary =
    !archiveOnly && entry.operation === "UPDATE" && entry.changedFields.length <= 2
      ? entry.changedFields.map(auditFieldLabel).join(" and ").toLowerCase()
      : null;

  return (
    <li className="relative flex gap-3 py-3 pl-1 pr-3">
      <span className={cn("relative z-10 mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ring-4 ring-background", meta.tone)}>
        <Icon className="h-3.5 w-3.5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
          <p className="min-w-0 break-words text-sm">
            <span className="font-medium">{entry.actorName}</span>{" "}
            <span className="text-muted-foreground">
              {verb}
              {fieldsSummary ? ` ${fieldsSummary}` : entry.operation === "UPDATE" && !archiveOnly ? ` ${entry.changedFields.length} fields` : ""}
              {showRecord
                ? `${entry.operation === "UPDATE" && !archiveOnly ? " on" : ""} ${TABLE_LABEL[entry.table]} `
                : entry.operation === "UPDATE" && !archiveOnly
                  ? ""
                  : ` this ${TABLE_LABEL[entry.table]}`}
            </span>
            {showRecord &&
              (href ? (
                <Link to={href} className="font-medium hover:underline">
                  {label}
                </Link>
              ) : (
                <span className="font-medium">{label}</span>
              ))}
          </p>
          <time
            dateTime={entry.createdAt}
            title={new Date(entry.createdAt).toLocaleString()}
            className="shrink-0 text-xs tabular-nums text-muted-foreground"
          >
            {formatTime(entry.createdAt)}
          </time>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span className="rounded-full border border-border px-2 py-0.5">{ACTOR_PILL[entry.actorType]}</span>
          {source && (
            <span className="rounded-full bg-muted px-2 py-0.5" title={entry.source ?? undefined}>
              {source}
            </span>
          )}
          {showRecord && entry.clientName && entry.table !== "client" && entry.clientId && (
            <Link to={routes.client.detail(entry.clientId)} className="hover:text-foreground hover:underline">
              {entry.clientName}
            </Link>
          )}
        </div>
        {entry.operation === "UPDATE" ? <ChangeDiff entry={entry} /> : <SnapshotFields entry={entry} />}
      </div>
    </li>
  );
}

/** Entries grouped under day headings, with a line joining each day's changes. */
function Timeline({ entries, showRecord }: { entries: AuditEntry[]; showRecord: boolean }) {
  const groups: { key: string; label: string; entries: AuditEntry[] }[] = [];
  for (const entry of entries) {
    const key = dayKey(entry.createdAt);
    const last = groups[groups.length - 1];
    if (last?.key === key) last.entries.push(entry);
    else groups.push({ key, label: dayLabel(entry.createdAt), entries: [entry] });
  }
  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <section key={group.key}>
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{group.label}</h3>
            <ul className="relative before:absolute before:bottom-4 before:left-[1.1rem] before:top-4 before:w-px before:bg-border">
              {group.entries.map((entry) => (
                <AuditEntryItem key={entry.id} entry={entry} showRecord={showRecord} />
              ))}
            </ul>
        </section>
      ))}
    </div>
  );
}

export type AuditFilter = Omit<AuditLogParams, "page" | "pageSize">;

/**
 * Who changed what, newest first, as a timeline grouped by day. Compact mode shows a short list with
 * "Show more" and a link to the full History page with the same filter; full mode pages through everything.
 */
export function AuditTrail({
  filter,
  pageSize = 10,
  compact = false,
  showRecord = true,
  emptyText = "No changes recorded yet.",
  className,
}: {
  filter: AuditFilter;
  pageSize?: number;
  compact?: boolean;
  showRecord?: boolean;
  emptyText?: string;
  className?: string;
}) {
  const [page, setPage] = useState(1);
  const [compactSize, setCompactSize] = useState(pageSize);
  const size = compact ? compactSize : pageSize;
  const currentPage = compact ? 1 : page;

  const { data, isLoading, isError, isFetching } = useQuery({
    queryKey: [...AUDIT_LOG_QUERY_KEY, filter, currentPage, size],
    queryFn: () => listAuditLog({ ...filter, page: currentPage, pageSize: size }),
    placeholderData: keepPreviousData,
  });

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className={className}>
      {isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex gap-3">
              <Skeleton className="h-7 w-7 rounded-full" />
              <Skeleton className="h-12 flex-1 rounded-md" />
            </div>
          ))}
        </div>
      ) : isError ? (
        <p className="text-sm text-destructive" role="alert">
          Couldn’t load the history.
        </p>
      ) : !data || data.entries.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          <History className="h-6 w-6" aria-hidden />
          {emptyText}
        </div>
      ) : (
        <>
          <div className={cn("transition-opacity", isFetching && "opacity-60")}>
            <Timeline entries={data.entries} showRecord={showRecord} />
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-sm text-muted-foreground">
            {compact ? (
              <>
                <span>
                  Showing {data.entries.length} of {data.total}
                </span>
                <div className="flex flex-wrap gap-2">
                  {data.total > data.entries.length && (
                    <Button variant="outline" size="sm" onClick={() => setCompactSize((n) => n + pageSize)}>
                      Show more
                    </Button>
                  )}
                  <Button asChild variant="ghost" size="sm">
                    <Link to={routes.history(filter)}>Open full history</Link>
                  </Button>
                </div>
              </>
            ) : (
              <>
                <span>
                  {data.total.toLocaleString()} change{data.total === 1 ? "" : "s"} · page {data.page} of {totalPages}
                </span>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
