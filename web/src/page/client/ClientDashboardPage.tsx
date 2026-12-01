import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ChevronRight, Home } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  CLIENT_PORTAL_QUERY_KEY,
  CLIENT_PORTAL_QUERY_OPTIONS,
  getClientMe,
  getClientProperties,
} from "@/api/clientPortal";
import { clientMeQueryKey } from "./ClientPortalLayout";
import { clientPropertyTypeLabel, countyCityLine, dash } from "./clientPropertyDisplay";

export default function ClientDashboardPage() {
  const { data: me } = useQuery({
    queryKey: clientMeQueryKey,
    queryFn: getClientMe,
    ...CLIENT_PORTAL_QUERY_OPTIONS,
  });
  const { data, isLoading, isError } = useQuery({
    queryKey: [...CLIENT_PORTAL_QUERY_KEY, "properties"],
    queryFn: getClientProperties,
    ...CLIENT_PORTAL_QUERY_OPTIONS,
  });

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
            <p className="text-3xl font-semibold tabular-nums">{data?.taxYear ?? 2027}</p>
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

      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-lg font-semibold">Your {data?.taxYear ?? 2027} property list</h2>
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
              <p className="text-sm text-muted-foreground">
                No properties are on your {data?.taxYear ?? 2027} list yet.
              </p>
            </CardContent>
          </Card>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
            {data.properties.map((property) => (
              <li key={property.id}>
                <Link
                  to={`/client/properties/${property.id}`}
                  className="flex items-center gap-3 px-4 py-4 transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                >
                  <div className="min-w-0 flex-1">
                    <p className="break-words font-medium text-foreground">
                      {dash(property.propertyAddress)}
                    </p>
                    <p className="mt-0.5 break-words text-sm text-muted-foreground">
                      {clientPropertyTypeLabel(property.propertyType)} ·{" "}
                      {countyCityLine(property.cadCounty, property.cadCity)} · Account{" "}
                      {dash(property.accountNumber)}
                    </p>
                  </div>
                  <Badge variant="secondary" className="shrink-0">
                    Existing
                  </Badge>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-sm text-muted-foreground">
        Is something missing or out of date? Soon you’ll be able to add, remove and confirm properties
        here and submit your {data?.taxYear ?? 2027} list to our team.
      </p>
    </div>
  );
}
