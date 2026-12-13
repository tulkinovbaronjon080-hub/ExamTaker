import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { studentEmail } from "./students";

/**
 * Sends email from the university's own Google account (or any SMTP server):
 * SMTP_USER + SMTP_PASS, and optionally SMTP_HOST, SMTP_PORT, STUDENT_EMAIL_DOMAIN. See README, "Results by email".
 */
export const mailConfigured = () => Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);

export const addressOf = (login: string) => studentEmail(login, process.env.STUDENT_EMAIL_DOMAIN || "npuu.uz");

let transport: Transporter | null = null;
function mailer(): Transporter {
  const port = Number(process.env.SMTP_PORT) || 465;
  transport ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port,
    secure: port === 465,
    // Google shows app passwords in groups of four; the spaces are not part of them.
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS?.replace(/\s+/g, "") },
    connectionTimeout: 15_000,
    socketTimeout: 30_000,
  });
  return transport;
}

/** Why nothing can be sent at all now: the password is refused, or the account's daily limit is reached. */
export type MailStop = "auth" | "limit";

export function mailStop(e: unknown): MailStop | null {
  const { code, response } = (e ?? {}) as { code?: string; response?: string };
  if (code === "EAUTH") return "auth";
  return /5\.4\.5|limit exceeded|4\.2\.1|4\.7\.28/i.test(response ?? "") ? "limit" : null;
}

export async function sendMail(to: string, mail: { subject: string; html: string; text: string }): Promise<void> {
  await mailer().sendMail({ from: { name: "English Exam Platform", address: process.env.SMTP_USER! }, to, ...mail });
}
