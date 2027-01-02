import { useState } from "react";
import { CalendarIcon } from "lucide-react";
import { format, parseISO } from "date-fns";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

function DatePicker({
  label,
  value,
  onChange,
  disabledBefore,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabledBefore?: string;
}) {
  const selected = value ? parseISO(value) : undefined;
  const [open, setOpen] = useState(false);

  return (
    <label className="grid min-w-0 gap-1 text-xs font-medium text-muted-foreground">
      {label}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            aria-label={selected ? `${label}: ${format(selected, "PPP")}` : `Choose ${label}`}
            className="w-full justify-start gap-2 font-normal text-foreground"
          >
            <CalendarIcon className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{selected ? format(selected, "PPP") : "Choose date"}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            selected={selected}
            onSelect={(date) => {
              if (!date) return;
              onChange(format(date, "yyyy-MM-dd"));
              setOpen(false);
            }}
            disabled={disabledBefore ? { before: parseISO(disabledBefore) } : undefined}
            initialFocus
            className={cn("p-3 pointer-events-auto")}
          />
        </PopoverContent>
      </Popover>
    </label>
  );
}

export function DateRangePicker({
  from,
  to,
  onFromChange,
  onToChange,
}: {
  from: string;
  to: string;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
}) {
  return (
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      <DatePicker label="Start date" value={from} onChange={onFromChange} />
      <DatePicker
        label="End date"
        value={to}
        onChange={onToChange}
        {...(from ? { disabledBefore: from } : {})}
      />
    </div>
  );
}
