import "server-only";
import type { ReactElement } from "react";
import { render } from "@react-email/render";
import { Resend } from "resend";
import { isProduction, serverEnv } from "@/lib/env";

export type EmailAttachment = { filename: string; content: Uint8Array };
export type SendEmailInput = { to: string; subject: string; react: ReactElement; attachments?: EmailAttachment[] };

/**
 * Sends a transactional email through Resend. In development without an API
 * key, the plain-text version is printed to the server console instead (so
 * links can be tested locally); serverEnv() forbids this in production.
 */
export async function sendEmail({ to, subject, react, attachments }: SendEmailInput): Promise<boolean> {
  const env = serverEnv();

  if (!env.RESEND_API_KEY) {
    if (isProduction) return false;
    const text = await render(react, { plainText: true });
    const files = attachments?.length ? `\n[attachments: ${attachments.map((a) => `${a.filename} (${a.content.byteLength} bytes)`).join(", ")}]` : "";
    console.info(`\n[email:dev] subject="${subject}"\n${text}${files}\n`);
    return true;
  }

  try {
    const resend = new Resend(env.RESEND_API_KEY);
    const { error } = await resend.emails.send({
      from: env.EMAIL_FROM,
      to,
      subject,
      react,
      ...(attachments?.length ? { attachments: attachments.map((a) => ({ filename: a.filename, content: Buffer.from(a.content) })) } : {}),
    });
    if (error) {
      console.error(`[email] send failed: ${error.name} — ${error.message}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[email] send threw: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}
