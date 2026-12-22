import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { SITE_CONTACT, SITE_PAYMENT } from "@/components/landing/content";
import { formatCurrency } from "@/utils/formatCurrency";
import type { ClientDues } from "@/api/clientPortal";

export const BALANCE_SECTION_ID = "balance";

/** Dues amounts as the portal shows them everywhere, e.g. "$1,234.50". */
export const money = (value: number) => `$${formatCurrency(value, true)}`;

function yearsLabel(years: number[]) {
  if (years.length <= 1) return String(years[0] ?? "");
  return `${years.slice(0, -1).join(", ")} and ${years[years.length - 1]}`;
}

/** Invoice dates are stored as text. Show "YYYY-MM-DD" as a local date (no UTC day shift); anything else as stored. */
function formatInvoiceDate(value: string | null) {
  if (!value) return "—";
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!iso) return value;
  const date = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

/** The unpaid invoices, how to pay them, and what happens to the list until they are paid. */
export function ClientBalanceCard({ dues, taxYear }: { dues: ClientDues; taxYear: number }) {
  if (dues.totalDue <= 0) return null;
  return (
    <section
      id={BALANCE_SECTION_ID}
      aria-labelledby="balance-heading"
      className="scroll-mt-24 rounded-2xl border border-amber-300 bg-amber-50 p-5 sm:p-6"
    >
      <div className="flex gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden />
        <div className="min-w-0 space-y-1">
          <h2 id="balance-heading" className="text-lg font-semibold text-site-navy">
            You have an unpaid balance of {money(dues.totalDue)} from {yearsLabel(dues.years)}
          </h2>
          <p className="text-sm text-amber-900">
            {`You can still submit your ${taxYear} property details. We’ll proceed with your property tax protest once this balance has been paid and verified.`}
          </p>
        </div>
      </div>

      <div className="mt-4 overflow-x-auto rounded-xl border border-amber-200 bg-white">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-semibold">Invoice</th>
              <th className="px-3 py-2 font-semibold">Property</th>
              <th className="px-3 py-2 font-semibold">Due</th>
              <th className="px-3 py-2 text-right font-semibold">Balance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {dues.invoices.map((invoice) => (
              <tr key={invoice.invoiceId}>
                <td className="whitespace-nowrap px-3 py-2 font-medium text-site-navy">{invoice.invoiceNumber}</td>
                <td className="px-3 py-2">{invoice.propertyAddress ?? "—"}</td>
                <td className="whitespace-nowrap px-3 py-2">{formatInvoiceDate(invoice.dueDate)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{money(invoice.balance)}</td>
              </tr>
            ))}
          </tbody>
          {dues.invoices.length > 1 && (
            <tfoot>
              <tr className="border-t border-border">
                <td className="px-3 py-2 font-semibold" colSpan={3}>
                  Total
                </td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">{money(dues.totalDue)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <div className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
        <div>
          <p className="font-semibold text-site-navy">Pay by Zelle</p>
          <p>
            {SITE_PAYMENT.zelle} ({SITE_PAYMENT.payee})
          </p>
          <p className="text-muted-foreground">Please include the invoice number.</p>
        </div>
        <div>
          <p className="font-semibold text-site-navy">Mail a check</p>
          <p>{SITE_PAYMENT.payee}</p>
          {SITE_PAYMENT.mailLines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      </div>

      <p className="mt-4 text-sm text-muted-foreground">
        Already paid? It can take a few days to show here. Call{" "}
        <a href={SITE_CONTACT.phoneHref} className="font-semibold text-site-navy underline-offset-4 hover:underline">
          {SITE_CONTACT.phone}
        </a>{" "}
        or email{" "}
        <a href={`mailto:${SITE_CONTACT.email}`} className="font-semibold text-site-navy underline-offset-4 hover:underline">
          {SITE_CONTACT.email}
        </a>{" "}
        and we’ll update your account.
      </p>
    </section>
  );
}

const SEEN_KEY = "lsptax.client.balanceNoticeSeen";

/** "the previous tax year" only when that is literally true; otherwise name the years, e.g. "the 2024 tax year". */
function duesPeriod(years: number[], taxYear: number) {
  if (years.length === 1 && years[0] === taxYear - 1) return "the previous tax year";
  return `the ${yearsLabel(years)} tax ${years.length > 1 ? "years" : "year"}`;
}

/**
 * Pops up once per browser session when the client owes money from an earlier year. Informs only: the client can
 * still submit, and staff hold the protest until the payment is recorded. Dues are worked out from the invoices on
 * every load, so once staff mark them paid it stops appearing (and closes if a refetch clears it while open).
 */
export function ClientBalanceNotice({ dues, taxYear }: { dues: ClientDues; taxYear: number }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (dues.totalDue <= 0) {
      setOpen(false);
      return;
    }
    if (sessionStorage.getItem(SEEN_KEY)) return;
    sessionStorage.setItem(SEEN_KEY, "1");
    setOpen(true);
  }, [dues.totalDue]);

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Outstanding balance</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 text-sm text-muted-foreground">
              <p>Dear Client,</p>
              <p>
                Our records indicate that you have an outstanding balance of{" "}
                <span className="font-semibold text-site-navy">{money(dues.totalDue)}</span> for{" "}
                {duesPeriod(dues.years, taxYear)}.
              </p>
              <p>Please review the outstanding amount and arrange payment to clear your balance.</p>
              <p>
                You may still submit your property details for the upcoming tax season. However, we will only be able to
                proceed with your property tax protest once the outstanding balance has been paid and verified.
              </p>
              <p>Thank you for your understanding.</p>
              <p>Team Lone Star Property Tax</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction>OK</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
