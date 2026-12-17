import { DeepDashboardView } from '@/components/research/deep-dashboard/deep-dashboard-view';

/** Admin only (RESEARCH_PROVIDERS_MANAGE, gated by ROUTE_PERMISSIONS and the server). */
export default function DeepResearchDashboardPage(): React.ReactElement {
  return <DeepDashboardView />;
}
