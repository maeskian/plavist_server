import Candidate from "../models/Candidate.js";
import Jobs from "../models/Jobs.js";
import { sendNewJobMatchEmail } from "./mail.service.js";
import { hasFeature } from "./subscription.service.js";

/**
 * Notify talent-pool candidates when a job is published and skills overlap.
 */
export const notifyMatchingCandidates = async (jobId) => {
  try {
    const job = await Jobs.findById(jobId).populate("companyId", "name");
    if (!job || job.status !== "published") return { notified: 0 };

    const canAlert = await hasFeature(
      job.companyId?._id || job.companyId,
      "talentPoolJobAlerts",
    );
    if (!canAlert) return { notified: 0, skipped: "plan" };

    const companyName = job.companyId?.name || "A company";
    const jobSkills = (job.skills || []).map((s) => s.toLowerCase());

    if (!jobSkills.length) return { notified: 0 };

    const candidates = await Candidate.find({
      profileStatus: "TALENT_POOL_READY",
      talentPoolEligible: true,
    }).select("contactEmail userId skills");

    const matching = candidates.filter((c) => {
      const candSkills = (c.skills || []).map((s) => s.toLowerCase());
      return jobSkills.some((js) => candSkills.includes(js));
    });

    const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
    const jobUrl = `${frontendUrl}/jobs/${job._id}`;

    let notified = 0;
    for (const candidate of matching) {
      if (!candidate.contactEmail) continue;
      try {
        await sendNewJobMatchEmail({
          to: candidate.contactEmail,
          jobTitle: job.title,
          companyName,
          jobUrl,
          matchingSkills: jobSkills.filter((s) =>
            candidate.skills.map((x) => x.toLowerCase()).includes(s),
          ),
        });
        notified++;
      } catch (err) {
        console.error(
          `[TalentPool] Email failed for ${candidate.contactEmail}:`,
          err.message,
        );
      }
    }

    return { notified };
  } catch (error) {
    console.error("[TalentPool] notifyMatchingCandidates error:", error.message);
    return { notified: 0 };
  }
};
