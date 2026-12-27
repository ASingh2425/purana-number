import routesData from "@/data/routes.json";
import type { OldSimStatus, RouteEntry, ServiceCategory } from "./types";

const ROUTES = routesData as RouteEntry[];

export const DOT_TRAI_NOTE =
  "DoT/TRAI rules specify a 90-day quarantine before a disconnected mobile number can be reassigned; operator timelines vary, so do not treat 90 days as an exact countdown.";

export function getAllRoutes(): RouteEntry[] {
  return ROUTES;
}

export function lookupRoute(
  service: string,
  category: ServiceCategory,
  lineStatus: OldSimStatus
): {
  route: RouteEntry;
  recommendedStep: string;
  dotTraiNote: string;
} {
  const norm = service.trim().toLowerCase();

  const matched =
    ROUTES.find((r) => r.service.toLowerCase() === norm) ||
    ROUTES.find((r) =>
      (r.aliases || []).some((a) => norm.includes(a.toLowerCase()) || a.toLowerCase().includes(norm))
    ) ||
    ROUTES.find((r) => r.category === category);

  if (matched) {
    return {
      route: matched,
      recommendedStep:
        lineStatus === "active"
          ? matched.activeSimRoute
          : matched.inactiveSimRoute,
      dotTraiNote: DOT_TRAI_NOTE,
    };
  }

  const fallback: RouteEntry = {
    service,
    category,
    activeSimRoute:
      "General guidance. Confirm in the official app. Update your mobile number in Profile or Security settings while the old SIM is active to receive verification OTPs.",
    inactiveSimRoute:
      "General guidance. Confirm in the official app. Without the old SIM, use email recovery, official support verification, or visit a branch/helpdesk with ID proof.",
    needsOldSim: category === "aadhaar" || category === "bank" || category === "govt",
    dependsOnEmail: category === "broker" || category === "insurance" || category === "education" || category === "shopping",
    sourceUrl: "https://www.rbi.org.in/",
    sourceLabel: "General guidance. Confirm in the official app.",
    checkedOn: "2026-12-27",
    verification: "general",
  };

  return {
    route: fallback,
    recommendedStep:
      lineStatus === "active"
        ? fallback.activeSimRoute
        : fallback.inactiveSimRoute,
    dotTraiNote: DOT_TRAI_NOTE,
  };
}
