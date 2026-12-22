import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Your applications | AnytimeHire",
  // A candidate's own dashboard: never indexed.
  robots: { index: false, follow: false },
};

export default function CandidatePortalLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-gray-50 text-gray-900">{children}</div>;
}
