import { useId, useState } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { AuditTrail, type AuditFilter } from "./AuditTrail";

/**
 * A record's change history, closed by default. The trail is only fetched once the section is opened,
 * so client and property pages don't load it on every visit.
 */
export function HistorySection({
  filter,
  description,
  showRecord = true,
  className,
}: {
  filter: AuditFilter;
  description?: string;
  showRecord?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const contentId = useId();

  return (
    <section className={cn("min-w-0 rounded-lg border border-border", className)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-2 rounded-lg px-4 py-3 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronRight
          className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")}
          aria-hidden
        />
        <span className="text-lg font-semibold">History</span>
        {description && <span className="hidden truncate text-sm text-muted-foreground sm:inline">· {description}</span>}
      </button>
      {open && (
        <div id={contentId} className="border-t border-border px-4 pb-4 pt-3">
          <AuditTrail filter={filter} compact showRecord={showRecord} />
        </div>
      )}
    </section>
  );
}
