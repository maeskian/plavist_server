// Plavist Email Service - Production Ready
// Uses Brevo API (300 emails/day free tier)
// Setup: brevo.com → add sender → get API key → add to .env

const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";

// Your brand colors matching frontend schema
const BRAND = {
  primary: "#1a1a1a", // Dark primary
  secondary: "#488cff", // Accent blue (adjust to your primary color)
  accent: "#f0f0f0", // Light accent
  success: "#10b981", // Green
  warning: "#f59e0b", // Orange
  error: "#ef4444", // Red
  background: "#f8f9fa", // Light bg
  text: "#2d3748", // Dark text
  lightText: "#718096", // Muted text
  border: "#e2e8f0", // Border color
  gradient: "linear-gradient(135deg, #1a1a1a 0%, #488cff 100%)",
};

const emailStyles = {
  container: `
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Helvetica Neue', sans-serif;
    max-width: 600px;
    margin: 0 auto;
    background-color: ${BRAND.background};
  `,
  wrapper: `
    background-color: #ffffff;
    border-radius: 16px;
    overflow: hidden;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
    margin: 20px 0;
  `,
  header: `
    background: ${BRAND.gradient};
    padding: 40px 30px;
    text-align: center;
    color: #ffffff;
  `,
  headerAlt: `
    background-color: ${BRAND.primary};
    padding: 40px 30px;
    text-align: center;
    color: #ffffff;
  `,
  logo: `
    max-width: 160px;
    height: auto;
    margin-bottom: 16px;
    display: inline-block;
  `,
  content: `
    padding: 40px 30px;
    color: ${BRAND.text};
    line-height: 1.6;
  `,
  heading: `
    font-size: 32px;
    font-weight: 700;
    margin: 0 0 12px 0;
    color: #ffffff;
    letter-spacing: -0.5px;
  `,
  subheading: `
    font-size: 20px;
    font-weight: 600;
    margin: 0 0 16px 0;
    color: ${BRAND.text};
    line-height: 1.3;
  `,
  paragraph: `
    font-size: 15px;
    margin: 12px 0;
    color: ${BRAND.text};
    line-height: 1.7;
  `,
  button: `
    display: inline-block;
    padding: 14px 32px;
    background: ${BRAND.gradient};
    color: #ffffff;
    text-decoration: none;
    border-radius: 8px;
    font-weight: 600;
    font-size: 16px;
    margin: 20px 0;
    transition: all 0.3s ease;
    border: none;
    cursor: pointer;
  `,
  buttonSecondary: `
    display: inline-block;
    padding: 14px 32px;
    background-color: ${BRAND.accent};
    color: ${BRAND.primary};
    text-decoration: none;
    border-radius: 8px;
    font-weight: 600;
    font-size: 16px;
    margin: 20px 0;
    border: 2px solid ${BRAND.border};
  `,
  cta: `
    text-align: center;
    margin: 30px 0;
  `,
  card: `
    background: linear-gradient(135deg, ${BRAND.accent} 0%, #ffffff 100%);
    border-left: 4px solid ${BRAND.secondary};
    padding: 20px;
    margin: 20px 0;
    border-radius: 8px;
  `,
  statsCard: `
    background: ${BRAND.accent};
    border: 1px solid ${BRAND.border};
    padding: 16px;
    margin: 12px 0;
    border-radius: 8px;
    display: block;
  `,
  footer: `
    background-color: ${BRAND.primary};
    padding: 30px 30px;
    text-align: center;
    color: #999;
    font-size: 12px;
    border-top: 1px solid ${BRAND.border};
  `,
  footerLink: `
    color: ${BRAND.secondary};
    text-decoration: none;
    font-weight: 500;
  `,
  divider: `
    border: none;
    border-top: 1px solid ${BRAND.border};
    margin: 30px 0;
  `,
  badge: `
    display: inline-block;
    background-color: ${BRAND.secondary};
    color: #ffffff;
    padding: 6px 12px;
    border-radius: 20px;
    font-size: 12px;
    font-weight: 600;
    margin-right: 8px;
  `,
  badgeSuccess: `
    display: inline-block;
    background-color: ${BRAND.success};
    color: #ffffff;
    padding: 6px 12px;
    border-radius: 20px;
    font-size: 12px;
    font-weight: 600;
  `,
  code: `
    font-family: 'Courier New', monospace;
    background: ${BRAND.accent};
    padding: 2px 6px;
    border-radius: 4px;
    font-size: 13px;
  `,
  listItem: `
    color: ${BRAND.text};
    font-size: 14px;
    line-height: 1.8;
    margin: 8px 0;
  `,
};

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

// Core Brevo API sender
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

/** Call on startup to surface misconfiguration early. */
export const assertBrevoConfigured = () => {
  getBrevoApiKey();
  getSenderEmail();
  return true;
};

