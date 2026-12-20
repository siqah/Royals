import type { AppConfig } from './config';

export async function sendMail(config: AppConfig, to: string, subject: string, text: string) {
  if (!config.smtpHost) {
    if (!config.isProduction) {
      console.log(`Mail not sent (${subject}) to ${to}: ${text}`);
    }
    return false;
  }
  const nodemailer = await import('nodemailer');
  const transport = nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpPort === 465,
    auth: config.smtpUser ? { user: config.smtpUser, pass: config.smtpPass } : undefined,
  });
  await transport.sendMail({
    from: config.smtpFrom || 'Grenel Boutique <info@royals.co.ke>',
    to,
    subject,
    text,
  });
  return true;
}
