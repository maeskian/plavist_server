/**
 * Test Brevo API key + sender. Run: node scripts/test-brevo.js your@email.com
 */
import "../src/config/loadEnv.js";
import { assertBrevoConfigured } from "../src/services/mail.service.js";

const to = process.argv[2];
if (!to) {
  console.error("Usage: node scripts/test-brevo.js recipient@email.com");
  process.exit(1);
}

assertBrevoConfigured();

const key = process.env.BREVO_API_KEY.trim();
const sender = process.env.EMAIL_USER.trim();

console.log("Sender:", sender);
console.log("API key prefix:", key.slice(0, 12) + "...");

const res = await fetch("https://api.brevo.com/v3/smtp/email", {
  method: "POST",
  headers: {
    "api-key": key,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    sender: { name: process.env.EMAIL_SENDER_NAME || "Plavist", email: sender },
    to: [{ email: to }],
    subject: "Plavist Brevo test",
    htmlContent: "<p>If you received this, Brevo is configured correctly.</p>",
  }),
});

const body = await res.text();
if (!res.ok) {
  console.error("FAILED", res.status, body);
  process.exit(1);
}
console.log("SUCCESS — check inbox for", to);
console.log(body);
