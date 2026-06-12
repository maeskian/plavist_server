// Plavist Email Service — minimal monochrome templates (matches plavist_client)
// Brevo API: brevo.com → verified sender → BREVO_API_KEY + EMAIL_USER in .env

import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";
const __dirname = dirname(fileURLToPath(import.meta.url));

/** Monochrome palette — plavist_client dark default (no white surfaces) */
const BRAND = {
  bg: "#0a0a0a",
  card: "#141414",
  text: "#f5f5f5",
  muted: "#a3a3a3",
  border: "#2a2a2a",
  surface: "#1c1c1c",
  button: "#f5f5f5",
  buttonText: "#0a0a0a",
  buttonGhost: "#141414",
  buttonGhostText: "#f5f5f5",
};

const getFrontendUrl = () =>
  (process.env.FRONTEND_URL || "https://plavist.com").replace(/\/$/, "");

/** White logo (plavist_client default dark theme) — inlined for email clients */
let _logoDataUri = null;
function getLogoDataUri() {
  if (_logoDataUri) return _logoDataUri;
  try {
    const svgPath = join(__dirname, "../../assets/plavist-logo.svg");
    const svg = readFileSync(svgPath, "utf8").replace(/\s+/g, " ").trim();
    _logoDataUri = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
  } catch {
    _logoDataUri = `${getFrontendUrl()}/logos/white.svg`;
  }
  return _logoDataUri;
}

const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const currentYear = () => new Date().getFullYear();

// ============================================================================
// Layout primitives
// ============================================================================

function emailHeader() {
  const logoSrc = getLogoDataUri();
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 28px 0;">
      <tr>
        <td align="left" style="padding:0;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0">
            <tr>
              <td style="padding:0 10px 0 0; vertical-align:middle;">
                <img src="${logoSrc}" alt="" width="28" height="31" style="display:block;border:0;outline:none;" />
              </td>
              <td style="vertical-align:middle;">
                <span style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;font-weight:600;letter-spacing:-0.02em;color:${BRAND.text};">Plavist</span>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>`;
}

function emailEyebrow(text) {
  if (!text) return "";
  return `<p style="margin:0 0 8px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:11px;font-weight:500;letter-spacing:0.12em;text-transform:uppercase;color:${BRAND.muted};">${escapeHtml(text)}</p>`;
}

function emailTitle(text) {
  return `<h1 style="margin:0 0 20px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:22px;font-weight:600;letter-spacing:-0.03em;line-height:1.25;color:${BRAND.text};">${escapeHtml(text)}</h1>`;
}

function emailParagraph(html) {
  return `<p style="margin:0 0 16px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.65;color:${BRAND.text};">${html}</p>`;
}

function emailMuted(html) {
  return `<p style="margin:0 0 16px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.6;color:${BRAND.muted};">${html}</p>`;
}

function emailDivider() {
  return `<hr style="border:none;border-top:1px solid ${BRAND.border};margin:28px 0;" />`;
}

function emailButton(href, label, variant = "primary") {
  const isPrimary = variant === "primary";
  const bg = isPrimary ? BRAND.button : BRAND.buttonGhost;
  const color = isPrimary ? BRAND.buttonText : BRAND.buttonGhostText;
  const border = isPrimary ? "none" : `1px solid ${BRAND.border}`;
  return `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0;">
      <tr>
        <td style="border-radius:6px;background:${bg};border:${border};">
          <a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;font-weight:600;color:${color};text-decoration:none;line-height:1;">${escapeHtml(label)}</a>
        </td>
      </tr>
    </table>`;
}

function emailPanel(innerHtml) {
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0;background:${BRAND.surface};border:1px solid ${BRAND.border};border-radius:8px;">
      <tr>
        <td style="padding:18px 20px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.6;color:${BRAND.text};">
          ${innerHtml}
        </td>
      </tr>
    </table>`;
}

function emailList(items, ordered = false) {
  const tag = ordered ? "ol" : "ul";
  const lis = items
    .map(
      (item) =>
        `<li style="margin:0 0 8px 0;font-size:14px;line-height:1.55;color:${BRAND.text};">${item}</li>`,
    )
    .join("");
  return `<${tag} style="margin:0 0 16px 0;padding-left:20px;">${lis}</${tag}>`;
}

function emailMetaTable(rows) {
  const trs = rows
    .map(
      ([label, value], i) => `
      <tr>
        <td style="padding:10px 0;${i < rows.length - 1 ? `border-bottom:1px solid ${BRAND.border};` : ""}font-size:11px;font-weight:500;letter-spacing:0.06em;text-transform:uppercase;color:${BRAND.muted};width:40%;">${escapeHtml(label)}</td>
        <td style="padding:10px 0;${i < rows.length - 1 ? `border-bottom:1px solid ${BRAND.border};` : ""}font-size:14px;font-weight:500;color:${BRAND.text};text-align:right;">${value}</td>
      </tr>`,
    )
    .join("");
  return emailPanel(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${trs}</table>`,
  );
}

