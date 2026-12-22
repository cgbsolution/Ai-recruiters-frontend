import CandidateSignInForm from "@/components/candidate-portal/CandidateSignInForm";
import { Metadata } from "next";

export const metadata: Metadata = {
  title: "Candidate sign in | Anytimehire by CGB Solutions",
  description: "See your applications and interviews on AnytimeHire.",
};

export default function CandidateSignIn() {
  return <CandidateSignInForm />;
}
