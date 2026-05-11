// Brevo (formerly Sendinblue) — HTTP-based email, works on Vercel.
// Free tier: 300 emails/day. No custom domain required.
// Setup: sign up at brevo.com → Settings → Senders & IPs → add + verify your Gmail
//        then grab your API key from Settings → API Keys

const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";

const brevoSend = async ({ to, subject, html }) => {
  const res = await fetch(BREVO_API_URL, {
    method: "POST",
    headers: {
      "api-key": process.env.BREVO_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      sender: {
        name: process.env.EMAIL_SENDER_NAME || "Plavist",
        email: process.env.EMAIL_USER,
      },
      to: [{ email: to }],
      subject,
      htmlContent: html,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Brevo API error ${res.status}: ${body}`);
  }
};

export const sendOtpEmail = async (email, otp, name = "") => {
  await brevoSend({
    to: email,
    subject: "Your Plavist Verification Code",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #007bff;">🔐 Email Verification</h2>
        ${name ? `<p>Hi ${name},</p>` : "<p>Hi,</p>"}
        <p>Your verification code is:</p>
        <div style="text-align: center; margin: 30px 0;">
          <span style="display:inline-block;padding:15px 30px;background-color:#007bff;color:#fff;border-radius:5px;font-weight:bold;font-size:24px;letter-spacing:6px;">
            ${otp}
          </span>
        </div>
        <p style="color: #666; font-size: 14px;">
          This code will expire in 10 minutes. If you didn't request this, please ignore this email.
        </p>
      </div>
    `,
  });
};

export const sendInterviewInviteEmail = async ({
  to,
  candidateName,
  jobTitle,
  interviewUrl,
}) => {
  await brevoSend({
    to,
    subject: `AI Interview Invitation - ${jobTitle}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #007bff;">🎉 Congratulations! You've been shortlisted</h2>
        <p>Dear ${candidateName},</p>
        <p>We're excited to inform you that your application for <strong>${jobTitle}</strong> has been shortlisted!</p>
        <p>Please complete your AI interview by clicking the button below:</p>
        <div style="text-align: center; margin: 30px 0;">
          <a href="${interviewUrl}"
             style="display:inline-block;padding:15px 30px;background-color:#007bff;color:#fff;text-decoration:none;border-radius:5px;font-weight:bold;">
            Start AI Interview
          </a>
        </div>
        <p style="color: #666; font-size: 14px;">
          This link will remain active for 7 days. The interview typically takes 15-20 minutes.
        </p>
        <p>Good luck!</p>
      </div>
    `,
  });
};

export const sendInterviewCompleteEmail = async ({
  to,
  candidateName,
  jobTitle,
  companyName,
  timeTaken,
}) => {
  await brevoSend({
    to,
    subject: `Interview Completed — ${jobTitle}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #007bff;">Interview Completed</h2>
        <p>Dear ${candidateName},</p>
        <p>Thank you for completing your AI interview for <strong>${jobTitle}</strong>.</p>
        ${timeTaken ? `<p>Time taken: <strong>${timeTaken} minutes</strong></p>` : ""}
        <p>Your responses are being analyzed by our AI. You will hear back from the hiring team soon.</p>
        <p>Best regards,<br/>${companyName || "The Hiring Team"}</p>
      </div>
    `,
  });
};

export const sendGeneralInterviewInviteEmail = async ({
  to,
  candidateName,
  interviewUrl,
}) => {
  await brevoSend({
    to,
    subject: "Complete Your General Interview - Plavist",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #007bff;">👋 Welcome to Plavist!</h2>
        <p>Hi ${candidateName},</p>
        <p>Thank you for creating your profile. To unlock job applications and enter the talent pool, you must complete your <strong>General Interview</strong>.</p>
        <p>This interview takes about 15-20 minutes and tests communication + basic problem-solving skills.</p>
        
        <div style="text-align: center; margin: 30px 0;">
          <a href="${interviewUrl}"
             style="display:inline-block;padding:15px 30px;background-color:#007bff;color:#fff;text-decoration:none;border-radius:5px;font-weight:bold;">
            Start General Interview
          </a>
        </div>

        <p style="color: #666; font-size: 14px;">
          This link is valid for 7 days. You can also access it from your dashboard anytime.
        </p>
        <p>Good luck!</p>
      </div>
    `,
  });
};
