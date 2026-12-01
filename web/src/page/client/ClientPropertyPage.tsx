import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, FileQuestion } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  CLIENT_PORTAL_QUERY_KEY,
  CLIENT_PORTAL_QUERY_OPTIONS,
  getClientProperty,
} from "@/api/clientPortal";
import { clientPropertyTypeLabel, dash } from "./clientPropertyDisplay";

function BackLink() {
  return (
    <Link
      to="/client"
      className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      Back to your properties
    </Link>
  );
}

export default function ClientPropertyPage() {
  const { id = "" } = useParams();
  const { data: property, isLoading, isError } = useQuery({
    queryKey: [...CLIENT_PORTAL_QUERY_KEY, "property", id],
    queryFn: () => getClientProperty(id),
    ...CLIENT_PORTAL_QUERY_OPTIONS,
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <BackLink />
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="h-48 w-full rounded-lg" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="space-y-6">
        <BackLink />
        <p className="text-sm text-destructive" role="alert">
          We couldn’t load this property. Please refresh the page.
        </p>
      </div>
    );
  }

  if (!property) {
    return (
      <div className="flex flex-col items-center py-16 text-center" role="status">
        <FileQuestion className="mb-4 h-12 w-12 text-muted-foreground" aria-hidden />
        <h1 className="mb-2 text-xl font-semibold">Property not found</h1>
        <p className="mb-6 max-w-sm text-sm text-muted-foreground">
          This property isn’t on your account, or the link is out of date.
        </p>
        <Button asChild variant="outline">
          <Link to="/client">Back to your properties</Link>
        </Button>
      </div>
    );
  }

  const fields: [string, string][] = [
    ["Property address", dash(property.propertyAddress)],
    ["Account number", dash(property.accountNumber)],
    ["County", dash(property.cadCounty)],
    ["City", dash(property.cadCity)],
    ["Property type", clientPropertyTypeLabel(property.propertyType)],
  ];

  return (
    <div className="space-y-6">
      <BackLink />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="min-w-0 break-words text-2xl font-semibold tracking-tight">
          {dash(property.propertyAddress)}
        </h1>
        <Badge variant="secondary">Existing</Badge>
      </div>
      <Card className="border-border shadow-none">
        <CardContent className="p-0">
          <dl className="divide-y divide-border">
            {fields.map(([label, value]) => (
              <div key={label} className="grid gap-1 px-5 py-4 sm:grid-cols-3 sm:gap-4">
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="break-words text-sm font-medium text-foreground sm:col-span-2">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
      <p className="text-sm text-muted-foreground">
        Your protest status for this property will show here as your case moves forward.
      </p>
    </div>
  );
}