// ============================================================================
// 1. OTP/EMAIL VERIFICATION (Candidate + Recruiter)
// ============================================================================
export const sendOtpEmail = async (
  email,
  otp,
  name = "",
  userType = "candidate",
) => {
  const isRecruiter = userType === "recruiter";

  await brevoSend({
    to: email,
    subject: "🔐 Your Plavist Verification Code",
    html: `
      <div style="${emailStyles.container}">
        <div style="${emailStyles.wrapper}">
          <div style="${emailStyles.header}">
            <h1 style="${emailStyles.heading}">Email Verification</h1>
            <p style="margin: 8px 0 0 0; font-size: 14px; opacity: 0.9;">
              ${isRecruiter ? "Welcome to Plavist - Recruiter" : "Welcome to Plavist"}
            </p>
          </div>
          
          <div style="${emailStyles.content}">
            <p style="${emailStyles.paragraph}">
              ${name ? `Hi ${name},` : "Hi there,"}
            </p>
            
            <p style="${emailStyles.paragraph}">
              ${
                isRecruiter
                  ? "Welcome to Plavist! 🚀 To verify your recruiter account and start building your talent pipeline, please use the code below:"
                  : "Welcome to Plavist! 🚀 To verify your email and start your job search journey, please use the code below:"
              }
            </p>
            
            <div style="${emailStyles.cta}">
              <div style="display: inline-block; background: ${BRAND.gradient}; padding: 24px 40px; border-radius: 12px; margin: 20px 0;">
                <span style="font-size: 36px; font-weight: 700; letter-spacing: 6px; color: #ffffff; font-family: 'Courier New', monospace;">
                  ${otp}
                </span>
              </div>
            </div>
            
            <p style="${emailStyles.paragraph}; text-align: center; color: ${BRAND.lightText}; font-size: 13px;">
              ⏱️ This code expires in <strong>10 minutes</strong>
            </p>
            
            <div style="${emailStyles.card}">
              <p style="margin: 0; color: ${BRAND.text}; font-size: 13px;">
                🔒 <strong>Security Tip:</strong> Never share this code with anyone. Plavist staff will never ask for it.
              </p>
            </div>
          </div>
          
          <div style="${emailStyles.footer}">
            <p style="margin: 0; color: #999;">© 2026 Plavist • AI-Powered Recruitment</p>
            <p style="margin: 8px 0 0 0; font-size: 11px; color: #666;">
              ${isRecruiter ? "Recruiter Portal" : "Candidate Portal"}
            </p>
          </div>
        </div>
      </div>
    `,
  });
};

// ============================================================================
// 2. INTERVIEW INVITATION (Job-Specific)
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
  const scheduledLine = scheduledAt
    ? `<p style="${emailStyles.paragraph}"><strong>Scheduled:</strong> ${new Date(scheduledAt).toLocaleString()}</p>`
    : "";

  const jobDetails = jobDescription
    ? `<p style="${emailStyles.paragraph}; font-size: 13px; color: ${BRAND.lightText};">${jobDescription.slice(0, 300)}${jobDescription.length > 300 ? "..." : ""}</p>`
    : "";

  await brevoSend({
    to,
    subject: `Interview scheduled for ${jobTitle}`,
    html: `
      <div style="${emailStyles.container}">
        <div style="${emailStyles.wrapper}">
          <div style="${emailStyles.header}">
            <h1 style="${emailStyles.heading}">You're Shortlisted!</h1>
            <p style="margin: 8px 0 0 0; font-size: 14px; opacity: 0.9;">Next step: AI-Powered Interview</p>
          </div>
          
          <div style="${emailStyles.content}">
            <p style="${emailStyles.paragraph}">
              Hi <strong>${candidateName}</strong>,
            </p>
            
            <p style="${emailStyles.paragraph}">
              Congratulations! Your application for <strong style="color: ${BRAND.secondary};">${jobTitle}</strong> at <strong>${companyName}</strong> impressed the hiring team. You've been shortlisted for the next round!
            </p>
            ${scheduledLine}
            ${jobDetails}
            
            <div style="${emailStyles.card}">
              <div style="display: flex; justify-content: space-between; align-items: center;">
                <div>
                  <p style="margin: 0; color: ${BRAND.text}; font-weight: 600; font-size: 15px;">
                    ⏱️ 15-20 minute interview
                  </p>
                  <p style="margin: 6px 0 0 0; color: ${BRAND.lightText}; font-size: 13px;">
                    Answer real-time questions • AI-powered evaluation
                  </p>
                </div>
              </div>
            </div>
            
            <div style="${emailStyles.cta}">
              <a href="${interviewUrl}" style="${emailStyles.button}">
                Start Interview Now →
              </a>
            </div>
            
            <hr style="${emailStyles.divider}">
            
            <p style="${emailStyles.paragraph}; font-size: 14px; color: ${BRAND.text}; font-weight: 600;">
              📋 Before You Start:
            </p>
            <ul style="margin: 12px 0; padding-left: 20px; color: ${BRAND.text};">
              <li style="${emailStyles.listItem}">Find a quiet, well-lit space with good internet</li>
              <li style="${emailStyles.listItem}">Test your camera and microphone beforehand</li>
              <li style="${emailStyles.listItem}">Allow pop-ups and camera access for the platform</li>
              <li style="${emailStyles.listItem}">Have a copy of your resume nearby</li>
            </ul>
            
            <div style="${emailStyles.statsCard}">
              <p style="margin: 0; color: ${BRAND.lightText}; font-size: 12px;">
                ⏰ Interview link remains active for <strong>7 days</strong> from now
              </p>
            </div>
          </div>
          
          <div style="${emailStyles.footer}">
            <p style="margin: 0; color: #ccc;">Good luck! We can't wait to hear from you.</p>
            <p style="margin: 8px 0 0 0; color: #999;">© 2026 Plavist • AI-Powered Recruitment Platform</p>
          </div>
        </div>
      </div>
    `,
  });
};

