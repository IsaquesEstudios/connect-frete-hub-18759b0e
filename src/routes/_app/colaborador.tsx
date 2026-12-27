import { createFileRoute } from "@tanstack/react-router";
import { StaffPanel } from "@/components/panel/StaffPanel";

export const Route = createFileRoute("/_app/colaborador")({
  head: () => ({ meta: [{ title: "Atendimento — SV Logística" }] }),
  validateSearch: (search: Record<string, unknown>): { u?: string } =>
    typeof search.u === "string" && search.u ? { u: search.u } : {},
  component: ColaboradorPanelRoute,
});

function ColaboradorPanelRoute() {
  return <StaffPanel role="colaborador" />;
}
