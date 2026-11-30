import "server-only";
import { createElement } from "react";
import { getTranslations } from "next-intl/server";
import type { AppLocale } from "@/i18n/routing";
import { serverEnv } from "@/lib/env";
import { buildSubmissionPdf } from "@/lib/intake/package-pdf";
import { intakeReference, type IntakeSubmission, type IntakeUpload } from "@/lib/intake/queries";
import { normalizeIntakeData } from "@/lib/intake/schema";
import { createAdminClient } from "@/lib/supabase/admin";
import { ActionEmail } from "./templates/action-email";
import { sendEmail } from "./send";

/**
 * Copies of a new intake form, sent right after it is stored:
 * - the office inbox (INTAKE_INBOX) gets one email in English and Spanish
 *   with the PDF in both languages;
 * - the person who filled it in gets one email in the language they chose,
 *   with the PDF in that language.
 * Both PDFs hide Social Security and bank account numbers (only the last four
 * digits) and list the uploaded documents without attaching them; staff see
 * everything in the admin panel.
 */
export async function sendIntakeEmails(submissionId: string): Promise<void> {
  const admin = createAdminClient();
  const { data: row } = await admin.from("intake_submissions").select("*").eq("id", submissionId).maybeSingle();
  if (!row) return;
  const { data: uploadRows } = await admin
    .from("intake_uploads")
    .select("id, doc_type, original_name, mime_type, size_bytes, storage_path, created_at")
    .eq("submission_id", submissionId)
    .order("created_at", { ascending: true });
  const submission = { ...(row as IntakeSubmission), data: normalizeIntakeData((row as IntakeSubmission).data) };
  const uploads: IntakeUpload[] = uploadRows ?? [];

  const pdf = (locale: AppLocale) => buildSubmissionPdf({ submission, uploads, locale, full: false, embedFiles: false });
  const [en, es] = await Promise.all([pdf("en"), pdf("es")]);
  const files = { en, es };

  const results = await Promise.allSettled([sendOfficeCopy(submission, uploads.length, files), sendClientCopy(submission, files)]);
  for (const r of results) if (r.status === "rejected") console.error("[intake] email copy failed");
}

export type Pdfs = Record<AppLocale, { bytes: Uint8Array; fileName: string }>;
/** Typed text never reaches headers with line breaks. */
const oneLine = (v: string) => v.replace(/[\r\n\t]+/g, " ").slice(0, 80);
const siteUrl = () => serverEnv().NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");

/** `to` overrides the office inbox (test sends). */
export async function sendOfficeCopy(submission: IntakeSubmission, documents: number, files: Pdfs, to?: string) {
  const env = serverEnv();
  const reference = intakeReference(submission.id);
  const data = submission.data;
  const [en, es] = await Promise.all([
    getTranslations({ locale: "en", namespace: "Email" }),
    getTranslations({ locale: "es", namespace: "Email" }),
  ]);
  const both = (key: string, values?: Record<string, string | number>) => [en(key as never, values as never), es(key as never, values as never)] as const;

  const body = (t: typeof en) => {
    const sheets = [
      t("intakeNotice.sheetsMain"),
      ...(data.scheduleE ? [t("intakeNotice.sheetE")] : []),
      ...(data.businesses.length ? [t("intakeNotice.sheetC", { count: data.businesses.length })] : []),
    ].join(", ");
    return t("intakeNotice.body", {
      name: submission.taxpayer_name,
      year: submission.tax_year,
      reference,
      source: t(submission.owner_id ? "intakeNotice.sourceAccount" : "intakeNotice.sourcePublic"),
      language: data.preferredLanguage === "es" ? "Español / Spanish" : "English / Inglés",
      sheets,
      documents,
    });
  };
  const pair = (values: readonly [string, string], sep = " / ") => values.join(sep);

  const react = createElement(ActionEmail, {
    locale: "es",
    preview: pair(both("intakeNotice.preview"), " · "),
    heading: pair(both("intakeNotice.heading")),
    greeting: "Hello / Hola:",
    body: `${body(en)}\n\n— Español —\n\n${body(es)}`,
    ctaLabel: pair(both("intakeNotice.cta")),
    ctaUrl: `${siteUrl()}/es/admin/intake/${submission.id}`,
    linkFallback: pair(both("linkFallback"), "\n"),
    automatedNotice: pair(both("automatedNotice"), "\n"),
    footerAddress: es("footerAddress"),
  });

  await sendEmail({
    to: to ?? env.INTAKE_INBOX,
    subject: `${es("intakeNotice.subject", { name: oneLine(submission.taxpayer_name), reference })} | Element`,
    react,
    attachments: [
      { filename: files.en.fileName, content: files.en.bytes },
      { filename: files.es.fileName, content: files.es.bytes },
    ],
  });
}

/** `override` replaces the typed address (test sends). */
export async function sendClientCopy(submission: IntakeSubmission, files: Pdfs, override?: string) {
  const to = override ?? submission.contact_email;
  if (!to) return;
  const locale: AppLocale = submission.data.preferredLanguage === "es" ? "es" : "en";
  const t = await getTranslations({ locale, namespace: "Email" });
  const reference = intakeReference(submission.id);
  const name = oneLine(submission.data.taxpayer.firstName.trim());
  const account = Boolean(submission.owner_id);

  const react = createElement(ActionEmail, {
    locale,
    preview: t("intakeAck.preview"),
    heading: t("intakeAck.heading"),
    greeting: name ? t("intakeAck.greeting", { name }) : t("intakeAck.greetingFallback"),
    body: t("intakeAck.body", { year: submission.tax_year, reference }),
    ctaLabel: t(account ? "intakeAck.ctaAccount" : "intakeAck.cta"),
    ctaUrl: account ? `${siteUrl()}/${locale}/dashboard/intake/${submission.id}` : `${siteUrl()}/${locale}`,
    ignore: t("intakeAck.ignore"),
    linkFallback: t("linkFallback"),
    automatedNotice: t("automatedNotice"),
    footerAddress: t("footerAddress"),
  });

  await sendEmail({
    to,
    subject: `${t("intakeAck.subject", { reference })} | Element`,
    react,
    attachments: [{ filename: files[locale].fileName, content: files[locale].bytes }],
  });
}
