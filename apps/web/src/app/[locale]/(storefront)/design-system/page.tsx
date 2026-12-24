import type { Metadata } from "next";
import messages from "../../../../messages/en.json";
import { DesignSystemPreview } from "../../../../components/design-system-preview";

export const metadata: Metadata = {
  title: messages.designSystem.title,
  description: messages.designSystem.subtitle
};

export default function DesignSystemPage() {
  return <DesignSystemPreview />;
}
