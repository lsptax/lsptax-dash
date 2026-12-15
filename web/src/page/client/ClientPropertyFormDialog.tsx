import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ClientPropertyFields, ClientPropertyType } from "@/api/clientPortal";

const NOT_SURE = "NOT_SURE";

const TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: "RESIDENTIAL", label: "Residential" },
  { value: "COMMERCIAL", label: "Commercial" },
  { value: "BPP", label: "Business personal property" },
  { value: "LAND", label: "Land" },
  { value: NOT_SURE, label: "Not sure" },
];

export const EMPTY_PROPERTY_FIELDS: ClientPropertyFields = {
  propertyAddress: null,
  propertyName: null,
  accountNumber: null,
  cadCounty: null,
  cadCity: null,
  propertyType: null,
};

type TextField = "propertyAddress" | "propertyName" | "accountNumber" | "cadCounty" | "cadCity";

const TEXT_FIELDS: { name: TextField; label: string; hint?: string; maxLength: number }[] = [
  { name: "propertyAddress", label: "Property address", maxLength: 300 },
  { name: "propertyName", label: "Property name", maxLength: 200 },
  {
    name: "accountNumber",
    label: "Account number",
    hint: "From your appraisal district notice, if you have it.",
    maxLength: 100,
  },
  { name: "cadCounty", label: "County", maxLength: 100 },
  { name: "cadCity", label: "City", maxLength: 100 },
];

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Optional line under the title; the add dialog has none. */
  description?: string;
  submitLabel: string;
  initial?: ClientPropertyFields;
  onSubmit: (fields: ClientPropertyFields) => Promise<void>;
}

/** Add a property, or propose corrections to one. Nothing changes on the account until our team approves it. */
export default function ClientPropertyFormDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  initial = EMPTY_PROPERTY_FIELDS,
  onSubmit,
}: Props) {
  const [fields, setFields] = useState<ClientPropertyFields>(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setFields(initial);
      setError(null);
    }
    // Reset only when the dialog opens, not on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!fields.propertyAddress?.trim()) {
      setError("Enter the property address.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmit(fields);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-lg"
        // No description: tell Radix so it does not warn about a missing one.
        {...(description ? {} : { "aria-describedby": undefined })}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {TEXT_FIELDS.map(({ name, label, hint, maxLength }) => (
            <div key={name} className="space-y-1.5">
              <Label htmlFor={`property-${name}`}>
                {label}
                {name === "propertyAddress" && <span className="text-destructive"> *</span>}
              </Label>
              <Input
                id={`property-${name}`}
                value={fields[name] ?? ""}
                maxLength={maxLength}
                autoComplete={name === "propertyAddress" ? "street-address" : "off"}
                onChange={(e) => setFields((current) => ({ ...current, [name]: e.target.value }))}
              />
              {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
            </div>
          ))}
          <div className="space-y-1.5">
            <Label htmlFor="property-type">Property type</Label>
            <Select
              value={fields.propertyType ?? NOT_SURE}
              onValueChange={(value) =>
                setFields((current) => ({
                  ...current,
                  propertyType: value === NOT_SURE ? null : (value as ClientPropertyType),
                }))
              }
            >
              <SelectTrigger id="property-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TYPE_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
