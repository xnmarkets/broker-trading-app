import { Badge } from "@/components/ui/badge";
import { APP_ENV } from "@/lib/env";

/** DEV in amber, PROD in red: always visible so nobody edits production by accident. */
export function EnvBadge() {
  return APP_ENV === "prod" ? (
    <Badge variant="danger" className="font-mono tracking-wider">PROD</Badge>
  ) : (
    <Badge variant="warning" className="font-mono tracking-wider">DEV</Badge>
  );
}
