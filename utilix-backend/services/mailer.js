import dotenv from "dotenv";
import nodemailer from "nodemailer";

dotenv.config();

const MAIL_USER = process.env.MAIL_USER;
const MAIL_PASSWORD = process.env.MAIL_PASSWORD;
const MAIL_FROM = process.env.MAIL_FROM || MAIL_USER;

let transport = null;

if (MAIL_USER && MAIL_PASSWORD) {
  transport = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: {
      user: MAIL_USER,
      pass: MAIL_PASSWORD
    }
  });
  console.log("Email transport configured for:", MAIL_USER);
} else {
  console.warn("MAIL_USER or MAIL_PASSWORD not configured. Email features disabled. Set these env vars to enable email notifications.");
}

export async function sendMail({ to, subject, text, html }) {
  if (!transport) {
    console.warn(`[Email Skipped] Would send to ${to}: ${subject}`);
    return { accepted: [to], messageId: "skipped-no-transport" };
  }
  
  const message = {
    from: MAIL_FROM,
    to,
    subject,
    text,
    html
  };

  return transport.sendMail(message);
}

export async function sendAdminNotification(newUser) {
  const adminEmail = process.env.ADMIN_EMAIL;
  if (!adminEmail) {
    console.warn("ADMIN_EMAIL is not configured, skipping admin notification.");
    return;
  }

  if (!transport) {
    console.warn(`[Admin Notification Skipped] Would notify ${adminEmail} about ${newUser.email}`);
    return;
  }

  const subject = `UTILIX Alert: New registration for ${newUser.email}`;
  const html = `
    <p>A new user has registered on the UTILIX backend.</p>
    <ul>
      <li><strong>Email:</strong> ${newUser.email}</li>
      <li><strong>Role:</strong> ${newUser.role}</li>
      <li><strong>Registered At:</strong> ${new Date().toISOString()}</li>
    </ul>
  `;
  const text = `A new user registered: email=${newUser.email}, role=${newUser.role}`;

  return sendMail({ to: adminEmail, subject, text, html });
}
