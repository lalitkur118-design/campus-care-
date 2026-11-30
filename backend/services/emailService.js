
import nodemailer from 'nodemailer';
import { logger } from '../lib/logger.js';

let override = null;
let transporter = null;

// Tests can inject a fake email provider.
export function setEmailProvider(fn) {
  override = fn;
  transporter = null;
}

// Check whether email configuration is available.
export function emailConfigured() {
  return Boolean(
    override ||
    (
      process.env.SMTP_HOST &&
      process.env.SMTP_USER &&
      process.env.SMTP_PASS
    )
  );
}

// Create SMTP transporter only when required.
function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',

      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
      },

      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000
    });
  }

  return transporter;
}

// Send an email using the configured provider.
export async function sendEmail({
  to,
  subject,
  text,
  html,
  messageId
}) {
  if (!emailConfigured()) {
    logger?.warn?.({
      msg: 'email delivery skipped; SMTP not configured',
      provider: 'smtp'
    });

    return {
      sent: false,
      permanent: false,
      error: 'Email provider is not configured'
    };
  }

  try {
    // Injected provider for automated tests.
    if (override) {
      const info = await override({
        to,
        subject,
        text,
        html
      });

      logger?.info?.({
        msg: 'email accepted by provider',
        provider: 'test'
      });

      return {
        sent: true,
        messageId: info?.messageId || ''
      };
    }

    const from =
      `"${process.env.SMTP_FROM_NAME || 'Campus Care'}" ` +
      `<${process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER}>`;

    const info = await getTransporter().sendMail({
      from,
      to,
      subject,
      text,
      html,
      ...(messageId
        ? {
            headers: {
              'X-Campus-Care-Event': messageId
            }
          }
        : {})
    });

    logger?.info?.({
      msg: 'email accepted by SMTP provider',
      provider: 'smtp',
      messageId: info.messageId,
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587)
    });

    return {
      sent: true,
      messageId: info.messageId
    };

  } catch (error) {
    const permanent =
      typeof error.responseCode === 'number' &&
      error.responseCode >= 500 &&
      error.responseCode < 600;

    // Keep the diagnostic message for internal retry tracking.
    // Do not return this internal error directly from public API routes.
    const safeError = String(
      error.message || 'Email delivery failed'
    )
      .replace(/[\r\n]/g, ' ')
      .slice(0, 300);

    logger?.error?.({
      msg: 'email delivery failed',
      provider: 'smtp',
      errorName: error.name || 'Error',
      errorCode: error.code || 'UNKNOWN',
      responseCode: error.responseCode || null,
      command: error.command || 'UNKNOWN',
      permanent,
      host: process.env.SMTP_HOST || 'not-configured',
      port: Number(process.env.SMTP_PORT || 587)
    });

    return {
      sent: false,
      permanent,
      error: safeError
    };
  }
}

// Escape HTML values before inserting them into email templates.
export function escapeHtml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    character => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[character]
  );
}

// Generate a reusable HTML email template.
export function renderEmail({
  heading,
  message,
  link,
  linkLabel = 'Open in Campus Care'
}) {
  const button = link
    ? `
      <p style="margin:20px 0 0">
        <a
          href="${escapeHtml(link)}"
          style="
            background:#0b5fff;
            color:#fff;
            padding:10px 18px;
            border-radius:8px;
            text-decoration:none;
            font-weight:600
          "
        >
          ${escapeHtml(linkLabel)}
        </a>
      </p>
    `
    : '';

  return `
    <div style="
      font-family:Arial,sans-serif;
      max-width:560px;
      margin:auto;
      padding:20px
    ">
      <h2 style="
        color:#0b2a6f;
        margin:0 0 12px
      ">
        Campus Care
      </h2>

      <div style="
        border:1px solid #e3e8ef;
        border-radius:10px;
        padding:20px
      ">
        <h3 style="margin:0 0 10px">
          ${escapeHtml(heading)}
        </h3>

        <p style="
          color:#444;
          line-height:1.5;
          white-space:pre-line
        ">
          ${escapeHtml(message)}
        </p>

        ${button}
      </div>
    </div>
  `;
}
