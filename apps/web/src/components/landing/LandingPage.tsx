"use client";

import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  Calendar,
  Camera,
  CheckCircle2,
  FolderClock,
  Lock,
  Menu,
  Minus,
  Plus,
  ShieldCheck,
  X,
} from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BrandMark } from "@/components/layout/BrandMark";
import {
  AlertBanner,
  Button,
  Card,
  StatusBadge,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui";
import { cn } from "@/lib/cn";

const FAQ_ITEMS = [
  {
    id: "faq-1",
    q: "Can it read both handwritten and printed prescriptions?",
    a: "Yes. Carefolio accepts photos or scans of both handwritten clinic pads and printed pharmacy sheets, and pairs the extracted fields with the original image for review.",
  },
  {
    id: "faq-2",
    q: "What happens if an extracted field is wrong or unclear?",
    a: 'Uncertain fields are flagged in amber with a "Needs review" label alongside the matching area on the original scan. You can edit any field before confirming and saving the record.',
  },
  {
    id: "faq-3",
    q: "Who can access my health records?",
    a: "Only you and authorized doctors or clinic staff granted access to your record can view shared prescriptions and medication history. Schedulers see booking data only.",
  },
  {
    id: "faq-4",
    q: "Does an interaction alert replace advice from a clinician or pharmacist?",
    a: "No. Interaction alerts highlight combinations found in reference data so you can ask your doctor or pharmacist to review them. Never start, stop, or change a medication based on an alert alone.",
  },
  {
    id: "faq-5",
    q: "Do I need a dedicated scanner or specialized hardware?",
    a: "No. A standard phone camera or any ordinary desktop browser works out of the box.",
  },
];

/**
 * Carefolio Landing Page matching Google Stitch "Clearscript — Landing Page" (node_920350432030085097):
 * - Hero with inline SVG stickers (prescription pad, pill, verified check) & border-x registration dots
 * - Interactive Handwritten / Printed split-pane demo (Strength kept separate from Prescribed Dose)
 * - Working FAQ accordion with circular + / - buttons & speech-bubble sticker
 * - Final CTA with floating card/check stickers & full 3-column Stitch footer
 */
export function LandingPage() {
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openFaqId, setOpenFaqId] = useState<string | null>("faq-1");

  const go = (href: Route) => () => {
    setMobileMenuOpen(false);
    router.push(href);
  };

  const toggleFaq = (id: string) => {
    setOpenFaqId((prev) => (prev === id ? null : id));
  };

  return (
    <div className="min-h-screen scroll-smooth bg-surface text-on-surface">
      {/* Sticky Header */}
      <header className="sticky top-0 z-40 border-b border-outline bg-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="rounded-[6px]"
          >
            <BrandMark />
          </button>

          <nav aria-label="Primary navigation" className="hidden items-center gap-8 md:flex">
            <a href="#how-it-works" className="text-[14px] font-medium text-on-surface-muted transition-colors hover:text-on-surface">
              How it works
            </a>
            <a href="#for-patients" className="text-[14px] font-medium text-on-surface-muted transition-colors hover:text-on-surface">
              For patients
            </a>
            <a href="#for-clinics" className="text-[14px] font-medium text-on-surface-muted transition-colors hover:text-on-surface">
              For clinics
            </a>
            <a href="#faq" className="text-[14px] font-medium text-on-surface-muted transition-colors hover:text-on-surface">
              FAQ
            </a>
          </nav>

          <div className="hidden items-center gap-3 md:flex">
            <Button variant="ghost" size="sm" onClick={go("/login" as Route)}>
              Sign in
            </Button>
            <Button variant="primary" size="sm" onClick={go("/patient" as Route)}>
              Explore demo
            </Button>
          </div>

          <button
            type="button"
            aria-expanded={mobileMenuOpen}
            aria-label="Toggle navigation menu"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-[8px] border border-outline bg-surface-card text-on-surface md:hidden"
          >
            {mobileMenuOpen ? (
              <X aria-hidden="true" className="h-4 w-4" />
            ) : (
              <Menu aria-hidden="true" className="h-4 w-4" />
            )}
          </button>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-outline bg-surface-card px-6 py-4 md:hidden">
            <nav aria-label="Mobile navigation" className="flex flex-col gap-2">
              <a href="#how-it-works" onClick={() => setMobileMenuOpen(false)} className="rounded-[6px] px-2 py-2 text-[14px] font-medium text-on-surface hover:bg-surface-muted">
                How it works
              </a>
              <a href="#for-patients" onClick={() => setMobileMenuOpen(false)} className="rounded-[6px] px-2 py-2 text-[14px] font-medium text-on-surface hover:bg-surface-muted">
                For patients
              </a>
              <a href="#for-clinics" onClick={() => setMobileMenuOpen(false)} className="rounded-[6px] px-2 py-2 text-[14px] font-medium text-on-surface hover:bg-surface-muted">
                For clinics
              </a>
              <a href="#faq" onClick={() => setMobileMenuOpen(false)} className="rounded-[6px] px-2 py-2 text-[14px] font-medium text-on-surface hover:bg-surface-muted">
                FAQ
              </a>
              <div className="mt-2 grid grid-cols-2 gap-2 border-t border-outline pt-3">
                <Button variant="secondary" size="sm" onClick={go("/login" as Route)}>
                  Sign in
                </Button>
                <Button variant="primary" size="sm" onClick={go("/patient" as Route)}>
                  Explore demo
                </Button>
              </div>
            </nav>
          </div>
        )}
      </header>

      <main>
        {/* 01 — HERO SECTION (with Stitch Inline Stickers & Border Registration Dots) */}
        <section className="bg-surface">
          <div className="relative mx-auto max-w-6xl border-x border-outline px-6 pb-20 pt-12">
            <span className="absolute -bottom-1 -left-1 hidden h-2 w-2 rounded-full border border-outline-strong bg-surface lg:block" aria-hidden="true" />
            <span className="absolute -bottom-1 -right-1 hidden h-2 w-2 rounded-full border border-outline-strong bg-surface lg:block" aria-hidden="true" />

            <div className="max-w-4xl">
              <p className="mb-4 text-[12px] font-semibold uppercase tracking-[0.06em] text-primary">
                PRESCRIPTIONS, RECORDS &amp; REMINDERS
              </p>
              <h1 className="mb-8 text-[36px] font-bold leading-[42px] tracking-[-0.03em] text-on-surface lg:text-[60px] lg:leading-[66px]">
                From{" "}
                {/* Inline Sticker: Paper Prescription Pad */}
                <svg
                  viewBox="0 0 48 48"
                  className="-mt-1.5 mx-0.5 inline-block h-[0.88em] w-auto -rotate-6 align-middle"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                >
                  <rect x="7" y="7" width="34" height="36" rx="7" className="fill-outline" transform="translate(2 2)" />
                  <rect x="7" y="6" width="34" height="36" rx="7" className="fill-surface-card stroke-on-surface" strokeWidth="2.75" />
                  <path d="M7 14C7 9.58172 10.5817 6 15 6H33C37.4183 6 41 9.58172 41 14V16H7V14Z" className="fill-accent-mint stroke-on-surface" strokeWidth="2.75" />
                  <path d="M15 24H33" className="stroke-on-surface" strokeWidth="2.5" strokeLinecap="round" />
                  <path d="M15 30H28" className="stroke-primary" strokeWidth="2.5" strokeLinecap="round" />
                  <path d="M15 36H23" className="stroke-on-surface-muted" strokeWidth="2.5" strokeLinecap="round" />
                </svg>{" "}
                paper prescriptions to a clearer{" "}
                {/* Inline Sticker: Medication Pill */}
                <svg
                  viewBox="0 0 48 48"
                  className="-mt-1.5 mx-0.5 inline-block h-[0.88em] w-auto rotate-6 align-middle"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                >
                  <rect x="8" y="14" width="32" height="20" rx="10" className="fill-outline" transform="translate(2 2)" />
                  <rect x="8" y="13" width="32" height="20" rx="10" className="fill-surface-card stroke-on-surface" strokeWidth="2.75" />
                  <path d="M24 13H30C35.5228 13 40 17.4772 40 23C40 28.5228 35.5228 33 30 33H24V13Z" className="fill-accent-mint stroke-on-surface" strokeWidth="2.75" />
                  <circle cx="16" cy="23" r="2.2" className="fill-primary" />
                </svg>{" "}
                health{" "}
                {/* Inline Sticker: Verified Check Record */}
                <svg
                  viewBox="0 0 48 48"
                  className="-mt-1.5 mx-0.5 inline-block h-[0.88em] w-auto -rotate-3 align-middle"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                >
                  <rect x="9" y="9" width="30" height="30" rx="8" className="fill-outline" transform="translate(2 2)" />
                  <rect x="9" y="8" width="30" height="30" rx="8" className="fill-accent-mint stroke-on-surface" strokeWidth="2.75" />
                  <path d="M17 23.5L21.8 28.2L31.5 18.5" className="stroke-on-surface" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                </svg>{" "}
                record.
              </h1>
            </div>

            <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
              <p className="max-w-xl text-[16px] leading-[26px] text-on-surface-muted lg:text-[18px] lg:leading-[28px]">
                Scan a prescription, review the extracted details, and keep your medications, reminders, and appointments in one place.
              </p>

              <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                <a
                  href="#demo"
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-6 py-3 text-[14px] font-medium text-on-primary transition-colors hover:bg-primary-hover"
                >
                  <span>Explore demo</span>
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </a>
                <a
                  href="#how-it-works"
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-outline bg-surface-card px-6 py-3 text-[14px] font-medium text-on-surface transition-colors hover:bg-surface-muted"
                >
                  <span>See how it works</span>
                  <ArrowDown aria-hidden="true" className="h-4 w-4" />
                </a>
              </div>
            </div>

            {/* Interactive Split-Pane Product Preview */}
            <div id="demo" className="mt-12">
              <Card className="overflow-hidden shadow-overlay">
                <Tabs defaultValue="handwritten">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline bg-surface-muted px-5 py-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <TabsList aria-label="Sample prescription format">
                        <TabsTrigger value="handwritten">Handwritten</TabsTrigger>
                        <TabsTrigger value="printed">Printed</TabsTrigger>
                      </TabsList>
                      <StatusBadge tone="warning" label="1 field needs review" role="status" />
                    </div>
                    <span className="text-[12px] text-on-surface-muted">
                      Interactive preview · Synthetic sample data only
                    </span>
                  </div>

                  <TabsContent value="handwritten" className="mt-0">
                    <div className="grid grid-cols-1 divide-y divide-outline lg:grid-cols-12 lg:divide-x lg:divide-y-0">
                      <div className="bg-surface p-6 lg:col-span-5">
                        <div className="mb-3 flex items-center justify-between text-[12px] text-on-surface-muted">
                          <span className="font-medium">Original scan</span>
                          <span className="tabular-nums">18 Sep 2026</span>
                        </div>
                        <div className="space-y-4 rounded-[10px] border border-outline bg-surface-card p-5 shadow-card">
                          <div className="flex items-start justify-between border-b border-outline pb-2.5">
                            <div>
                              <p className="text-[13px] font-semibold text-on-surface">
                                Linden Community Clinic
                              </p>
                              <p className="text-[12px] text-on-surface-muted">
                                Dr. Maya Patel · Internal Medicine
                              </p>
                            </div>
                            <span className="tabular-nums text-[12px] font-semibold text-on-surface-muted">
                              Rx #4092
                            </span>
                          </div>
                          <div className="space-y-3 text-[13px] italic text-on-surface-muted">
                            <p className="not-italic font-semibold text-on-surface">
                              1. Amoxicillin 500 mg <span className="font-normal text-on-surface-muted">× 14 caps</span>
                            </p>
                            <p className="pl-3">Sig: Take 1 cap twice daily for 7 days</p>
                            <div className="border-t border-outline pt-3">
                              <p className="not-italic font-semibold text-on-surface">
                                2. Metformin 500 mg <span className="font-normal text-on-surface-muted">× 30 tabs</span>
                              </p>
                              <p className="mt-1 pl-3">
                                Sig: 1 tab{" "}
                                <span className="inline-flex items-center gap-1 rounded-[4px] border border-warning-outline bg-warning-container px-1.5 py-0.5 text-[12px] font-medium not-italic text-on-warning-container">
                                  <AlertTriangle aria-hidden="true" className="h-3 w-3 text-warning" />
                                  once daily? / evening
                                </span>
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="p-6 lg:col-span-7">
                        <h2 className="text-[16px] font-semibold text-on-surface">
                          Extracted medications (strength separate from dose)
                        </h2>
                        <p className="mb-4 text-[13px] text-on-surface-muted">
                          Missing or ambiguous fields stay blank and flagged until reviewed.
                        </p>

                        <div className="overflow-x-auto rounded-[10px] border border-outline">
                          <table className="w-full border-collapse text-left">
                            <thead className="border-b border-outline bg-surface-muted">
                              <tr>
                                <th className="px-3 py-2 text-[12px] font-semibold text-on-surface-muted">Medicine</th>
                                <th className="px-3 py-2 text-[12px] font-semibold text-on-surface-muted">Strength</th>
                                <th className="px-3 py-2 text-[12px] font-semibold text-on-surface-muted">Dose</th>
                                <th className="px-3 py-2 text-[12px] font-semibold text-on-surface-muted">Frequency</th>
                                <th className="px-3 py-2 text-[12px] font-semibold text-on-surface-muted">Duration</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-outline text-[13px]">
                              <tr>
                                <td className="px-3 py-3 font-semibold text-on-surface">Amoxicillin</td>
                                <td className="tabular-nums px-3 py-3 text-on-surface-muted">500 mg</td>
                                <td className="tabular-nums px-3 py-3 text-on-surface-muted">1 cap</td>
                                <td className="px-3 py-3 text-on-surface-muted">Twice daily</td>
                                <td className="tabular-nums px-3 py-3 text-on-surface-muted">7 days</td>
                              </tr>
                              <tr>
                                <td className="px-3 py-3 font-semibold text-on-surface">Metformin</td>
                                <td className="tabular-nums px-3 py-3 text-on-surface-muted">500 mg</td>
                                <td className="tabular-nums px-3 py-3 text-on-surface-muted">1 tab</td>
                                <td className="px-3 py-3">
                                  <StatusBadge tone="warning" label="Needs review" />
                                </td>
                                <td className="tabular-nums px-3 py-3 text-on-surface-muted">30 days</td>
                              </tr>
                            </tbody>
                          </table>
                        </div>

                        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-outline pt-4">
                          <p className="text-[12px] text-on-surface-muted">
                            Only an authorized clinician can activate scanned medications for reminders.
                          </p>
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={go("/patient/prescriptions/rx-4092/review" as Route)}
                          >
                            <span>Open full review screen</span>
                            <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  </TabsContent>

                  <TabsContent value="printed" className="mt-0">
                    <div className="grid grid-cols-1 divide-y divide-outline lg:grid-cols-12 lg:divide-x lg:divide-y-0">
                      <div className="bg-surface p-6 lg:col-span-5">
                        <div className="space-y-3 rounded-[10px] border border-outline bg-surface-card p-5 text-[13px] shadow-card">
                          <p className="font-semibold text-on-surface">Harborview Outpatient Pharmacy</p>
                          <p className="text-on-surface-muted">1. Lisinopril 10 mg · 1 tablet by mouth once daily · 30 days</p>
                          <p className="text-on-surface-muted">
                            2. Atorvastatin 20 mg · 1 tablet at bedtime ·{" "}
                            <span className="rounded-[4px] border border-warning-outline bg-warning-container px-1 text-on-warning-container">
                              30 / 90 days (smudged)
                            </span>
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-col justify-between gap-4 p-6 lg:col-span-7">
                        <p className="text-[14px] text-on-surface-muted">
                          Printed prescriptions are processed by the same structured vision extraction pipeline. Smudged or low-confidence tokens stay flagged for review instead of silently guessed.
                        </p>
                        <div className="flex justify-end">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={go("/patient/prescriptions/rx-4092/review" as Route)}
                          >
                            <span>Open full review screen</span>
                            <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  </TabsContent>
                </Tabs>
              </Card>
            </div>
          </div>
        </section>

        {/* 02 — HOW IT WORKS */}
        <section id="how-it-works" className="border-t border-outline bg-surface-card py-20">
          <div className="mx-auto max-w-6xl px-6">
            <div className="mb-12 max-w-2xl space-y-3">
              <h2 className="text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-on-surface lg:text-[40px] lg:leading-[46px]">
                From scan to saved record in three steps.
              </h2>
              <p className="text-[16px] leading-[26px] text-on-surface-muted">
                Each step keeps you in control — pair the original image with structured fields before anything is added to your schedule.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
              {[
                {
                  step: "01 · Upload a prescription",
                  title: "Capture paper or printed sheets",
                  desc: "Upload a JPEG or PNG photo. Server-side validation checks magic bytes, dimensions, and strips EXIF metadata before storing in a private bucket.",
                  Icon: Camera,
                },
                {
                  step: "02 · Review extracted details",
                  title: "Correct any uncertain field",
                  desc: "Structured extraction separates strength from prescribed dose and interprets shorthand while leaving unclear fields blank and flagged.",
                  Icon: ShieldCheck,
                },
                {
                  step: "03 · Verify & schedule reminders",
                  title: "Clinician approval activates schedules",
                  desc: "Authorized clinical reviewers verify records before reminders run in the patient’s IANA time zone. PRN items never receive fixed dose times.",
                  Icon: CheckCircle2,
                },
              ].map((item) => {
                const Icon = item.Icon;
                return (
                  <Card key={item.step} className="flex flex-col gap-3 bg-surface p-6">
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] bg-accent-mint text-primary">
                      <Icon aria-hidden="true" className="h-4 w-4" />
                    </span>
                    <p className="tabular-nums text-[12px] font-semibold text-primary">
                      {item.step}
                    </p>
                    <h3 className="text-[17px] font-semibold text-on-surface">
                      {item.title}
                    </h3>
                    <p className="text-[14px] leading-[21px] text-on-surface-muted">
                      {item.desc}
                    </p>
                  </Card>
                );
              })}
            </div>
          </div>
        </section>

        {/* 03 — FOR PATIENTS */}
        <section id="for-patients" className="border-t border-outline bg-surface py-20">
          <div className="mx-auto max-w-6xl px-6">
            <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-6">
                <h2 className="text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-on-surface">
                  Your health history, in one place.
                </h2>
                <p className="text-[15px] leading-[24px] text-on-surface-muted">
                  Prescriptions, active and past medications, immutable reminder deliveries, and upcoming visits — each showing source, date, author, and verification state.
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button variant="secondary" size="sm" onClick={go("/patient" as Route)}>
                    <FolderClock aria-hidden="true" className="h-4 w-4" />
                    <span>View Patient Overview</span>
                  </Button>
                  <Button variant="ghost" size="sm" onClick={go("/patient/interactions" as Route)}>
                    View 3-state interaction UI
                  </Button>
                </div>
              </div>

              <div className="space-y-3 lg:col-span-6">
                <AlertBanner
                  tone="warning"
                  title="Interaction warnings ship off by default"
                  description="Synthetic demo rules distinguish 'potential interaction found', 'no match in this dataset', and 'unable to check'. Alerts never advise starting, stopping, or changing a medication."
                  meta="Demo v2026.12 · Confirmed ingredients only"
                />
              </div>
            </div>
          </div>
        </section>

        {/* 04 — FOR CLINICS */}
        <section id="for-clinics" className="border-t border-outline bg-surface-card py-20">
          <div className="relative mx-auto max-w-6xl border-x border-outline px-6 py-4">
            <span className="absolute -left-1 -top-1 hidden h-2 w-2 rounded-full border border-outline-strong bg-surface-card lg:block" aria-hidden="true" />
            <span className="absolute -right-1 -top-1 hidden h-2 w-2 rounded-full border border-outline-strong bg-surface-card lg:block" aria-hidden="true" />

            <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-6">
                <h2 className="text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-on-surface">
                  A clearer schedule for your care team.
                </h2>
                <p className="text-[15px] leading-[24px] text-on-surface-muted">
                  Clinicians review prescriptions and authorized records; schedulers manage bookings without ever seeing prescription scans or medication history. Double-booking is blocked by a PostgreSQL exclusion constraint.
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button variant="primary" size="sm" onClick={go("/staff" as Route)}>
                    <Calendar aria-hidden="true" className="h-4 w-4" />
                    <span>Open Staff portal</span>
                  </Button>
                  <Button variant="secondary" size="sm" onClick={go("/staff/schedule" as Route)}>
                    <Lock aria-hidden="true" className="h-4 w-4" />
                    <span>Test Scheduler privacy view</span>
                  </Button>
                </div>
              </div>

              <Card className="divide-y divide-outline bg-surface lg:col-span-6">
                <div className="flex items-center justify-between p-4">
                  <span className="text-[14px] font-semibold text-on-surface">Clinician</span>
                  <StatusBadge tone="verified" label="Review queue + Schedule" />
                </div>
                <div className="flex items-center justify-between p-4">
                  <span className="text-[14px] font-semibold text-on-surface">Scheduler</span>
                  <StatusBadge tone="neutral" label="Bookings only (no scans/meds)" />
                </div>
                <div className="flex items-center justify-between p-4">
                  <span className="text-[14px] font-semibold text-on-surface">Org admin</span>
                  <StatusBadge tone="info" label="Memberships, grants & audit log" />
                </div>
              </Card>
            </div>
          </div>
        </section>

        {/* 05 — FAQ (with Stitch Speech-Bubble Sticker & Working +/- Accordion Buttons) */}
        <section id="faq" className="border-t border-outline bg-surface-card">
          <div className="relative mx-auto max-w-6xl border-x border-outline">
            <span className="absolute -left-1 -top-1 hidden h-2 w-2 rounded-full border border-outline-strong bg-surface-card lg:block" aria-hidden="true" />
            <span className="absolute -right-1 -top-1 hidden h-2 w-2 rounded-full border border-outline-strong bg-surface-card lg:block" aria-hidden="true" />
            <span className="absolute -bottom-1 -left-1 hidden h-2 w-2 rounded-full border border-outline-strong bg-surface-card lg:block" aria-hidden="true" />
            <span className="absolute -bottom-1 -right-1 hidden h-2 w-2 rounded-full border border-outline-strong bg-surface-card lg:block" aria-hidden="true" />

            <div className="grid grid-cols-1 lg:grid-cols-12">
              {/* Left column: Foundation copy + Stitch Speech-Bubble Sticker */}
              <div className="flex flex-col justify-between gap-8 border-b border-outline p-6 lg:col-span-5 lg:border-b-0 lg:border-r lg:p-12">
                <div className="space-y-4">
                  <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-primary">
                    FAQ
                  </p>
                  <h2 className="text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-on-surface lg:text-[40px] lg:leading-[46px]">
                    Built for real clinic workflows. No specialized hardware.
                  </h2>
                  <p className="text-[15px] leading-[24px] text-on-surface-muted">
                    Carefolio pairs everyday phone cameras and web browsers with PostgreSQL Row-Level Security and structured prescription review.
                  </p>
                </div>

                {/* Stitch Cute Sticker Speech-Bubble Illustration */}
                <div className="pt-2" aria-hidden="true">
                  <svg viewBox="0 0 220 132" className="h-auto w-44 overflow-visible" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <rect x="20" y="20" width="114" height="72" rx="20" className="fill-outline" />
                    <path
                      d="M16 34C16 22.9543 24.9543 14 36 14H110C121.046 14 130 22.9543 130 34V66C130 77.0457 121.046 86 110 86H54L34 102V86H36C24.9543 86 16 77.0457 16 66V34Z"
                      className="fill-accent-mint stroke-on-surface"
                      strokeWidth="3"
                      strokeLinejoin="round"
                    />
                    <circle cx="52" cy="50" r="4" className="fill-primary" />
                    <circle cx="72" cy="50" r="4" className="fill-primary" />
                    <circle cx="92" cy="50" r="4" className="fill-primary" />
                    <rect x="98" y="48" width="104" height="60" rx="18" className="fill-outline" transform="translate(3 4)" />
                    <path
                      d="M96 64C96 54.0589 104.059 46 114 46H184C193.941 46 202 54.0589 202 64V88C202 97.9411 193.941 106 184 106H172V120L154 106H114C104.059 106 96 97.9411 96 88V64Z"
                      className="fill-surface-card stroke-on-surface"
                      strokeWidth="3"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M142 68C142 63.5817 145.582 60 150 60C154.418 60 158 63.5817 158 68C158 71.2 155.8 73.6 152.5 75C150.8 75.7 150 76.8 150 78.5V80"
                      className="stroke-on-surface"
                      strokeWidth="3.2"
                      strokeLinecap="round"
                    />
                    <circle cx="150" cy="89" r="2.5" className="fill-primary" />
                    <path d="M196 22L198.5 28.5L205 31L198.5 33.5L196 40L193.5 33.5L187 31L193.5 28.5L196 22Z" className="fill-primary" />
                  </svg>
                </div>
              </div>

              {/* Right column: Working Accordion Buttons */}
              <div className="divide-y divide-outline lg:col-span-7">
                {FAQ_ITEMS.map((item) => {
                  const isOpen = openFaqId === item.id;
                  const panelId = `${item.id}-panel`;
                  return (
                    <div key={item.id}>
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        onClick={() => toggleFaq(item.id)}
                        className="flex w-full items-center justify-between gap-4 p-6 text-left text-[15px] font-semibold text-on-surface transition-colors hover:bg-surface"
                      >
                        <span>{item.q}</span>
                        <span
                          aria-hidden="true"
                          className={cn(
                            "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors",
                            isOpen
                              ? "border-primary bg-accent-mint text-primary"
                              : "border-outline bg-surface text-on-surface-muted",
                          )}
                        >
                          {isOpen ? (
                            <Minus className="h-4 w-4" />
                          ) : (
                            <Plus className="h-4 w-4" />
                          )}
                        </span>
                      </button>

                      {isOpen && (
                        <div id={panelId} className="px-6 pb-6">
                          <p className="text-[14px] leading-[22px] text-on-surface-muted">
                            {item.a}
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* 06 — FINAL CTA (with Stitch Floating Stickers) */}
        <section className="border-t border-outline bg-surface-card">
          <div className="relative mx-auto max-w-6xl border-x border-outline px-6 py-24">
            <span className="absolute -left-1 -top-1 hidden h-2 w-2 rounded-full border border-outline-strong bg-surface-card lg:block" aria-hidden="true" />
            <span className="absolute -right-1 -top-1 hidden h-2 w-2 rounded-full border border-outline-strong bg-surface-card lg:block" aria-hidden="true" />

            {/* Floating Sticker: Top-left Prescription / Calendar Card */}
            <div className="pointer-events-none absolute left-12 top-10 hidden -rotate-12 md:block lg:left-24" aria-hidden="true">
              <svg viewBox="0 0 64 64" className="h-16 w-16 overflow-visible" fill="none" xmlns="http://www.w3.org/2000/svg">
                <rect x="10" y="12" width="44" height="44" rx="10" className="fill-outline" transform="translate(2 3)" />
                <rect x="10" y="10" width="44" height="44" rx="10" className="fill-surface-card stroke-on-surface" strokeWidth="3" />
                <path d="M10 20C10 14.4772 14.4772 10 20 10H44C49.5228 10 54 14.4772 54 20V23H10V20Z" className="fill-accent-mint stroke-on-surface" strokeWidth="3" />
                <circle cx="22" cy="10" r="2.5" className="fill-surface-card stroke-on-surface" strokeWidth="2" />
                <circle cx="32" cy="10" r="2.5" className="fill-surface-card stroke-on-surface" strokeWidth="2" />
                <circle cx="42" cy="10" r="2.5" className="fill-surface-card stroke-on-surface" strokeWidth="2" />
                <rect x="19" y="30" width="8" height="7" rx="2" className="fill-accent-mint" />
                <rect x="30" y="30" width="15" height="4" rx="2" className="fill-outline-strong" />
                <rect x="19" y="41" width="14" height="4" rx="2" className="fill-primary" />
                <rect x="36" y="41" width="9" height="4" rx="2" className="fill-outline-strong" />
              </svg>
            </div>

            {/* Floating Sticker: Bottom-right Verified Check */}
            <div className="pointer-events-none absolute bottom-12 right-12 hidden rotate-6 md:block lg:right-28" aria-hidden="true">
              <svg viewBox="0 0 56 56" className="h-14 w-14 overflow-visible" fill="none" xmlns="http://www.w3.org/2000/svg">
                <rect x="8" y="8" width="40" height="40" rx="11" className="fill-outline" transform="translate(2 3)" />
                <rect x="8" y="6" width="40" height="40" rx="11" className="fill-accent-mint stroke-on-surface" strokeWidth="3" />
                <path d="M19 26.5L25.2 32.5L37.5 20" className="stroke-on-surface" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>

            <div className="mx-auto max-w-xl space-y-6 text-center">
              <h2 className="text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-on-surface lg:text-[40px] lg:leading-[46px]">
                See what happens after the scan.
              </h2>
              <p className="text-[16px] leading-[26px] text-on-surface-muted lg:text-[18px] lg:leading-[28px]">
                Try the workflow with a sample prescription, from extraction to a saved medication record.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <Button variant="primary" size="lg" className="rounded-full px-6" onClick={go("/patient" as Route)}>
                  <span>Explore demo</span>
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </Button>
                <a
                  href="#how-it-works"
                  className="inline-flex items-center justify-center rounded-full border border-outline bg-surface-muted px-6 py-3 text-[14px] font-medium text-on-surface transition-colors hover:bg-accent-mint"
                >
                  See how it works
                </a>
              </div>
              <p className="text-[13px] text-on-surface-muted">
                No real prescription needed.
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* 07 — FOOTER (Exact 3-Column Stitch Structure + Registration Dots) */}
      <footer className="border-t border-outline bg-surface">
        <div className="relative mx-auto max-w-6xl border-x border-outline px-6 py-12">
          <span className="absolute -left-1 -top-1 hidden h-2 w-2 rounded-full border border-outline-strong bg-surface lg:block" aria-hidden="true" />
          <span className="absolute -right-1 -top-1 hidden h-2 w-2 rounded-full border border-outline-strong bg-surface lg:block" aria-hidden="true" />
          <span className="absolute -bottom-1 -left-1 hidden h-2 w-2 rounded-full border border-outline-strong bg-surface lg:block" aria-hidden="true" />
          <span className="absolute -bottom-1 -right-1 hidden h-2 w-2 rounded-full border border-outline-strong bg-surface lg:block" aria-hidden="true" />

          <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
            <div className="space-y-3 md:col-span-5">
              <BrandMark />
              <p className="max-w-xs text-[14px] leading-[20px] text-on-surface-muted">
                Turn paper prescriptions into clear digital records, reminders, and shared clinic schedules.
              </p>
            </div>

            <nav aria-label="Footer navigation" className="grid grid-cols-2 gap-6 sm:grid-cols-3 md:col-span-7">
              <div className="space-y-2.5">
                <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-on-surface-muted">
                  Product
                </p>
                <ul className="space-y-1.5 text-[14px] text-on-surface-muted">
                  <li><a href="#demo" className="hover:text-on-surface">Interactive demo</a></li>
                  <li><a href="#how-it-works" className="hover:text-on-surface">How it works</a></li>
                  <li><a href="#for-patients" className="hover:text-on-surface">For patients</a></li>
                  <li><a href="#for-clinics" className="hover:text-on-surface">For clinics</a></li>
                  <li><a href="#faq" className="hover:text-on-surface">FAQ</a></li>
                </ul>
              </div>

              <div className="space-y-2.5">
                <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-on-surface-muted">
                  Workflows
                </p>
                <ul className="space-y-1.5 text-[14px] text-on-surface-muted">
                  <li><a href="#how-it-works" className="hover:text-on-surface">Prescription OCR</a></li>
                  <li><a href="#for-patients" className="hover:text-on-surface">Medication reminders</a></li>
                  <li><a href="#for-patients" className="hover:text-on-surface">Interaction alerts</a></li>
                  <li><a href="#for-clinics" className="hover:text-on-surface">Clinic calendar</a></li>
                </ul>
              </div>

              <div className="space-y-2.5">
                <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-on-surface-muted">
                  Trust &amp; Legal
                </p>
                <ul className="space-y-1.5 text-[14px] text-on-surface-muted">
                  <li><a href="#faq" className="hover:text-on-surface">Privacy</a></li>
                  <li><a href="#faq" className="hover:text-on-surface">Accessibility</a></li>
                  <li><a href="#faq" className="hover:text-on-surface">Contact</a></li>
                </ul>
              </div>
            </nav>
          </div>
        </div>

        <div className="border-t border-outline">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-2 border-x border-outline px-6 py-4 sm:flex-row sm:items-center">
            <p className="text-[12px] font-medium text-on-surface-muted">
              © 2026 Carefolio
            </p>
            <p className="text-[12px] font-medium text-on-surface-muted">
              Interface previews use fictional sample data for demonstration only.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
