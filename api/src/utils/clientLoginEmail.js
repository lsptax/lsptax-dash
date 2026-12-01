/**
 * Client portal sign-in email. Built in code on purpose: it is not an editable template,
 * so a staff edit can never drop the link or the code.
 */

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildClientLoginEmail({ clientName, code, link, expiresInMinutes }) {
  const name = escapeHtml(clientName || "there");
  const safeLink = escapeHtml(link);
  const safeCode = escapeHtml(code);

  const subject = "Your Lone Star Property Tax sign-in code";
  const htmlContent = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#f6f6f4;font-family:Arial,Helvetica,sans-serif;color:#1f2933;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:8px;">
      <tr>
        <td style="padding:32px;">
          <p style="margin:0 0 16px;font-size:16px;">Hi ${name},</p>
          <p style="margin:0 0 24px;font-size:16px;line-height:1.5;">
            Use the button below to sign in to your Lone Star Property Tax client portal.
          </p>
          <p style="margin:0 0 24px;">
            <a href="${safeLink}" style="display:inline-block;padding:12px 20px;background:#1f3a5f;color:#ffffff;text-decoration:none;border-radius:6px;font-size:16px;">Sign in to your portal</a>
          </p>
          <p style="margin:0 0 8px;font-size:14px;color:#52606d;">Or enter this code on the sign-in page:</p>
          <p style="margin:0 0 24px;font-size:28px;letter-spacing:6px;font-weight:bold;">${safeCode}</p>
          <p style="margin:0;font-size:13px;line-height:1.5;color:#7b8794;">
            The link and the code work once and expire in ${expiresInMinutes} minutes.
            If you did not ask to sign in, you can ignore this email.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, htmlContent };
}
