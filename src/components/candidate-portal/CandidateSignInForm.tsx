"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, KeyRound, Loader2, Mail } from "lucide-react";
import { ApiError } from "@/lib/api";
import { getPortalSession, requestCode, verifyCode } from "@/lib/candidatePortal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const RESEND_SECONDS = 30;
const INPUT_CLASS =
  "h-12 pl-10 bg-gray-50 dark:bg-gray-800 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-white placeholder:text-gray-400 rounded-lg focus:border-brand-500 focus:ring-brand-500";

/** Candidate sign-in: their email, then the 6-digit code we email to it. */
export default function CandidateSignInForm() {
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);

  // Already signed in on this browser: straight to the dashboard.
  useEffect(() => {
    if (getPortalSession()) window.location.replace("/candidate");
  }, []);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  const cleanEmail = email.trim().toLowerCase();
  const emailLooksRight = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail);

  const sendCode = async () => {
    setLoading(true);
    setError(null);
    try {
      setNotice(await requestCode(cleanEmail));
      setStep("code");
      setCode("");
      setResendIn(RESEND_SECONDS);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "We couldn't send the code. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const signIn = async () => {
    setLoading(true);
    setError(null);
    try {
      await verifyCode(cleanEmail, code);
      window.location.href = "/candidate";
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "We couldn't sign you in. Please try again.");
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col flex-1 lg:w-1/2 w-full overflow-y-auto no-scrollbar">
      <div className="flex flex-col justify-center flex-1 w-full max-w-md mx-auto px-6">
        <div className="mb-8">
          <h1 className="text-2xl font-bold text-gray-800 dark:text-white">Candidate sign in</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            See your applications and interviews. No password: we email you a code.
          </p>
        </div>

        {step === "email" ? (
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (emailLooksRight && !loading) void sendCode();
            }}
          >
            <div>
              <Label htmlFor="candidate-email" className="text-gray-700 dark:text-gray-300 text-sm font-medium">
                The email you applied with <span className="text-red-500">*</span>
              </Label>
              <div className="relative mt-1.5">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
                <Input
                  id="candidate-email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={INPUT_CLASS}
                  maxLength={254}
                  required
                  autoFocus
                />
              </div>
            </div>
            {error && (
              <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 text-sm text-red-600 dark:text-red-400">
                {error}
              </div>
            )}
            <Button
              type="submit"
              disabled={loading || !emailLooksRight}
              className="w-full h-12 bg-brand-500 hover:bg-brand-600 text-white font-semibold disabled:opacity-50 rounded-lg"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin mr-2" /> Sending code...
                </>
              ) : (
                "Email me a code"
              )}
            </Button>
          </form>
        ) : (
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (code.length === 6 && !loading) void signIn();
            }}
          >
            {notice && (
              <p className="p-3 rounded-lg bg-gray-50 dark:bg-white/5 text-sm text-gray-600 dark:text-gray-300">
                {notice} Check <span className="font-medium break-all">{cleanEmail}</span>, and your spam folder.
              </p>
            )}
            <div>
              <Label htmlFor="candidate-code" className="text-gray-700 dark:text-gray-300 text-sm font-medium">
                6-digit code <span className="text-red-500">*</span>
              </Label>
              <div className="relative mt-1.5">
                <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
                <Input
                  id="candidate-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="123456"
                  value={code}
                  // Digits only, as they are typed or pasted ("123 456" → "123456").
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  className={`${INPUT_CLASS} tracking-[0.4em] font-semibold`}
                  required
                  autoFocus
                />
              </div>
            </div>
            {error && (
              <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 text-sm text-red-600 dark:text-red-400">
                {error}
              </div>
            )}
            <Button
              type="submit"
              disabled={loading || code.length !== 6}
              className="w-full h-12 bg-brand-500 hover:bg-brand-600 text-white font-semibold disabled:opacity-50 rounded-lg"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin mr-2" /> Signing in...
                </>
              ) : (
                "Sign in"
              )}
            </Button>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <Button
                type="button"
                variant="ghost"
                className="px-0 text-gray-500 hover:bg-transparent hover:text-gray-700"
                onClick={() => {
                  setStep("email");
                  setError(null);
                }}
              >
                <ArrowLeft className="w-4 h-4" /> Use a different email
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="px-0 text-brand-500 hover:bg-transparent hover:text-brand-600"
                disabled={loading || resendIn > 0}
                onClick={() => void sendCode()}
              >
                {resendIn > 0 ? `Send a new code in ${resendIn}s` : "Send a new code"}
              </Button>
            </div>
          </form>
        )}

        <p className="text-sm text-center text-gray-500 dark:text-gray-400 mt-8">
          Hiring on AnytimeHire?{" "}
          <Link href="/signin" className="text-brand-500 hover:text-brand-600 font-medium">
            Recruiter sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
