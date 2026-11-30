import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { IntakeForm } from "@/components/intake/intake-form";
import { PageHeader } from "@/components/layout/page-header";
import { clientMessages } from "@/i18n/client-messages";
import { toLocale } from "@/i18n/routing";
import { requireAdmin } from "@/lib/auth/session";
import { getIntakeSubmission, intakeReference } from "@/lib/intake/queries";
import { taxYearOptions } from "@/lib/intake/schema";
import { pageMetadata } from "@/lib/seo";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/intake/[id]/edit">): Promise<Metadata> {
  const { locale, id } = await params;
  return pageMetadata({ locale: toLocale(locale), path: `/admin/intake/${id}/edit`, page: "adminIntake", noIndex: true });
}

/** Staff correct the answers of a submitted form (signatures and documents stay as they are). */
export default async function AdminIntakeEditPage({ params }: PageProps<"/[locale]/admin/intake/[id]/edit">) {
  const { locale, id } = await params;
  setRequestLocale(toLocale(locale));
  await requireAdmin();
  const t = await getTranslations();

  const found = await getIntakeSubmission(await createClient(), id);
  if (!found) notFound();
  const { submission } = found;
  const reference = intakeReference(submission.id);
  // The form's own year stays available even when it is no longer offered to new forms.
  const taxYears = [...new Set([...taxYearOptions(), submission.data.taxYear])].sort((a, b) => b - a);
  const t0 = submission.data.taxpayer;

  return (
    <>
      <PageHeader
        title={t("Admin.intake.correctTitle", { name: submission.taxpayer_name })}
        description={t("Admin.intake.correctDescription", { reference })}
        breadcrumbs={[
          { label: t("Panel.adminTitle"), href: "/admin" },
          { label: t("Panel.admin.intake"), href: "/admin/intake" },
          { label: reference, href: `/admin/intake/${submission.id}` },
          { label: t("Admin.intake.correct") },
        ]}
      />
      <div className="max-w-6xl">
        {/* The admin layout only sends the Admin texts to the browser; the form needs the Intake texts too. */}
        <NextIntlClientProvider messages={await clientMessages("Admin", "Panel", "Profile", "Upload", "Intake")}>
          <IntakeForm
            taxYears={taxYears}
            defaults={{ firstName: t0.firstName, lastName: t0.lastName, email: t0.email }}
            correction={{ id: submission.id, version: submission.correction_count, data: submission.data }}
          />
        </NextIntlClientProvider>
      </div>
    </>
  );
}
