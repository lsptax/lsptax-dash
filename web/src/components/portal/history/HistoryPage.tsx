import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { AuditActorType, AuditOperation, AuditTable } from "@/api/clientChanges";
import { AuditTrail } from "./AuditTrail";

const TABLES: AuditTable[] = ["client", "property", "invoice"];
const ACTORS: AuditActorType[] = ["STAFF", "CLIENT", "SYSTEM"];
const OPERATIONS: AuditOperation[] = ["INSERT", "UPDATE", "DELETE"];

function pick<T extends string>(value: string | null, allowed: T[]): T | undefined {
  return allowed.find((option) => option === value);
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A yyyy-mm-dd from the URL as the start or end of that day in local time, for the API's from/to. */
function dayBoundary(value: string | null, end: boolean) {
  if (!value || !DATE.test(value)) return undefined;
  const date = new Date(`${value}T${end ? "23:59:59.999" : "00:00:00"}`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function positiveId(value: string | null) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : undefined;
}

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string | undefined;
  options: [string, string][];
  onChange: (value: string) => void;
}) {
  return (
    <Select value={value ?? "all"} onValueChange={onChange}>
      <SelectTrigger className="w-full sm:w-44" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map(([optionValue, optionLabel]) => (
          <SelectItem key={optionValue} value={optionValue}>
            {optionLabel}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Every recorded change to clients, properties and invoices. Filters live in the URL so links can share them. */
const HistoryPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const table = pick(searchParams.get("table"), TABLES);
  const filter = {
    table,
    recordId: table ? positiveId(searchParams.get("recordId")) : undefined,
    clientId: positiveId(searchParams.get("clientId")),
    actorType: pick(searchParams.get("actorType"), ACTORS),
    operation: pick(searchParams.get("operation"), OPERATIONS),
    from: dayBoundary(searchParams.get("from"), false),
    to: dayBoundary(searchParams.get("to"), true),
  };

  const update = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value === "all" || value === "") next.delete(key);
    else next.set(key, value);
    if (key === "table") next.delete("recordId");
    setSearchParams(next, { replace: true });
  };

  const narrowed = filter.recordId || filter.clientId;
  const anyFilter = [...searchParams.keys()].length > 0;

  return (
    <div className="space-y-6 px-4 py-4 sm:px-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">History</h1>
        <p className="text-sm text-muted-foreground">
          Every change to clients, properties and invoices: who made it, when, and what it was before.
        </p>
      </div>

      <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3 sm:flex-row sm:flex-wrap sm:items-center">
        <FilterSelect
          label="Record type"
          value={filter.table}
          onChange={(v) => update("table", v)}
          options={[
            ["all", "All records"],
            ["client", "Clients"],
            ["property", "Properties"],
            ["invoice", "Invoices"],
          ]}
        />
        <FilterSelect
          label="Changed by"
          value={filter.actorType}
          onChange={(v) => update("actorType", v)}
          options={[
            ["all", "Anyone"],
            ["STAFF", "Staff"],
            ["CLIENT", "Clients"],
            ["SYSTEM", "System and imports"],
          ]}
        />
        <FilterSelect
          label="Kind of change"
          value={filter.operation}
          onChange={(v) => update("operation", v)}
          options={[
            ["all", "Any change"],
            ["INSERT", "Created"],
            ["UPDATE", "Changed"],
            ["DELETE", "Deleted"],
          ]}
        />
        <div className="flex items-center gap-2">
          <Label htmlFor="history-from" className="text-xs text-muted-foreground">
            From
          </Label>
          <Input
            id="history-from"
            type="date"
            className="w-full sm:w-40"
            value={searchParams.get("from") ?? ""}
            onChange={(e) => update("from", e.target.value)}
          />
          <Label htmlFor="history-to" className="text-xs text-muted-foreground">
            To
          </Label>
          <Input
            id="history-to"
            type="date"
            className="w-full sm:w-40"
            value={searchParams.get("to") ?? ""}
            onChange={(e) => update("to", e.target.value)}
          />
        </div>
        {narrowed && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              const next = new URLSearchParams(searchParams);
              next.delete("recordId");
              next.delete("clientId");
              setSearchParams(next, { replace: true });
            }}
          >
            Showing {filter.recordId ? `${filter.table} #${filter.recordId}` : `client #${filter.clientId}`} only ·
            Clear
          </Button>
        )}
        {anyFilter && (
          <Button variant="ghost" size="sm" className="sm:ml-auto" onClick={() => setSearchParams(new URLSearchParams(), { replace: true })}>
            Clear filters
          </Button>
        )}
      </div>

      {/* Keyed by the filter so paging starts over when it changes. */}
      <AuditTrail key={JSON.stringify(filter)} filter={filter} pageSize={50} />
    </div>
  );
};

export default HistoryPage;