function emailOtpBlock(otp) {
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0;">
      <tr>
        <td align="center" style="padding:20px 24px;background:${BRAND.surface};border:1px solid ${BRAND.border};border-radius:8px;">
          <span style="font-family:ui-monospace,'SF Mono',Menlo,Consolas,monospace;font-size:32px;font-weight:600;letter-spacing:0.35em;color:${BRAND.text};">${escapeHtml(otp)}</span>
        </td>
      </tr>
    </table>`;
}

function emailFooter(note = "") {
  const support = process.env.SUPPORT_EMAIL || "hello@plavist.com";
  const site = getFrontendUrl();
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:32px;border-top:1px solid ${BRAND.border};">
      <tr>
        <td style="padding:24px 0 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:1.6;color:${BRAND.muted};text-align:center;">
          ${note ? `<p style="margin:0 0 12px 0;">${escapeHtml(note)}</p>` : ""}
          <p style="margin:0 0 8px 0;">
            <a href="${site}" style="color:${BRAND.text};text-decoration:none;font-weight:500;">plavist.com</a>
            &nbsp;&middot;&nbsp;
            <a href="mailto:${support}" style="color:${BRAND.muted};text-decoration:underline;">${escapeHtml(support)}</a>
          </p>
          <p style="margin:0;">&copy; ${currentYear()} Plavist. AI-powered hiring.</p>
        </td>
      </tr>
    </table>`;
}

/**
 * @param {{ eyebrow?: string, title: string, bodyHtml: string, footerNote?: string }} opts
 */
function emailLayout({ eyebrow, title, bodyHtml, footerNote }) {
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="dark" />
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:${BRAND.bg};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.bg};">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:${BRAND.card};border:1px solid ${BRAND.border};border-radius:10px;">
          <tr>
            <td style="padding:36px 32px 32px 32px;">
              ${emailHeader()}
              ${emailEyebrow(eyebrow)}
              ${emailTitle(title)}
              ${bodyHtml}
              ${emailFooter(footerNote)}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

// ============================================================================
// Brevo transport
// ============================================================================

const getBrevoApiKey = () => {
  const key = process.env.BREVO_API_KEY?.trim();
  if (!key) {
    throw new Error(
      "BREVO_API_KEY is missing. Add it to plavist_sever/.env and restart the server.",
    );
  }
  if (!key.startsWith("xkeysib-")) {
    throw new Error(
      "BREVO_API_KEY must start with xkeysib- (create it in Brevo → SMTP & API → API keys).",
    );
  }
  return key;
};

const getSenderEmail = () => {
  const email = process.env.EMAIL_USER?.trim();
  if (!email) {
    throw new Error(
      "EMAIL_USER is missing. Use a sender email verified in Brevo → Senders.",
    );
  }
  return email;
};

