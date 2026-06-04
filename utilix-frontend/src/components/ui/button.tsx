import { cn } from "../../lib/utils";
import type { ButtonHTMLAttributes, DetailedHTMLProps } from "react";

type ButtonProps = DetailedHTMLProps<ButtonHTMLAttributes<HTMLButtonElement>, HTMLButtonElement> & {
  variant?: "default" | "secondary";
};

export function Button({ className, variant = "default", ...props }: ButtonProps) {
  return (
    <button
      className={cn(
        "inline-flex items-center justify-center rounded-xl px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60",
        variant === "secondary"
          ? "bg-slate-100 text-slate-900 hover:bg-slate-200"
          : "bg-sky-600 text-white hover:bg-sky-700",
        className
      )}
      {...props}
    />
  );
}
