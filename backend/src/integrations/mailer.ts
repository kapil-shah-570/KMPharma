import nodemailer from "nodemailer"
import { env, isTest } from "../config/env.js"
import { logger } from "../lib/logger.js"

const transport = isTest ? nodemailer.createTransport({ jsonTransport: true }) : nodemailer.createTransport(env.SMTP_URL)

/** Attachments travel through the job queue as JSON, so content is base64. */
export interface MailAttachment { filename: string; contentBase64: string; contentType: string }

export async function sendMail(to: string, subject: string, text: string, html?: string, attachments?: MailAttachment[]) {
  const info = await transport.sendMail({ from: env.MAIL_FROM, to, subject, text, html, attachments: attachments?.map((a) => ({ filename: a.filename, content: Buffer.from(a.contentBase64, "base64"), contentType: a.contentType })) })
  logger.debug({ to, subject, id: info.messageId }, "mail sent")
}
