import type { Metadata } from "next";
import messages from "../../../../messages/en.json";
import { DesignSystemPreview } from "../../../../components/design-system-preview";
import { observePageRender } from "../../../../lib/observability/page-lifecycle";

export const metadata: Metadata = {
  title: messages.designSystem.title,
  description: messages.designSystem.subtitle
};

function DesignSystemPageContent() {
  return <DesignSystemPreview />;
}

export default function DesignSystemPage() {
  return observePageRender("/[locale]/design-system", () => DesignSystemPageContent());
}
