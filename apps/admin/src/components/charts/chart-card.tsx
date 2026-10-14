import { AlertTriangle } from "lucide-react";
import type { ReactNode } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export function ChartCard({ title, description, action, children, className }: { title: string; description?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className={className ? `gap-3 ${className}` : "gap-3"}>
      <CardHeader className="flex flex-row items-start justify-between gap-2 pb-0">
        <div className="space-y-1.5">
          <CardTitle className="text-sm">{title}</CardTitle>
          {description && <CardDescription className="text-xs">{description}</CardDescription>}
        </div>
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export const ChartSkeleton = () => <Skeleton className="h-56 w-full" />;

export function NoData({ text }: { text: string }) {
  return (
    <div className="flex h-56 flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
      <AlertTriangle className="size-4" />
      {text}
    </div>
  );
}