// ============================================================================
// 3. GENERAL INTERVIEW INVITATION (Talent Pool Setup)
// ============================================================================
export const sendGeneralInterviewInviteEmail = async ({
  to,
  candidateName,
  interviewUrl,
}) => {
  await brevoSend({
    to,
    subject:
      "🎓 Complete Your Plavist General Interview - Unlock Opportunities",
    html: `
      <div style="${emailStyles.container}">
        <div style="${emailStyles.wrapper}">
          <div style="${emailStyles.header}">
            <h1 style="${emailStyles.heading}">Welcome to Plavist!</h1>
            <p style="margin: 8px 0 0 0; font-size: 14px; opacity: 0.9;">Complete 1 interview → Get matched with 100+ jobs</p>
          </div>
          
          <div style="${emailStyles.content}">
            <p style="${emailStyles.paragraph}">
              Hi <strong>${candidateName}</strong>,
            </p>
            
            <p style="${emailStyles.paragraph}">
              Your profile looks great! To unlock job opportunities and get matched with companies looking for your skills, complete your <strong>General Assessment Interview</strong>.
            </p>
            
            <div style="${emailStyles.card}">
              <p style="margin: 0 0 12px 0; color: ${BRAND.text}; font-weight: 600; font-size: 15px;">
                ✨ What This Gets You:
              </p>
              <ul style="margin: 0; padding-left: 16px; color: ${BRAND.text}; font-size: 13px;">
                <li style="margin: 6px 0;">Automatic job matching based on your skills</li>
                <li style="margin: 6px 0;">One-click apply to relevant positions</li>
                <li style="margin: 6px 0;">Direct access to companies actively hiring</li>
                <li style="margin: 6px 0;">AI-powered interview coaching</li>
              </ul>
            </div>
            
            <div style="${emailStyles.cta}">
              <a href="${interviewUrl}" style="${emailStyles.button}">
                Start General Interview →
              </a>
            </div>
            
            <hr style="${emailStyles.divider}">
            
            <div style="background: ${BRAND.accent}; padding: 16px; border-radius: 8px; border-left: 4px solid ${BRAND.success};">
              <p style="margin: 0; color: ${BRAND.text}; font-size: 14px;">
                <strong>⏱️ Takes just 15-20 minutes</strong><br>
                <span style="color: ${BRAND.lightText}; font-size: 13px;">Communication + problem-solving assessment</span>
              </p>
            </div>
          </div>
          
          <div style="${emailStyles.footer}">
            <p style="margin: 0; color: #ccc;">This link is valid for 7 days. You can also access it from your dashboard.</p>
            <p style="margin: 8px 0 0 0; color: #999;">© 2026 Plavist • Your AI Career Companion</p>
          </div>
        </div>
      </div>
    `,
  });
};

// ============================================================================
// 4. INTERVIEW COMPLETED - CANDIDATE
// ============================================================================
export const sendInterviewCompleteEmail = async ({
  to,
  candidateName,
  jobTitle,
  companyName,
  timeTaken,
}) => {
  await brevoSend({
    to,
    subject: `✅ Your Interview is Complete - Results Coming Soon!`,
    html: `
      <div style="${emailStyles.container}">
        <div style="${emailStyles.wrapper}">
          <div style="${emailStyles.header}">
            <h1 style="${emailStyles.heading}">Interview Completed!</h1>
            <p style="margin: 8px 0 0 0; font-size: 14px; opacity: 0.9;">Thank you for your time</p>
          </div>
          
          <div style="${emailStyles.content}">
            <p style="${emailStyles.paragraph}">
              Hi <strong>${candidateName}</strong>,
            </p>
            
            <p style="${emailStyles.paragraph}">
              Thank you for completing your interview for <strong style="color: ${BRAND.secondary};">${jobTitle}</strong> at <strong>${companyName}</strong>. Your effort and genuine responses are appreciated! 🙏
            </p>
            
            <div style="${emailStyles.card}">
              <table style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td style="padding: 10px 0; border-bottom: 1px solid ${BRAND.border};">
                    <span style="color: ${BRAND.lightText}; font-size: 12px;">INTERVIEW TIME</span>
                  </td>
                  <td style="padding: 10px 0; border-bottom: 1px solid ${BRAND.border}; text-align: right;">
                    <span style="color: ${BRAND.text}; font-weight: 600; font-size: 14px;">${timeTaken ? timeTaken + " min" : "Recorded"}</span>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 10px 0; border-bottom: 1px solid ${BRAND.border};">
                    <span style="color: ${BRAND.lightText}; font-size: 12px;">POSITION</span>
                  </td>
                  <td style="padding: 10px 0; border-bottom: 1px solid ${BRAND.border}; text-align: right;">
                    <span style="color: ${BRAND.text}; font-weight: 600; font-size: 14px;">${jobTitle}</span>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 10px 0;">
                    <span style="color: ${BRAND.lightText}; font-size: 12px;">COMPANY</span>
                  </td>
                  <td style="padding: 10px 0; text-align: right;">
                    <span style="color: ${BRAND.text}; font-weight: 600; font-size: 14px;">${companyName}</span>
                  </td>
                </tr>
              </table>
            </div>
            
            <hr style="${emailStyles.divider}">
            
            <p style="${emailStyles.paragraph}; font-weight: 600; color: ${BRAND.text};">
              📊 What Happens Next?
            </p>
            
            <div style="background: ${BRAND.accent}; padding: 16px; border-radius: 8px; margin: 16px 0;">
              <p style="margin: 0 0 10px 0; color: ${BRAND.text}; font-size: 14px;">
                Our AI system is analyzing your responses and communication style right now. Your comprehensive performance report will be reviewed by the hiring team.
              </p>
              <p style="margin: 10px 0 0 0; color: ${BRAND.lightText}; font-size: 13px; font-weight: 500;">
                ⏰ <strong>Timeline:</strong> Results typically reviewed within 24-48 hours
              </p>
            </div>
            
            <div style="background: ${BRAND.success}10; border-left: 4px solid ${BRAND.success}; padding: 16px; border-radius: 4px; margin: 16px 0;">
              <p style="margin: 0; color: ${BRAND.text}; font-size: 13px;">
                <strong>🚀 If selected for the next round:</strong> We'll reach out via email and your Plavist dashboard. Keep an eye on your inbox!
              </p>
            </div>
            
            <p style="${emailStyles.paragraph}; color: ${BRAND.lightText}; font-size: 12px; text-align: center; margin-top: 20px;">
              Interview ID: <span style="${emailStyles.code}">${Date.now().toString().slice(-8).toUpperCase()}</span>
            </p>
          </div>
          
          <div style="${emailStyles.footer}">
            <p style="margin: 0; color: #ccc;">© 2026 Plavist • AI-Powered Recruitment</p>
            <p style="margin: 8px 0 0 0; font-size: 11px;">
              Have questions? <a href="mailto:support@plavist.com" style="${emailStyles.footerLink}">Contact Support</a>
            </p>
          </div>
        </div>
      </div>
    `,
  });
};

