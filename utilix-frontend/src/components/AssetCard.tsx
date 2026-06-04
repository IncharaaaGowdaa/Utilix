import type { ReactNode } from "react";
import { Card } from "./ui/card";

type AssetCardProps = {
  title: string;
  subtitle: string;
  properties: Array<{ label: string; value: ReactNode }>;
};

export function AssetCard({ title, subtitle, properties }: AssetCardProps) {
  return (
    <Card className="space-y-4" title={title}>
      <p className="text-sm text-slate-500">{subtitle}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {properties.map((item) => (
          <div key={item.label} className="rounded-2xl bg-slate-50 p-4">
            <p className="text-xs uppercase tracking-[0.16em] text-slate-500">{item.label}</p>
            <p className="mt-2 text-sm font-semibold text-slate-900">{item.value}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}
