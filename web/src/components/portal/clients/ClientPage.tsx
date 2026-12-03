import { NavLink, useSearchParams } from "react-router-dom";
import { useCallback, useEffect, useState } from "react";
import { getSingleClient } from "@/store/data";
import { Mail, MapPin, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ClientData, Property } from "@/types/types";
import { routes } from "@/routes/ROUTES";
import { BackToListLink } from "../BackToListLink";
import { ListDetailLink } from "../ListDetailLink";
import { formatClientNumberDisplay, getStaffClientNumber } from "@/utils/clientContact";
import { AssociatedPropertiesSection } from "../shared/AssociatedPropertiesSection";
import { ContractsAoasSection } from "../shared/ContractsAoasSection";
import { EntityDetailRow, EntityDetailsCard } from "../shared/EntityDetailRow";
import { SendEnvelopeDialog } from "../shared/SendEnvelopeDialog";
import { SendClientEmailDialog } from "./SendClientEmailDialog";
import { DownloadInvoiceSummaryButton } from "./DownloadInvoiceSummaryButton";
import { ClientArchiveButton } from "./ClientArchiveButton";
import { SendPortalLinkButton } from "./SendPortalLinkButton";
import { HistorySection } from "../history/HistorySection";
import { useEntityContracts } from "@/hooks/useEntityContracts";
import { NotesAside, notesPanelClass, useNotesPanel } from "../shared/NotesAside";
import { editClient } from "@/api/api";

interface Client {
  client: ClientData;
  properties: Property[];
}

