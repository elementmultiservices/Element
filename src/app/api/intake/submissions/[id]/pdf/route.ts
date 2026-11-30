import { NextResponse, type NextRequest } from "next/server";
import { apiError, authFailure } from "@/lib/api";
import { audit } from "@/lib/audit";
import { authorize } from "@/lib/auth/session";
import { buildSubmissionPdf } from "@/lib/intake/package-pdf";
import { getIntakeSubmission } from "@/lib/intake/queries";
import { isAppLocale } from "@/i18n/routing";
import { rateLimit } from "@/lib/security/rate-limit";
import { requestMeta } from "@/lib/security/request-meta";
import { createClient } from "@/lib/supabase/server";

// Embedding up to 25 attachments can take a while.
export const maxDuration = 60;

/**
 * The complete intake as one PDF (bilingual sheets, then the agreement in
 * English or Spanish, ?lang=en|es, and the attached PDFs/images).
 * Administrators get full tax IDs and bank numbers; the client's own copy
 * shows them masked.
 */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/intake/submissions/[id]/pdf">) {
  const auth = await authorize();
  if (!auth.ok) return authFailure(auth.reason);
  const { ctx } = auth;
  const { id } = await params;
  const lang = request.nextUrl.searchParams.get("lang");
  const locale = isAppLocale(lang) ? lang : ctx.locale;

  const meta = await requestMeta();
  if (!(await rateLimit("intakePdfUser", ctx.userId)).success) return apiError("rate_limited", 429);

  const found = await getIntakeSubmission(await createClient(), id);
  if (!found) return apiError("not_found", 404);
  const { submission, uploads } = found;

  const { bytes, fileName } = await buildSubmissionPdf({ submission, uploads, locale, full: ctx.role === "admin", embedFiles: true });

  await audit(
    {
      actorId: ctx.userId,
      action: "intake.pdf_downloaded",
      targetType: "intake",
      targetId: submission.id,
      metadata: { owner_id: submission.owner_id, lang: locale },
    },
    meta,
  );

  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
