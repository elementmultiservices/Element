/**
 * Helpers for the public business details. The values themselves are edited by
 * administrators (site_settings, see src/lib/site-settings.ts); links fall back
 * to the question form on the location page while a value is missing.
 */

export const CONTACT_FALLBACK = "/location#contact-form";

export const isExternal = (href: string) => /^(https?:|tel:|mailto:)/.test(href);

/** "+1 (917) 890-0892" -> "tel:+19178900892". */
export function phoneHrefFor(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, "");
  return digits.replace(/\D/g, "").length >= 7 ? `tel:${digits}` : CONTACT_FALLBACK;
}

export function whatsappHrefFor(whatsapp: string): string {
  const digits = whatsapp.replace(/\D/g, "");
  return digits.length >= 7 ? `https://wa.me/${digits}` : CONTACT_FALLBACK;
}

/** "19178900892" -> "+1 (917) 890-0892"; other countries -> "+<digits>". */
export function whatsappDisplayFor(whatsapp: string): string {
  const digits = whatsapp.replace(/\D/g, "");
  if (digits.length < 7) return "";
  const us = /^1(\d{3})(\d{3})(\d{4})$/.exec(digits);
  return us ? `+1 (${us[1]}) ${us[2]}-${us[3]}` : `+${digits}`;
}

/** Splits a multi-line field into its non-empty lines. */
export function lines(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}