const ClientPage = () => {
  const [searchParams] = useSearchParams();
  const clientId = searchParams.get("clientId");
  const [clientData, setClientData] = useState<Client | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const notesPanel = useNotesPanel("lsptax-client-notes-open");
  const contractsState = useEntityContracts(clientData?.client?.id);

  const fetchClientData = useCallback(async () => {
    if (!clientId) {
      setError("No client ID provided in the URL.");
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    setClientData(null);

    try {
      const response = await getSingleClient({ clientId });

      if (!response || !response.client) {
        setError("No data found for the specified client ID.");
      } else {
        setClientData(response as Client);
        setError(null);
      }
    } catch (err) {
      console.error("Error fetching client data:", err);
      setError(
        "An error occurred while fetching client data. Please try again later."
      );
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => {
    void fetchClientData();
  }, [fetchClientData]);

  // Reload after an archive or restore without blanking the page.
  const refreshClientData = useCallback(async () => {
    if (!clientId) return;
    try {
      const response = await getSingleClient({ clientId });
      if (response?.client) setClientData(response as Client);
    } catch (err) {
      console.error("Error refreshing client data:", err);
    }
  }, [clientId]);

  if (loading) {
    return (
      <div className="text-center text-muted-foreground mt-10">
        Loading client data...
      </div>
    );
  }

  if (error) {
    return (
      <div className="text-center text-destructive mt-10 font-semibold">
        {error}
      </div>
    );
  }

  if (!clientData) {
    return (
      <div className="text-center text-muted-foreground mt-10">
        No client data available.
      </div>
    );
  }

  const { client, properties } = clientData;
  const nonArchivedProperties = properties.filter(
    (p) => !(p.isArchived ?? p.IsArchived)
  );
  const clientNumber = getStaffClientNumber(client.clientNumber, client.CLIENTNumber);
  const isArchived = Boolean(client.isArchived ?? client.IsArchived);
  const clientInvoicesTo = clientNumber
    ? routes.invoices.list({ search: `#${clientNumber}` })
    : routes.invoices.list();

  return (
    <div className="px-4 sm:px-6 py-4">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <BackToListLink fallback={routes.clients.list()} label="Back to clients" />
        <div className="flex flex-wrap items-center gap-2">
          <SendClientEmailDialog clientId={client.id} clientName={client.clientName ?? ""} />
          {!isArchived && (
            <SendPortalLinkButton
              clientId={client.id}
              clientName={client.clientName ?? ""}
              email={client.email}
            />
          )}
          <SendEnvelopeDialog
            kind="docs"
            entityId={client.id}
            entityLabel="client"
            entityName={client.clientName ?? ""}
            email={client.email}
            properties={nonArchivedProperties}
            contractPreviewTo={routes.client.contract(client.id)}
            aoaPreviewTo={(propertyId) => routes.properties.aoa(propertyId)}
            onSent={contractsState.refresh}
          />
          <NavLink to={routes.client.edit(client.id)}>
            <Button variant="outline" size="sm">
              Edit Client Details
            </Button>
          </NavLink>
          <ListDetailLink to={clientInvoicesTo}>
            <Button variant="outline" size="sm">
              Invoice
            </Button>
          </ListDetailLink>
          <DownloadInvoiceSummaryButton clientId={client.id} />
          <NavLink to={routes.client.contract(client.id)}>
            <Button variant="outline" size="sm">
              Create Contract
            </Button>
          </NavLink>
          <ClientArchiveButton
            clientId={client.id}
            clientNum={clientNumber}
            clientName={client.clientName ?? ""}
            isArchived={isArchived}
            onChanged={refreshClientData}
          />
        </div>
      </div>

      {isArchived && (
        <p className="mb-4 rounded-md border border-border bg-muted px-4 py-2 text-sm text-muted-foreground">
          This client is archived. Use Move to Active to restore it.
        </p>
      )}

      <div className={notesPanelClass(notesPanel.open)}>
        <div className="contents lg:block lg:min-w-0">
        <EntityDetailsCard className="order-1 mb-0 lg:order-none">
          <EntityDetailRow label="Client #:">
            {formatClientNumberDisplay(client.clientNumber, client.CLIENTNumber)}
          </EntityDetailRow>
          <EntityDetailRow label="Client Name:">{client.clientName}</EntityDetailRow>
          <EntityDetailRow label="Phone:">
            <Phone size={16} className="inline text-primary mr-2" />
            {client.phoneNumber}
          </EntityDetailRow>
          <EntityDetailRow label="Email:">
            <Mail size={16} className="inline text-primary mr-2" />
            {client.email}
          </EntityDetailRow>
          <EntityDetailRow label="Address:">
            <MapPin size={16} className="inline text-primary mr-2" />
            {client.mailingAddress}, {client.mailingAddressCityTxZip}
          </EntityDetailRow>
          {client.contingencyFee != null && client.contingencyFee !== "" && (
            <EntityDetailRow label="Contingency Fee:">
              {client.contingencyFee}%
            </EntityDetailRow>
          )}
        </EntityDetailsCard>

        <div className="order-3 mt-8 min-w-0 lg:order-none">
          <AssociatedPropertiesSection
            properties={properties}
            addHref={routes.client.addProperty(client.id)}
            propertyHref={(property) => routes.properties.view(property.id)}
            gridClassName="grid grid-cols-1 sm:grid-cols-2 gap-4"
          />
        </div>

        <div className="order-4 min-w-0 lg:order-none">
          <ContractsAoasSection
            entityId={client.id}
            entityLabel="client"
            entityName={client.clientName ?? ""}
            email={client.email}
            properties={nonArchivedProperties}
            contracts={contractsState.contracts}
            loading={contractsState.loading}
            downloadingId={contractsState.downloadingId}
            onRefresh={contractsState.refresh}
            onDownloadSigned={contractsState.downloadSigned}
          />
        </div>

        <HistorySection
          className="order-5 mt-8 lg:order-none"
          filter={{ clientId: Number(client.id) }}
          description="this client, its properties and invoices"
        />
        </div>

        <NotesAside
          open={notesPanel.open}
          onOpenChange={notesPanel.setOpen}
          description="Notes for this client overall. Property-specific notes stay on each property."
          value={client.notes ?? ""}
          onSave={async (notes) => {
            await editClient(String(client.id), { notes });
            setClientData((current) =>
              current ? { ...current, client: { ...current.client, notes } } : current
            );
          }}
        />
      </div>
    </div>
  );
};

export default ClientPage;