// ============================================================================
// 5. AI ANALYSIS READY - CANDIDATE & RECRUITER
// ============================================================================
export const sendAnalysisReadyEmail = async ({
  to,
  userName,
  jobTitle,
  dashboardUrl,
  userType = "candidate", // "candidate" or "recruiter"
}) => {
  const isRecruiter = userType === "recruiter";

  await brevoSend({
    to,
    subject: isRecruiter
      ? "📊 Candidate AI Analysis Ready - Review Now"
      : "📊 Your AI Interview Analysis is Ready!",
    html: `
      <div style="${emailStyles.container}">
        <div style="${emailStyles.wrapper}">
          <div style="${emailStyles.header}">
            <h1 style="${emailStyles.heading}">📊 Analysis Ready!</h1>
            <p style="margin: 8px 0 0 0; font-size: 14px; opacity: 0.9;">
              ${isRecruiter ? "View detailed candidate insights" : "Discover your performance insights"}
            </p>
          </div>
          
          <div style="${emailStyles.content}">
            <p style="${emailStyles.paragraph}">
              Hi <strong>${userName}</strong>,
            </p>
            
            ${
              isRecruiter
                ? `<p style="${emailStyles.paragraph}">
                  Great news! The AI analysis for the interview on <strong>${jobTitle}</strong> is complete and ready for your review. Get detailed insights on candidate performance, communication skills, and cultural fit.
                </p>`
                : `<p style="${emailStyles.paragraph}">
                  Your AI interview analysis is complete! We've analyzed your communication, technical knowledge, and soft skills. See your detailed performance breakdown and get personalized coaching recommendations.
                </p>`
            }
            
            <div style="${emailStyles.card}">
              <div style="display: flex; align-items: center; gap: 12px;">
                <span style="font-size: 24px;">🤖</span>
                <div>
                  <p style="margin: 0; color: ${BRAND.text}; font-weight: 600; font-size: 14px;">
                    AI-Powered Insights
                  </p>
                  <p style="margin: 4px 0 0 0; color: ${BRAND.lightText}; font-size: 12px;">
                    ${
                      isRecruiter
                        ? "Objective scoring • Skill assessment • Recommendation"
                        : "Communication score • Technical assessment • Career tips"
                    }
                  </p>
                </div>
              </div>
            </div>
            
            <div style="${emailStyles.cta}">
              <a href="${dashboardUrl}" style="${emailStyles.button}">
                ${isRecruiter ? "Review Analysis" : "View My Report"} →
              </a>
            </div>
            
            <hr style="${emailStyles.divider}">
            
            <div style="background: ${BRAND.secondary}10; border-left: 4px solid ${BRAND.secondary}; padding: 16px; border-radius: 4px;">
              <p style="margin: 0; color: ${BRAND.text}; font-size: 13px; line-height: 1.6;">
                ${
                  isRecruiter
                    ? "📋 <strong>Inside Your Report:</strong> Communication effectiveness • Problem-solving approach • Cultural alignment score • Recommendation"
                    : "💡 <strong>Inside Your Report:</strong> Detailed performance scores • Strengths & areas for improvement • Personalized coaching tips • Next steps"
                }
              </p>
            </div>
            
            ${
              isRecruiter
                ? `<div style="margin-top: 20px; padding: 16px; background: ${BRAND.accent}; border-radius: 8px;">
                  <p style="margin: 0; font-size: 12px; color: ${BRAND.lightText};">
                    <strong>Pro Tip:</strong> Compare candidates side-by-side to make faster, more data-driven hiring decisions.
                  </p>
                </div>`
                : `<div style="margin-top: 20px; padding: 16px; background: ${BRAND.accent}; border-radius: 8px;">
                  <p style="margin: 0; font-size: 12px; color: ${BRAND.lightText};">
                    <strong>Next Step:</strong> Practice with our coaching module to improve weak areas and boost your interview scores.
                  </p>
                </div>`
            }
          </div>
          
          <div style="${emailStyles.footer}">
            <p style="margin: 0; color: #ccc;">© 2026 Plavist • AI-Powered Recruitment Intelligence</p>
            <p style="margin: 8px 0 0 0; font-size: 11px;">
              <a href="mailto:support@plavist.com" style="${emailStyles.footerLink}">Support</a> • 
              <a href="https://plavist.com" style="${emailStyles.footerLink}">Visit Dashboard</a>
            </p>
          </div>
        </div>
      </div>
    `,
  });
};

