import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  CLIENT_PORTAL_QUERY_KEY,
  CLIENT_PORTAL_QUERY_OPTIONS,
  getClientSubmissions,
  type ClientSubmissionChange,
} from "@/api/clientPortal";
import { BADGE_CONFIRMED, BADGE_REJECTED, dash, formatClientDate } from "./clientPropertyDisplay";

const ACTION_LABEL: Record<ClientSubmissionChange["action"], string> = {
  ADD: "Add",
  UPDATE: "Edit details of",
  ARCHIVE: "Remove",
  RESTORE: "Add back",
  CONFIRM: "Keep",
};

const STATUS: Record<
  ClientSubmissionChange["status"],
  { label: string; variant: "default" | "secondary" | "outline"; className?: string }
> = {
  PENDING: { label: "In review", variant: "outline" },
  APPROVED: { label: "Approved", variant: "secondary", className: BADGE_CONFIRMED },
  REJECTED: { label: "Not approved", variant: "outline", className: BADGE_REJECTED },
};

/** What the client sent and what our team decided, newest list first. Hidden until they first submit. */
export default function ClientSubmissionHistory() {
  const { data } = useQuery({
    queryKey: [...CLIENT_PORTAL_QUERY_KEY, "submissions"],
    queryFn: getClientSubmissions,
    ...CLIENT_PORTAL_QUERY_OPTIONS,
  });
  if (!data || data.length === 0) return null;

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Your updates</h2>
      <div className="space-y-4">
        {data.map((submission) => (
          <div key={submission.submissionId} className="rounded-lg border border-border">
            <p className="border-b border-border px-4 py-2.5 text-sm text-muted-foreground">
              Sent {formatClientDate(submission.submittedAt)}
            </p>
            {submission.clientNote && (
              <p className="whitespace-pre-line break-words border-b border-border bg-muted/50 px-4 py-2.5 text-sm">
                <span className="text-muted-foreground">Your note: </span>
                {submission.clientNote}
              </p>
            )}
            <ul className="divide-y divide-border">
              {submission.changes.map((change) => (
                <li key={change.requestId} className="flex flex-col gap-1.5 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="break-words text-sm">
                      <span className="text-muted-foreground">{ACTION_LABEL[change.action]} </span>
                      <span className="font-medium">{dash(change.propertyAddress)}</span>
                    </p>
                    {change.decisionNote && (
                      <p className="mt-1 break-words text-sm text-muted-foreground">
                        Note from our team: {change.decisionNote}
                      </p>
                    )}
                  </div>
                  <Badge
                    variant={STATUS[change.status].variant}
                    className={cn("w-fit shrink-0", STATUS[change.status].className)}
                  >
                    {STATUS[change.status].label}
                  </Badge>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
