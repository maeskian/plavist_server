import Interview from "../models/Interview.js";
import Candidate from "../models/Candidate.js";
import User from "../models/User.js";
import { sendGeneralInterviewInviteEmail } from "./mail.service.js";

export const createGeneralInterviewForCandidate = async (candidateId) => {
  try {
    const candidate = await Candidate.findById(candidateId).populate("userId");
    if (!candidate) throw new Error("Candidate not found");

    const user = candidate.userId;
    if (!user) throw new Error("User not found for candidate");

    // Prevent duplicate active general interview
    const existing = await Interview.findOne({
      candidateId,
      interviewType: "general",
      status: { $in: ["pending", "in_progress"] },
    });

    if (existing) {
      return {
        alreadyExists: true,
        token: existing.token,
        interviewUrl: `${process.env.FRONTEND_URL || "http://localhost:3000"}/interview/${existing.token}`,
      };
    }

    const interview = await Interview.create({
      candidateId,
      candidateName: user.name,
      candidateEmail: candidate.contactEmail,
      candidatePhone: candidate.contactPhone,
      interviewType: "general",
      status: "pending",
      timeLimitMinutes: 20,
    });

    // Update candidate with general interview reference
    candidate.generalInterview = {
      interviewId: interview._id,
      status: "not_started",
    };
    candidate.hasTakenGeneralInterview = false;
    await candidate.save();

    const interviewUrl = `${process.env.FRONTEND_URL || "http://localhost:3000"}/interview/${interview.token}`;

    // Send email (non-blocking)
    try {
      await sendGeneralInterviewInviteEmail({
        to: candidate.contactEmail,
        candidateName: user.name,
        interviewUrl,
      });
    } catch (emailErr) {
      console.error(
        "[GeneralInterview] Email failed (non-critical):",
        emailErr.message,
      );
    }

    return {
      success: true,
      token: interview.token,
      interviewId: interview._id,
      interviewUrl,
    };
  } catch (error) {
    console.error("[createGeneralInterviewForCandidate] Error:", error);
    throw error;
  }
};
