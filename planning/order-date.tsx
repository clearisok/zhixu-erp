import type { ComponentProps } from "react";

// Preserve the platform picker and keyboard navigation. The resting label is
// ISO even on computers set to day-first or month-first dates.
export function OrderDate(props: ComponentProps<"input">) {
  return (
    <span className="order-date" data-iso={props.value || undefined}>
      <input {...props} type="date" />
    </span>
  );
}