// ============================================================================
// 6. SIGNUP WELCOME - CANDIDATE
// ============================================================================
export const sendCandidateWelcomeEmail = async ({
  to,
  candidateName,
  verificationUrl,
}) => {
  await brevoSend({
    to,
    subject: "🎉 Welcome to Plavist - Your AI Career Assistant",
    html: `
      <div style="${emailStyles.container}">
        <div style="${emailStyles.wrapper}">
          <div style="${emailStyles.header}">
            <h1 style="${emailStyles.heading}">Welcome to Plavist!</h1>
            <p style="margin: 8px 0 0 0; font-size: 14px; opacity: 0.9;">Your AI-powered career companion</p>
          </div>
          
          <div style="${emailStyles.content}">
            <p style="${emailStyles.paragraph}">
              Hi <strong>${candidateName}</strong>,
            </p>
            
            <p style="${emailStyles.paragraph}">
              Welcome to Plavist! 🎓 We're excited to help you find your next great opportunity. Our AI interview platform makes job hunting faster, smarter, and less stressful.
            </p>
            
            <div style="${emailStyles.card}">
              <p style="margin: 0 0 12px 0; color: ${BRAND.text}; font-weight: 600; font-size: 15px;">
                🌟 What You Can Do Now:
              </p>
              <ul style="margin: 0; padding-left: 16px; color: ${BRAND.text}; font-size: 13px;">
                <li style="margin: 8px 0;"><strong>Complete your profile</strong> → Tell us about your skills & experience</li>
                <li style="margin: 8px 0;"><strong>Take the general interview</strong> → Get matched with relevant jobs</li>
                <li style="margin: 8px 0;"><strong>Browse job listings</strong> → Find opportunities that fit you</li>
                <li style="margin: 8px 0;"><strong>AI coaching</strong> → Improve your interview performance</li>
              </ul>
            </div>
            
            <div style="${emailStyles.cta}">
              <a href="${verificationUrl}" style="${emailStyles.button}">
                Complete Your Profile →
              </a>
            </div>
            
            <hr style="${emailStyles.divider}">
            
            <p style="${emailStyles.paragraph}; font-weight: 600; color: ${BRAND.text};">
              💪 Pro Tips for Success:
            </p>
            <div style="background: ${BRAND.accent}; padding: 16px; border-radius: 8px; font-size: 13px; color: ${BRAND.text}; line-height: 1.7;">
              <p style="margin: 0 0 10px 0;"><strong>1. Be Yourself</strong> — Our AI evaluates authentic communication, not memorized answers</p>
              <p style="margin: 0 0 10px 0;"><strong>2. Prepare Thoroughly</strong> — Research the role and company before every interview</p>
              <p style="margin: 0;"><strong>3. Ask Questions</strong> — Showing curiosity impresses both AI and hiring managers</p>
            </div>
            
            <p style="${emailStyles.paragraph}; margin-top: 20px; color: ${BRAND.lightText}; font-size: 13px;">
              Have questions? Our <a href="https://plavist.com/help" style="color: ${BRAND.secondary}; text-decoration: none;"><strong>help center</strong></a> has detailed guides for getting started.
            </p>
          </div>
          
          <div style="${emailStyles.footer}">
            <p style="margin: 0; color: #ccc;">Welcome aboard! Let's find your next opportunity. 💼</p>
            <p style="margin: 8px 0 0 0; color: #999;">© 2026 Plavist • Career Intelligence Platform</p>
          </div>
        </div>
      </div>
    `,
  });
};

