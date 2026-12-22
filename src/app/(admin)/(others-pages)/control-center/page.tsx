import type { Metadata } from "next";
import ControlCenter from "@/components/control-center/ControlCenter";

export const metadata: Metadata = {
  title: "Control Center - AI Recruiters",
  description: "Positions, owners, plan and output for the resourcing desk",
};

export default function ControlCenterPage() {
  return (
    <div className="p-4 md:p-6">
      <ControlCenter />
    </div>
  );
}
