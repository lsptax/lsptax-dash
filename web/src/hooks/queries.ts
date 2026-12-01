import { keepPreviousData, useQuery, useQueries } from "@tanstack/react-query";
import {
  getClients,
  getArchiveClients,
  getProperties,
  getArchiveProperties,
  getProspects,
  getArchiveProspects,
  getAllInvoices,
  getArchiveInvoices,
  dashboardData,
  getHearings,
} from "@/store/data";
import { DEFAULT_PAGE_SIZE } from "@/store/common";
import { QUERY_META_SUPPRESS_GLOBAL_ERROR_TOAST } from "@/routes/ROUTES";

const queryClientDefaults = {
  staleTime: 60 * 1000,
  retry: 1,
};

export function useClientsQuery({
  limit = DEFAULT_PAGE_SIZE,
  offset = 0,
  search = "",
  archived = false,
  accountType,
}: {
  limit?: number;
  offset?: number;
  search?: string;
  archived?: boolean;
  accountType?: string;
}) {
  return useQuery({
    queryKey: ["clients", limit, offset, search, archived, accountType || ""],
    queryFn: () =>
      archived
        ? getArchiveClients(limit, offset, search || undefined, accountType || undefined)
        : getClients(limit, offset, search || undefined, accountType || undefined),
    // Keep the current rows while a new search loads, so the toolbar (and the search box) stay mounted.
    placeholderData: keepPreviousData,
    ...queryClientDefaults,
  });
}

export function usePropertiesQuery({
  limit = DEFAULT_PAGE_SIZE,
  offset = 0,
  search = "",
  archived = false,
  accountType,
  client = "",
  property = "",
}: {
  limit?: number;
  offset?: number;
  search?: string;
  archived?: boolean;
  accountType?: string;
  client?: string;
  property?: string;
}) {
  return useQuery({
    queryKey: ["properties", limit, offset, search, archived, accountType || "", client, property],
    queryFn: () =>
      archived
        ? getArchiveProperties(
            limit,
            offset,
            search || undefined,
            accountType || undefined,
            client || undefined,
            property || undefined
          )
        : getProperties(
            limit,
            offset,
            search || undefined,
            accountType || undefined,
            client || undefined,
            property || undefined
          ),
    placeholderData: keepPreviousData,
    ...queryClientDefaults,
  });
}

export function useProspectsQuery({
  limit = DEFAULT_PAGE_SIZE,
  offset = 0,
  archived = false,
}: {
  limit?: number;
  offset?: number;
  archived?: boolean;
}) {
  return useQuery({
    queryKey: ["prospects", limit, offset, archived],
    queryFn: () =>
      archived
        ? getArchiveProspects(limit, offset)
        : getProspects(limit, offset),
    ...queryClientDefaults,
  });
}

export function useInvoicesQuery({
  limit = DEFAULT_PAGE_SIZE,
  offset = 0,
  search = "",
  archived = false,
  sendStatus = "all",
  paymentStatus = "any",
  paymentMethod = "any",
  minAmount = null,
  maxAmount = null,
  years = [],
  client = "",
}: {
  limit?: number;
  offset?: number;
  search?: string;
  archived?: boolean;
  sendStatus?: import("@/utils/invoiceEmailStatus").InvoiceEmailStatusFilter;
  paymentStatus?: import("@/store/invoices").InvoicePaymentStatusFilter;
  paymentMethod?: import("@/store/invoices").InvoicePaymentMethodFilter;
  minAmount?: number | null;
  maxAmount?: number | null;
  years?: number[];
  client?: string;
}) {
  return useQuery({
    queryKey: ["invoices", limit, offset, search, archived, sendStatus, paymentStatus, minAmount, maxAmount, years, client, paymentMethod],
    queryFn: () =>
      archived
        ? getArchiveInvoices(
            limit,
            offset,
            search || undefined,
            sendStatus,
            paymentStatus,
            minAmount,
            maxAmount,
            years,
            client || undefined,
            paymentMethod
          )
        : getAllInvoices(
            limit,
            offset,
            search || undefined,
            sendStatus,
            paymentStatus,
            minAmount,
            maxAmount,
            years,
            client || undefined,
            paymentMethod
          ),
    placeholderData: keepPreviousData,
    ...queryClientDefaults,
  });
}

export function useHearingsQuery({
  limit = DEFAULT_PAGE_SIZE,
  offset = 0,
  from,
  to,
  status,
  client = "",
  property = "",
}: {
  limit?: number;
  offset?: number;
  from?: string;
  to?: string;
  status?: string;
  client?: string;
  property?: string;
}) {
  return useQuery({
    queryKey: ["hearings", limit, offset, from ?? "", to ?? "", status ?? "", client, property],
    queryFn: () => getHearings(limit, offset, from, to, status, client, property),
    placeholderData: keepPreviousData,
    ...queryClientDefaults,
  });
}

export function useDashboardQuery() {
  return useQuery({
    queryKey: ["dashboard"],
    queryFn: dashboardData,
    meta: QUERY_META_SUPPRESS_GLOBAL_ERROR_TOAST,
    ...queryClientDefaults,
  });
}

/** For dashboard page: stats + 3 list slices in parallel */
export function useDashboardDataQuery() {
  const dashboardStats = useDashboardQuery();

  const [propertiesRes, clientsRes, prospectsRes] = useQueries({
    queries: [
      {
        queryKey: ["properties", 10, 0, "", false],
        queryFn: () => getProperties(10, 0),
        meta: QUERY_META_SUPPRESS_GLOBAL_ERROR_TOAST,
        ...queryClientDefaults,
      },
      {
        queryKey: ["clients", 10, 0, "", false],
        queryFn: () => getClients(10, 0),
        meta: QUERY_META_SUPPRESS_GLOBAL_ERROR_TOAST,
        ...queryClientDefaults,
      },
      {
        queryKey: ["prospects", 10, 0, false],
        queryFn: () => getProspects(10, 0),
        meta: QUERY_META_SUPPRESS_GLOBAL_ERROR_TOAST,
        ...queryClientDefaults,
      },
    ],
  });

  const isLoading =
    dashboardStats.isLoading ||
    propertiesRes.isLoading ||
    clientsRes.isLoading ||
    prospectsRes.isLoading;
  const isError =
    dashboardStats.isError ||
    propertiesRes.isError ||
    clientsRes.isError ||
    prospectsRes.isError;
  const error =
    dashboardStats.error ||
    propertiesRes.error ||
    clientsRes.error ||
    prospectsRes.error;
  const refetch = () => {
    dashboardStats.refetch();
    propertiesRes.refetch();
    clientsRes.refetch();
    prospectsRes.refetch();
  };

  return {
    stats: dashboardStats.data ?? {
      numOfClients: 0,
      numOfProspects: 0,
      numOfProperties: 0,
      numOfAgents: 0,
    },
    propData: (propertiesRes.data?.data ?? []) as unknown[],
    clientData: (clientsRes.data?.data ?? []) as unknown[],
    prospectData: (prospectsRes.data?.data ?? []) as unknown[],
    isLoading,
    isError,
    error,
    refetch,
  };
}
