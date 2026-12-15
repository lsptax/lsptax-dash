import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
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
import { SITE_CONTACT, SITE_PAYMENT } from "@/components/landing/content";
import { formatCurrency } from "@/utils/formatCurrency";
import type { ClientDues } from "@/api/clientPortal";

export const BALANCE_SECTION_ID = "balance";

const money = (value: number) => `$${formatCurrency(value, true)}`;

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

function scrollToBalance() {
  document.getElementById(BALANCE_SECTION_ID)?.scrollIntoView({ behavior: "smooth", block: "start" });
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
            {dues.blocksSubmit
              ? `You can review your ${taxYear} properties now. You’ll be able to submit your list once this balance is paid.`
              : `Please pay this balance. You can still submit your ${taxYear} list.`}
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

/** Pops up once per browser session when the client owes money, and points them at the balance card. */
export function ClientBalanceNotice({ dues, taxYear }: { dues: ClientDues; taxYear: number }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (dues.totalDue <= 0) return;
    if (sessionStorage.getItem(SEEN_KEY)) return;
    sessionStorage.setItem(SEEN_KEY, "1");
    setOpen(true);
  }, [dues.totalDue]);

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>You have an unpaid balance</AlertDialogTitle>
          <AlertDialogDescription>
            Our records show {money(dues.totalDue)} still due from {yearsLabel(dues.years)}.{" "}
            {dues.blocksSubmit
              ? `You can review your ${taxYear} properties now, and submit your list once the balance is paid.`
              : "Please pay it when you can."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Review my properties</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              setOpen(false);
              // After the dialog closes, so focus return does not fight the scroll.
              setTimeout(scrollToBalance, 150);
            }}
          >
            See how to pay
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
