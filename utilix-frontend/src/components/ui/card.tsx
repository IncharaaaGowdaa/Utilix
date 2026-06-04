import { cn } from "../../lib/utils";
import type { HTMLAttributes, DetailedHTMLProps } from "react";

type CardProps = DetailedHTMLProps<HTMLAttributes<HTMLDivElement>, HTMLDivElement> & {
  title?: string;
};

export function Card({ className, title, children, ...props }: CardProps) {
  return (
    <div className={cn("rounded-3xl border border-slate-200 bg-white p-6 shadow-sm", className)} {...props}>
      {title ? <h2 className="mb-4 text-lg font-semibold text-slate-900">{title}</h2> : null}
      {children}
    </div>
  );
}