// ============================================================================
// 7. SIGNUP WELCOME - RECRUITER
// ============================================================================
export const sendRecruiterWelcomeEmail = async ({
  to,
  recruiterName,
  companyName,
  setupUrl,
}) => {
  await brevoSend({
    to,
    subject: "👋 Welcome to Plavist Recruiter - Build Your Dream Team",
    html: `
      <div style="${emailStyles.container}">
        <div style="${emailStyles.wrapper}">
          <div style="${emailStyles.header}">
            <h1 style="${emailStyles.heading}">Welcome!</h1>
            <p style="margin: 8px 0 0 0; font-size: 14px; opacity: 0.9;">AI-powered hiring made simple</p>
          </div>
          
          <div style="${emailStyles.content}">
            <p style="${emailStyles.paragraph}">
              Hi <strong>${recruiterName}</strong>,
            </p>
            
            <p style="${emailStyles.paragraph}">
              Welcome to Plavist Recruiter! 🚀 You now have access to an AI-powered hiring platform that screens, interviews, and evaluates candidates in minutes—not weeks.
            </p>
            
            <div style="${emailStyles.card}">
              <p style="margin: 0 0 12px 0; color: ${BRAND.text}; font-weight: 600; font-size: 15px;">
                ⚡ Get Started in 3 Steps:
              </p>
              <ol style="margin: 0; padding-left: 20px; color: ${BRAND.text}; font-size: 13px;">
                <li style="margin: 8px 0;"><strong>Set up your company profile</strong> — Add company details, logo & brand</li>
                <li style="margin: 8px 0;"><strong>Create your first job posting</strong> — List requirements, interview questions</li>
                <li style="margin: 8px 0;"><strong>Start receiving applications</strong> — AI interviews candidates automatically</li>
              </ol>
            </div>
            
            <div style="${emailStyles.cta}">
              <a href="${setupUrl}" style="${emailStyles.button}">
                Set Up Your Company →
              </a>
            </div>
            
            <hr style="${emailStyles.divider}">
            
            <p style="${emailStyles.paragraph}; font-weight: 600; color: ${BRAND.text}; margin-bottom: 12px;">
              💎 Platform Highlights:
            </p>
            
            <table style="width: 100%; border-collapse: collapse;">
              <tr>
                <td style="padding: 12px 12px 12px 0; border-bottom: 1px solid ${BRAND.border};">
                  <span style="font-size: 18px;">⚙️</span>
                </td>
                <td style="padding: 12px; border-bottom: 1px solid ${BRAND.border};">
                  <p style="margin: 0 0 2px 0; color: ${BRAND.text}; font-weight: 600; font-size: 13px;">AI Screening</p>
                  <p style="margin: 0; color: ${BRAND.lightText}; font-size: 12px;">Auto-qualify candidates based on your criteria</p>
                </td>
              </tr>
              <tr>
                <td style="padding: 12px 12px 12px 0; border-bottom: 1px solid ${BRAND.border};">
                  <span style="font-size: 18px;">📊</span>
                </td>
                <td style="padding: 12px; border-bottom: 1px solid ${BRAND.border};">
                  <p style="margin: 0 0 2px 0; color: ${BRAND.text}; font-weight: 600; font-size: 13px;">Instant Reports</p>
                  <p style="margin: 0; color: ${BRAND.lightText}; font-size: 12px;">Detailed performance analytics & recommendations</p>
                </td>
              </tr>
              <tr>
                <td style="padding: 12px 12px 12px 0; border-bottom: 1px solid ${BRAND.border};">
                  <span style="font-size: 18px;">🎓</span>
                </td>
                <td style="padding: 12px; border-bottom: 1px solid ${BRAND.border};">
                  <p style="margin: 0 0 2px 0; color: ${BRAND.text}; font-weight: 600; font-size: 13px;">Talent Pool</p>
                  <p style="margin: 0; color: ${BRAND.lightText}; font-size: 12px;">Access thousands of pre-screened candidates</p>
                </td>
              </tr>
              <tr>
                <td style="padding: 12px 12px 12px 0;">
                  <span style="font-size: 18px;">⏱️</span>
                </td>
                <td style="padding: 12px;">
                  <p style="margin: 0 0 2px 0; color: ${BRAND.text}; font-weight: 600; font-size: 13px;">5x Faster Hiring</p>
                  <p style="margin: 0; color: ${BRAND.lightText}; font-size: 12px;">Reduce time-to-hire from months to weeks</p>
                </td>
              </tr>
            </table>
            
            <div style="margin-top: 20px; padding: 16px; background: ${BRAND.success}10; border-left: 4px solid ${BRAND.success}; border-radius: 4px;">
              <p style="margin: 0; color: ${BRAND.text}; font-size: 13px;">
                <strong> Limited Time:</strong> Get 30% off your first 3 months. Use code <span style="background: #fff; padding: 2px 8px; border-radius: 4px; font-family: monospace;">HIRING30</span>
              </p>
            </div>
          </div>
          
          <div style="${emailStyles.footer}">
            <p style="margin: 0; color: #ccc;">Let's build your dream team faster. 🚀</p>
            <p style="margin: 8px 0 0 0; color: #999;">© 2026 Plavist • Hiring Intelligence Platform</p>
            <p style="margin: 8px 0 0 0; font-size: 11px;">
              <a href="https://plavist.com/docs" style="${emailStyles.footerLink}">Documentation</a> • 
              <a href="mailto:support@plavist.com" style="${emailStyles.footerLink}">Support</a>
            </p>
          </div>
        </div>
      </div>
    `,
  });
};

