import "server-only";
import { getTranslations } from "next-intl/server";
import type { AppLocale } from "@/i18n/routing";
import { formatBytes } from "@/lib/format";
import { intakePdfContent } from "./content";
import { buildIntakePdf } from "./pdf";
import { intakeReference, type IntakeSubmission, type IntakeUpload } from "./queries";
import { readIntakeObject } from "./storage";

/**
 * The PDF of one submission (sheets, agreement, documents), in one language.
 * `full` shows complete tax IDs and bank numbers (staff download only);
 * `embedFiles` appends the uploaded PDFs and images (left out of emails, which
 * only list them).
 */
export async function buildSubmissionPdf(input: {
  submission: IntakeSubmission;
  uploads: IntakeUpload[];
  locale: AppLocale;
  full: boolean;
  embedFiles: boolean;
}): Promise<{ bytes: Uint8Array; fileName: string }> {
  const { submission, uploads, locale, full } = input;
  const t = await getTranslations({ locale, namespace: "Intake" });
  const siteName = (await getTranslations({ locale, namespace: "Metadata" }))("siteName");
  const dateTime = (iso: string) =>
    new Intl.DateTimeFormat(locale === "es" ? "es-US" : "en-US", { dateStyle: "long", timeStyle: "short", timeZone: "America/New_York" }).format(new Date(iso));
  const embeddable = (u: IntakeUpload) => input.embedFiles && (u.mime_type === "application/pdf" || u.mime_type.startsWith("image/"));

  const [signaturePng, spousePng, facePhoto, ...files] = await Promise.all([
    readIntakeObject(submission.signature_path),
    submission.spouse_signature_path ? readIntakeObject(submission.spouse_signature_path) : Promise.resolve(null),
    submission.face_photo_path ? readIntakeObject(submission.face_photo_path) : Promise.resolve(null),
    ...uploads.map((u) => (embeddable(u) ? readIntakeObject(u.storage_path) : Promise.resolve(null))),
  ]);

  const reference = intakeReference(submission.id);
  const translate = (key: string, values?: Record<string, string | number>) => t(key as never, values as never);
  const method = (m: string | null) => t(`signatureMethods.${m ?? "draw"}` as never);
  const bytes = await buildIntakePdf({
    businessName: siteName,
    ...intakePdfContent(translate, { pub135: submission.pub135_acknowledged, agreement: submission.agreement_accepted }),
    data: submission.data,
    full,
    clientName: submission.taxpayer_name,
    reference,
    attachments: uploads.map((u, i) => ({
      name: u.original_name,
      typeLabel: t(`docTypes.${u.doc_type}` as never),
      sizeLabel: formatBytes(u.size_bytes, locale),
      mime: u.mime_type,
      bytes: files[i] ?? null,
    })),
    signature: { name: submission.signer_name, png: signaturePng, method: method(submission.signature_method) },
    spouseSignature: submission.spouse_signer_name
      ? { name: submission.spouse_signer_name, png: spousePng, method: method(submission.spouse_signature_method) }
      : null,
    facePhoto,
    signedAt: dateTime(submission.signed_at),
    signerIp: full ? (submission.signer_ip as string | null) : null,
  });
  return { bytes, fileName: `intake-${submission.tax_year}-${reference}-${locale}.pdf` };
}