const brevoSend = async ({ to, subject, html, replyTo }) => {
  const apiKey = getBrevoApiKey();
  const senderEmail = getSenderEmail();

  const payload = {
    sender: {
      name: process.env.EMAIL_SENDER_NAME || "Plavist",
      email: senderEmail,
    },
    to: [{ email: to }],
    subject,
    htmlContent: html,
  };

  if (replyTo) {
    payload.replyTo = { email: replyTo };
  }

  const res = await fetch(BREVO_API_URL, {
    method: "POST",
    headers: {
      "api-key": apiKey,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const body = await res.text();
    console.error(`Brevo Error ${res.status}:`, body);
    if (res.status === 401) {
      throw new Error(
        "Brevo rejected the API key (401). In Brevo: SMTP & API → API Keys → create a new key, paste into BREVO_API_KEY, restart server. Also verify EMAIL_USER as a sender.",
      );
    }
    throw new Error(`Email failed: ${res.status}`);
  }
};

export const assertBrevoConfigured = () => {
  getBrevoApiKey();
  getSenderEmail();
  return true;
};

// ============================================================================
// 1. OTP / Email verification
// ============================================================================
export const sendOtpEmail = async (
  email,
  otp,
  name = "",
  userType = "candidate",
) => {
  const isRecruiter = userType === "recruiter";
  const greeting = name ? `Hi ${escapeHtml(name)},` : "Hi,";
  const intro = isRecruiter
    ? "Use the verification code below to confirm your recruiter account and continue setup."
    : "Use the verification code below to confirm your email and access your Plavist account.";

  const body = `
    ${emailParagraph(greeting)}
    ${emailParagraph(intro)}
    ${emailOtpBlock(otp)}
    ${emailMuted("This code expires in <strong>10 minutes</strong>.")}
    ${emailPanel(
      "<strong style=\"font-weight:600;\">Security</strong><br /><span style=\"color:" +
        BRAND.muted +
        ';">Never share this code. Plavist will never ask for it by phone or chat.</span>',
    )}
  `;

  await brevoSend({
    to: email,
    subject: "Your Plavist verification code",
    html: emailLayout({
      eyebrow: isRecruiter ? "Recruiter account" : "Account verification",
      title: "Verify your email",
      bodyHtml: body,
      footerNote: isRecruiter ? "Recruiter portal" : "Candidate portal",
    }),
  });
};

// ============================================================================
// 2. Job-specific interview invitation
// ============================================================================
export const sendInterviewInviteEmail = async ({
  to,
  candidateName,
  jobTitle,
  companyName = "the company",
  interviewUrl,
  scheduledAt,
  jobDescription,
}) => {
  const scheduledBlock = scheduledAt
    ? emailMetaTable([["Scheduled", escapeHtml(new Date(scheduledAt).toLocaleString())]])
    : "";

  const jobSnippet =
    jobDescription && jobDescription.length > 0
      ? emailMuted(
          escapeHtml(
            jobDescription.slice(0, 280) +
              (jobDescription.length > 280 ? "…" : ""),
          ),
        )
      : "";

  const body = `
    ${emailParagraph(`Hi <strong>${escapeHtml(candidateName)}</strong>,`)}
    ${emailParagraph(
      `You have been shortlisted for <strong>${escapeHtml(jobTitle)}</strong> at <strong>${escapeHtml(companyName)}</strong>. The next step is a short AI-powered interview on Plavist.`,
    )}
    ${scheduledBlock}
    ${jobSnippet}
    ${emailPanel(
      "<strong style=\"font-weight:600;\">Interview details</strong><br />" +
        '<span style="color:' +
        BRAND.muted +
        ';">Duration about 15–20 minutes · Voice and text · Stable connection recommended</span>',
    )}
    ${emailButton(interviewUrl, "Start interview")}
    ${emailDivider()}
    ${emailParagraph("<strong>Before you begin</strong>")}
    ${emailList([
      "Use a quiet space with a reliable internet connection",
      "Allow camera and microphone access when prompted",
      "Keep your resume nearby for reference",
      "Answer naturally — the AI evaluates clarity and substance",
    ])}
    ${emailMuted("Your interview link stays active for <strong>7 days</strong>.")}
  `;

  await brevoSend({
    to,
    subject: `Interview invitation — ${jobTitle}`,
    html: emailLayout({
      eyebrow: "Interview",
      title: "You are shortlisted",
      bodyHtml: body,
    }),
  });
};

// ============================================================================
// 3. General interview invitation (talent pool)
// ============================================================================
export const sendGeneralInterviewInviteEmail = async ({
  to,
  candidateName,
  interviewUrl,
}) => {
  const body = `
    ${emailParagraph(`Hi <strong>${escapeHtml(candidateName)}</strong>,`)}
    ${emailParagraph(
      "Complete your general assessment interview to join the Plavist talent pool and get matched with roles that fit your profile.",
    )}
    ${emailPanel(
      "<strong style=\"font-weight:600;\">After you pass</strong><br />" +
        emailList(
          [
            "Browse published jobs and apply in one click",
            "Receive alerts when new roles match your skills",
            "Access AI mentor feedback on your interviews",
          ],
          false,
        ),
    )}
    ${emailButton(interviewUrl, "Start general interview")}
    ${emailMuted("Takes about 15–20 minutes. Link valid for 7 days.")}
  `;

  await brevoSend({
    to,
    subject: "Complete your Plavist general interview",
    html: emailLayout({
      eyebrow: "Talent pool",
      title: "General assessment",
      bodyHtml: body,
    }),
  });
};

// ============================================================================
// 4. Interview completed (candidate)
// ============================================================================
export const sendInterviewCompleteEmail = async ({
  to,
  candidateName,
  jobTitle,
  companyName,
  timeTaken,
}) => {
  const body = `
    ${emailParagraph(`Hi <strong>${escapeHtml(candidateName)}</strong>,`)}
    ${emailParagraph(
      `Thank you for completing your interview for <strong>${escapeHtml(jobTitle)}</strong> at <strong>${escapeHtml(companyName)}</strong>.`,
    )}
    ${emailMetaTable([
      ["Position", escapeHtml(jobTitle)],
      ["Company", escapeHtml(companyName)],
      ["Duration", timeTaken ? `${escapeHtml(String(timeTaken))} min` : "Recorded"],
    ])}
    ${emailDivider()}
    ${emailParagraph("<strong>What happens next</strong>")}
    ${emailParagraph(
      "Our AI is analyzing your responses. The hiring team typically reviews results within 24–48 hours. You will be notified by email and in your dashboard when there is an update.",
    )}
    ${emailPanel(
      'If you advance, you will receive next-step instructions here. You can track status anytime in your Plavist dashboard.',
    )}
  `;

  await brevoSend({
    to,
    subject: `Interview complete — ${jobTitle}`,
    html: emailLayout({
      eyebrow: "Interview",
      title: "Thank you",
      bodyHtml: body,
    }),
  });
};

// ============================================================================
// 5. AI analysis ready
// ============================================================================
export const sendAnalysisReadyEmail = async ({
  to,
  userName,
  jobTitle,
  dashboardUrl,
  userType = "candidate",
}) => {
  const isRecruiter = userType === "recruiter";

  const intro = isRecruiter
    ? `AI analysis for <strong>${escapeHtml(jobTitle)}</strong> is ready. Review scores, communication notes, and hiring recommendations.`
    : "Your interview analysis is ready. View scores, strengths, improvement areas, and mentor-style guidance.";

  const reportBullets = isRecruiter
    ? [
        "Overall and dimension scores",
        "Communication and problem-solving notes",
        "Hire / no-hire recommendation",
      ]
    : [
        "Score breakdown by dimension",
        "What went well and what to improve",
        "Action plan and practice resources",
      ];

  const body = `
    ${emailParagraph(`Hi <strong>${escapeHtml(userName)}</strong>,`)}
    ${emailParagraph(intro)}
    ${emailPanel(
      "<strong style=\"font-weight:600;\">In your report</strong>" + emailList(reportBullets),
    )}
    ${emailButton(dashboardUrl, isRecruiter ? "Review analysis" : "View my report")}
    ${
      isRecruiter
        ? emailMuted("Compare candidates side by side from your recruiter dashboard.")
        : emailMuted("Use the feedback to prepare for your next interview.")
    }
  `;

  await brevoSend({
    to,
    subject: isRecruiter
      ? `Candidate analysis ready — ${jobTitle}`
      : "Your interview analysis is ready",
    html: emailLayout({
      eyebrow: "Analysis",
      title: isRecruiter ? "Review candidate insights" : "Your report is ready",
      bodyHtml: body,
    }),
  });
};

// ============================================================================
// 6. Candidate welcome
// ============================================================================
export const sendCandidateWelcomeEmail = async ({
  to,
  candidateName,
  verificationUrl,
}) => {
  const body = `
    ${emailParagraph(`Hi <strong>${escapeHtml(candidateName)}</strong>,`)}
    ${emailParagraph(
      "Welcome to Plavist. We help you practice interviews, apply to roles, and receive structured feedback so you can improve with every round.",
    )}
    ${emailParagraph("<strong>Get started</strong>")}
    ${emailList([
      "Complete your profile and skills",
      "Take the general assessment interview",
      "Browse jobs and apply to matches",
      "Review AI mentor reports after each interview",
    ], true)}
    ${emailButton(verificationUrl, "Go to dashboard")}
    ${emailDivider()}
    ${emailMuted(
      `Questions? Visit <a href="${getFrontendUrl()}/contact-us" style="color:${BRAND.text};font-weight:500;">contact us</a> or reply to this email.`,
    )}
  `;

  await brevoSend({
    to,
    subject: "Welcome to Plavist",
    html: emailLayout({
      eyebrow: "Candidate",
      title: "Welcome aboard",
      bodyHtml: body,
    }),
  });
};

// ============================================================================
// 7. Recruiter welcome
// ============================================================================
export const sendRecruiterWelcomeEmail = async ({
  to,
  recruiterName,
  companyName,
  setupUrl,
}) => {
  const companyLine = companyName
    ? ` for <strong>${escapeHtml(companyName)}</strong>`
    : "";

  const body = `
    ${emailParagraph(`Hi <strong>${escapeHtml(recruiterName)}</strong>,`)}
    ${emailParagraph(
      `Welcome to Plavist${companyLine}. Screen candidates, run AI interviews, and review structured reports from one hiring workspace.`,
    )}
    ${emailParagraph("<strong>Setup checklist</strong>")}
    ${emailList(
      [
        "Add your company profile and logo",
        "Publish your first job",
        "Share applications and interview links with candidates",
        "Review AI analysis in the recruiter dashboard",
      ],
      true,
    )}
    ${emailButton(setupUrl, "Set up company")}
    ${emailDivider()}
    ${emailParagraph("<strong>Platform capabilities</strong>")}
    ${emailMetaTable([
      ["AI screening", "Resume and JD matching"],
      ["Interviews", "Voice and structured Q&A"],
      ["Reports", "Scores and recommendations"],
      ["Talent pool", "Pre-screened candidates"],
    ])}
  `;

  await brevoSend({
    to,
    subject: "Welcome to Plavist Recruiter",
    html: emailLayout({
      eyebrow: "Recruiter",
      title: "Your workspace is ready",
      bodyHtml: body,
    }),
  });
};

// ============================================================================
// 8. Application received
// ============================================================================
export const sendApplicationReceivedEmail = async ({
  to,
  candidateName,
  jobTitle,
  companyName,
  dashboardUrl,
}) => {
  const body = `
    ${emailParagraph(`Hi <strong>${escapeHtml(candidateName)}</strong>,`)}
    ${emailParagraph(
      `We received your application for <strong>${escapeHtml(jobTitle)}</strong> at <strong>${escapeHtml(companyName)}</strong>.`,
    )}
    ${emailMetaTable([
      ["Position", escapeHtml(jobTitle)],
      ["Company", escapeHtml(companyName)],
    ])}
    ${emailParagraph("<strong>Next steps</strong>")}
    ${emailList(
      [
        "AI reviews your profile against the role",
        "If shortlisted, you receive an interview link by email",
        "Complete the interview and await the hiring decision",
      ],
      true,
    )}
    ${emailButton(dashboardUrl, "Track application", "secondary")}
    ${emailMuted("Initial screening usually completes within 24 hours.")}
  `;

  await brevoSend({
    to,
    subject: `Application received — ${jobTitle}`,
    html: emailLayout({
      eyebrow: "Application",
      title: "Application submitted",
      bodyHtml: body,
    }),
  });
};

// ============================================================================
// 9. Offer / hire notification
// ============================================================================
export const sendOfferEmail = async ({
  to,
  candidateName,
  jobTitle,
  companyName,
  offerUrl,
}) => {
  const body = `
    ${emailParagraph(`Hi <strong>${escapeHtml(candidateName)}</strong>,`)}
    ${emailParagraph(
      `Congratulations. <strong>${escapeHtml(companyName)}</strong> would like to offer you the role of <strong>${escapeHtml(jobTitle)}</strong>.`,
    )}
    ${emailPanel(
      "Review the offer details, terms, and onboarding steps in your Plavist dashboard.",
    )}
    ${emailButton(offerUrl, "Review offer")}
    ${emailDivider()}
    ${emailParagraph("<strong>Typical next steps</strong>")}
    ${emailList(
      [
        "Review compensation and role details",
        "Sign required agreements",
        "Complete onboarding tasks",
        "Coordinate your start date with the team",
      ],
      true,
    )}
    ${emailMuted("Reach out to the hiring team if you have any questions.")}
  `;

  await brevoSend({
    to,
    subject: `Offer — ${jobTitle} at ${companyName}`,
    html: emailLayout({
      eyebrow: "Offer",
      title: "Congratulations",
      bodyHtml: body,
    }),
  });
};

// ============================================================================
// Flow emails (pass / fail / match / rejection)
// ============================================================================

const simpleEmail = async ({
  to,
  subject,
  eyebrow,
  title,
  bodyHtml,
  ctaUrl,
  ctaLabel,
  footerNote,
}) => {
  const cta = ctaUrl ? emailButton(ctaUrl, ctaLabel || "Continue") : "";
  await brevoSend({
    to,
    subject,
    html: emailLayout({
      eyebrow,
      title,
      bodyHtml: bodyHtml + cta,
      footerNote,
    }),
  });
};

export const sendGeneralPassEmail = async ({
  to,
  candidateName,
  skillInterviewUrl,
}) =>
  simpleEmail({
    to,
    subject: "General interview passed",
    eyebrow: "Assessment",
    title: "You passed the general interview",
    bodyHtml: emailParagraph(
      `Hi <strong>${escapeHtml(candidateName)}</strong>, you met our communication bar. Continue with your skill-based interview next.`,
    ),
    ctaUrl: skillInterviewUrl,
    ctaLabel: "Start skill interview",
  });

export const sendGeneralFailEmail = async ({ to, candidateName }) =>
  simpleEmail({
    to,
    subject: "General interview — retry in 1 week",
    eyebrow: "Assessment",
    title: "Not passed this round",
    bodyHtml:
      emailParagraph(
        `Hi <strong>${escapeHtml(candidateName)}</strong>, you did not pass the general interview this time.`,
      ) +
      emailMuted(
        "You may retry in <strong>1 week</strong>. Focus on clear, structured answers and confidence.",
      ),
  });

export const sendSkillPassEmail = async ({ to, candidateName }) =>
  simpleEmail({
    to,
    subject: "Welcome to the talent pool",
    eyebrow: "Talent pool",
    title: "You are in the talent pool",
    bodyHtml: emailParagraph(
      `Hi <strong>${escapeHtml(candidateName)}</strong>, you passed the skill interview. Browse published jobs and apply; we will email you when new roles match your skills.`,
    ),
    ctaUrl: `${getFrontendUrl()}/browse-jobs`,
    ctaLabel: "Browse jobs",
  });

export const sendSkillFailEmail = async ({ to, candidateName }) =>
  simpleEmail({
    to,
    subject: "Skill interview — retry in 3 weeks",
    eyebrow: "Assessment",
    title: "Not passed this round",
    bodyHtml:
      emailParagraph(
        `Hi <strong>${escapeHtml(candidateName)}</strong>, you did not pass the skill interview this time.`,
      ) +
      emailMuted(
        "You may retry in <strong>3 weeks</strong> after additional practice on your core skills.",
      ),
  });

export const sendNewJobMatchEmail = async ({
  to,
  jobTitle,
  companyName,
  jobUrl,
  matchingSkills = [],
}) =>
  simpleEmail({
    to,
    subject: `New job match: ${jobTitle}`,
    eyebrow: "Job alert",
    title: "New opportunity",
    bodyHtml:
      emailParagraph(
        `<strong>${escapeHtml(companyName)}</strong> posted <strong>${escapeHtml(jobTitle)}</strong>.`,
      ) +
      (matchingSkills.length
        ? emailMuted(
            `Matching skills: ${escapeHtml(matchingSkills.join(", "))}.`,
          )
        : ""),
    ctaUrl: jobUrl,
    ctaLabel: "View job",
  });

export const sendRejectionWithReportEmail = async ({
  to,
  candidateName,
  jobTitle,
  reportUrl,
  summary,
}) => {
  const body = `
    ${emailParagraph(`Hi <strong>${escapeHtml(candidateName)}</strong>,`)}
    ${emailParagraph(escapeHtml(summary))}
    ${emailParagraph(
      `Your detailed feedback report for <strong>${escapeHtml(jobTitle)}</strong> is available. Use it to understand gaps and prepare for future interviews.`,
    )}
    ${emailButton(reportUrl, "View analysis report")}
  `;

  await brevoSend({
    to,
    subject: `Interview feedback — ${jobTitle}`,
    html: emailLayout({
      eyebrow: "Feedback",
      title: "Interview update",
      bodyHtml: body,
    }),
  });
};

export default {
  sendOtpEmail,
  sendInterviewInviteEmail,
  sendGeneralInterviewInviteEmail,
  sendInterviewCompleteEmail,
  sendAnalysisReadyEmail,
  sendCandidateWelcomeEmail,
  sendRecruiterWelcomeEmail,
  sendApplicationReceivedEmail,
  sendOfferEmail,
  sendGeneralPassEmail,
  sendGeneralFailEmail,
  sendSkillPassEmail,
  sendSkillFailEmail,
  sendNewJobMatchEmail,
  sendRejectionWithReportEmail,
};