// ============================================================================
// 8. JOB APPLICATION RECEIVED (Candidate)
// ============================================================================
export const sendApplicationReceivedEmail = async ({
  to,
  candidateName,
  jobTitle,
  companyName,
  dashboardUrl,
}) => {
  await brevoSend({
    to,
    subject: `📝 Your Application for ${jobTitle} is Received!`,
    html: `
      <div style="${emailStyles.container}">
        <div style="${emailStyles.wrapper}">
          <div style="${emailStyles.header}">
            <h1 style="${emailStyles.heading}">📝 Application Received</h1>
            <p style="margin: 8px 0 0 0; font-size: 14px; opacity: 0.9;">You're one step closer! 🎯</p>
          </div>
          
          <div style="${emailStyles.content}">
            <p style="${emailStyles.paragraph}">
              Hi <strong>${candidateName}</strong>,
            </p>
            
            <p style="${emailStyles.paragraph}">
              Great! Your application for <strong style="color: ${BRAND.secondary};">${jobTitle}</strong> at <strong>${companyName}</strong> has been received and is now being reviewed by our AI screening system.
            </p>
            
            <div style="${emailStyles.card}">
              <table style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td style="padding: 10px 0;">
                    <span style="color: ${BRAND.text}; font-weight: 600; font-size: 15px;">📍 Position</span>
                  </td>
                  <td style="padding: 10px 0; text-align: right;">
                    <span style="color: ${BRAND.lightText}; font-size: 13px;">${jobTitle}</span>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 10px 0;">
                    <span style="color: ${BRAND.text}; font-weight: 600; font-size: 15px;">🏢 Company</span>
                  </td>
                  <td style="padding: 10px 0; text-align: right;">
                    <span style="color: ${BRAND.lightText}; font-size: 13px;">${companyName}</span>
                  </td>
                </tr>
              </table>
            </div>
            
            <p style="${emailStyles.paragraph}; font-weight: 600; color: ${BRAND.text}; margin-bottom: 12px;">
              📊 What's Next?
            </p>
            <div style="background: ${BRAND.accent}; padding: 16px; border-radius: 8px; border-left: 4px solid ${BRAND.secondary};">
              <p style="margin: 0 0 8px 0; color: ${BRAND.text}; font-size: 13px;">
                <strong>Step 1:</strong> Our AI reviews your qualifications
              </p>
              <p style="margin: 0 0 8px 0; color: ${BRAND.text}; font-size: 13px;">
                <strong>Step 2:</strong> If selected, you'll get an interview link via email
              </p>
              <p style="margin: 0; color: ${BRAND.text}; font-size: 13px;">
                <strong>Step 3:</strong> Complete the interview and await results
              </p>
            </div>
            
            <div style="${emailStyles.cta}">
              <a href="${dashboardUrl}" style="${emailStyles.buttonSecondary}">
                Track Status in Dashboard
              </a>
            </div>
            
            <p style="${emailStyles.paragraph}; color: ${BRAND.lightText}; font-size: 12px; text-align: center; margin-top: 20px;">
              ⏰ Initial screening typically completes within 24 hours
            </p>
          </div>
          
          <div style="${emailStyles.footer}">
            <p style="margin: 0; color: #ccc;">Good luck with your application! 🍀</p>
            <p style="margin: 8px 0 0 0; color: #999;">© 2026 Plavist • Career Platform</p>
          </div>
        </div>
      </div>
    `,
  });
};

// ============================================================================
// 9. OFFER / HIRE NOTIFICATION (Candidate & Recruiter)
// ============================================================================
export const sendOfferEmail = async ({
  to,
  candidateName,
  jobTitle,
  companyName,
  offerUrl,
}) => {
  await brevoSend({
    to,
    subject: `Congratulations! You're hired for ${jobTitle}`,
    html: `
      <div style="${emailStyles.container}">
        <div style="${emailStyles.wrapper}">
          <div style="${emailStyles.header}">
            <h1 style="${emailStyles.heading}">We Want You!</h1>
            <p style="margin: 8px 0 0 0; font-size: 14px; opacity: 0.9;">Official job offer inside</p>
          </div>
          
          <div style="${emailStyles.content}">
            <p style="${emailStyles.paragraph}">
              Hi <strong>${candidateName}</strong>,
            </p>
            
            <p style="${emailStyles.paragraph}">
              <strong style="color: ${BRAND.success}; font-size: 18px;">Congratulations!</strong> 🎊 We're thrilled to extend you a formal job offer for the position of <strong style="color: ${BRAND.secondary};">${jobTitle}</strong> at <strong>${companyName}</strong>.
            </p>
            
            <div style="${emailStyles.card}" style="border-left: 4px solid ${BRAND.success};">
              <p style="margin: 0; color: ${BRAND.success}; font-weight: 700; font-size: 16px;">
                ✨ YOU'RE HIRED!
              </p>
            </div>
            
            <div style="${emailStyles.cta}">
              <a href="${offerUrl}" style="${emailStyles.button}">
                Review & Accept Offer →
              </a>
            </div>
            
            <hr style="${emailStyles.divider}">
            
            <p style="${emailStyles.paragraph}; font-weight: 600; color: ${BRAND.text}; margin-bottom: 12px;">
              📋 Next Steps:
            </p>
            <ol style="margin: 0; padding-left: 20px; color: ${BRAND.text}; font-size: 13px;">
              <li style="margin: 8px 0;">Review the complete offer details</li>
              <li style="margin: 8px 0;">Sign the employment agreement</li>
              <li style="margin: 8px 0;">Complete onboarding checklist</li>
              <li style="margin: 8px 0;">Connect with your new team!</li>
            </ol>
            
            <div style="margin-top: 20px; padding: 16px; background: ${BRAND.accent}; border-radius: 8px; border: 1px solid ${BRAND.border};">
              <p style="margin: 0; color: ${BRAND.lightText}; font-size: 12px;">
                <strong>Questions?</strong> Please don't hesitate to reach out to the hiring team. They're excited to have you on board!
              </p>
            </div>
          </div>
          
          <div style="${emailStyles.footer}">
            <p style="margin: 0; color: #ccc;">Welcome to the team!</p>
            <p style="margin: 8px 0 0 0; color: #999;">© 2026 Plavist • Career Platform</p>
          </div>
        </div>
      </div>
    `,
  });
};

// ============================================================================
// FLOW EMAILS — general/skill pass-fail, job match, rejection report
// ============================================================================

const simpleEmail = async ({
  to,
  subject,
  heading,
  body,
  ctaUrl,
  ctaLabel,
}) => {
  await brevoSend({
    to,
    subject,
    html: `
      <div style="${emailStyles.container}">
        <div style="${emailStyles.wrapper}">
          <div style="${emailStyles.headerAlt}">
            <h1 style="${emailStyles.heading}">${heading}</h1>
          </div>
          <div style="${emailStyles.content}">
            ${body}
            ${
              ctaUrl
                ? `<div style="${emailStyles.cta}"><a href="${ctaUrl}" style="${emailStyles.button}">${ctaLabel || "Continue"}</a></div>`
                : ""
            }
          </div>
          <div style="${emailStyles.footer}">
            <p style="margin: 0; color: #999;">Plavist</p>
          </div>
        </div>
      </div>
    `,
  });
};

export const sendGeneralPassEmail = async ({
  to,
  candidateName,
  skillInterviewUrl,
}) =>
  simpleEmail({
    to,
    subject: "General interview passed — skill interview unlocked",
    heading: "Great job!",
    body: `<p style="${emailStyles.paragraph}">Hi <strong>${candidateName}</strong>, you passed the general interview. Your communication and clarity met our bar. Start your skill-based interview next.</p>`,
    ctaUrl: skillInterviewUrl,
    ctaLabel: "Start skill interview",
  });

export const sendGeneralFailEmail = async ({ to, candidateName }) =>
  simpleEmail({
    to,
    subject: "General interview — try again in 3 days",
    heading: "Keep going",
    body: `<p style="${emailStyles.paragraph}">Hi <strong>${candidateName}</strong>, you did not pass this round. Review your answers and retry in <strong>3 days</strong>. We encourage you to practice clarity and confidence.</p>`,
  });

export const sendSkillPassEmail = async ({ to, candidateName }) =>
  simpleEmail({
    to,
    subject: "Welcome to the Plavist talent pool",
    heading: "You're in the talent pool",
    body: `<p style="${emailStyles.paragraph}">Hi <strong>${candidateName}</strong>, you passed the skill interview. You can now browse published jobs and apply. We'll email you when new roles match your skills.</p>`,
    ctaUrl: `${process.env.FRONTEND_URL || "http://localhost:3000"}/jobs`,
    ctaLabel: "Browse jobs",
  });

export const sendSkillFailEmail = async ({ to, candidateName }) =>
  simpleEmail({
    to,
    subject: "Skill interview — retry in 7 days",
    heading: "Almost there",
    body: `<p style="${emailStyles.paragraph}">Hi <strong>${candidateName}</strong>, you did not pass the skill interview this time. Retry in <strong>7 days</strong> after more practice on your core skills.</p>`,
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
    heading: "New opportunity",
    body: `<p style="${emailStyles.paragraph}"><strong>${companyName}</strong> posted <strong>${jobTitle}</strong>. Matching skills: ${matchingSkills.join(", ") || "see listing"}.</p>`,
    ctaUrl: jobUrl,
    ctaLabel: "View job",
  });

export const sendRejectionWithReportEmail = async ({
  to,
  candidateName,
  jobTitle,
  reportUrl,
  summary,
}) =>
  brevoSend({
    to,
    subject: `Interview feedback for ${jobTitle}`,
    html: `
      <div style="${emailStyles.container}">
        <div style="${emailStyles.wrapper}">
          <div style="${emailStyles.headerAlt}">
            <h1 style="${emailStyles.heading}">Interview feedback</h1>
          </div>
          <div style="${emailStyles.content}">
            <p style="${emailStyles.paragraph}">Hi <strong>${candidateName}</strong>,</p>
            <p style="${emailStyles.paragraph}">${summary}</p>
            <p style="${emailStyles.paragraph}">View your detailed AI analysis report for constructive feedback.</p>
            <div style="${emailStyles.cta}">
              <a href="${reportUrl}" style="${emailStyles.button}">View analysis report</a>
            </div>
          </div>
        </div>
      </div>
    `,
  });

// ============================================================================
// Export all functions for use in backend routes
// ============================================================================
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
