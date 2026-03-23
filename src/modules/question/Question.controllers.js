import Question from "../../models/Question.js";
import Jobs from "../../models/Jobs.js";
import { createAiQuestion } from "../../services/AiQuestionCreation.js";
import {
  sendSuccessRes,
  sendErrorRes,
  sendPaginatedResponse,
} from "../../utils/sendResponse.utils.js";

//Controller for getting all questions
const getAllQuestions = async (req, res) => {
  try {
    const {
      page = 1,
      limit = 10,
      search,
      jobId,
      companyId,
      difficulty,
      experienceLevel,
    } = req.query;

    const pageNum = parseInt(page) || 1;
    const limitNum = parseInt(limit) || 10;
    const skip = (pageNum - 1) * limitNum;

    const filter = {};

    if (search) {
      filter.$or = [
        { "questions.question": { $regex: search, $options: "i" } },
      ];
    }

    if (experienceLevel) {
      filter.experienceLevel = experienceLevel;
    }

    if (difficulty) {
      filter.difficulty = difficulty;
    }

    if (jobId) {
      filter.jobId = jobId;
    }

    if (companyId) {
      filter.companyId = companyId;
    }

    const questions = await Question.find(filter)
      .skip(skip)
      .limit(limitNum)
      .sort({ createdAt: -1 });

    const total = await Question.countDocuments(filter);

    // Pagination calculations
    const totalPages = Math.ceil(total / limitNum);
    const hasNextPage = pageNum < totalPages;
    const hasPrevPage = pageNum > 1;

    sendPaginatedResponse(
      res,
      questions,
      {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages,
        hasNextPage,
        hasPrevPage,
      },
      "Questions fetched successfully",
    );
  } catch (error) {
    console.error("Error in getAllQuestions controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch questions");
  }
};

//Controller for getting questions by job ID
const getQuestionsByJob = async (req, res) => {
  try {
    const { jobId } = req.params;
    if (!jobId) {
      return sendErrorRes(res, 400, null, "Job ID is required");
    }

    const {
      page = 1,
      limit = 10,
      search,
      difficulty,
      experienceLevel,
    } = req.query;

    const pageNum = parseInt(page) || 1;
    const limitNum = parseInt(limit) || 10;
    const skip = (pageNum - 1) * limitNum;

    const filter = { jobId };

    if (search) {
      filter.$or = [
        { "questions.question": { $regex: search, $options: "i" } },
      ];
    }

    if (difficulty) {
      filter.difficulty = difficulty;
    }

    if (experienceLevel) {
      filter.experienceLevel = experienceLevel;
    }

    const questions = await Question.find(filter)
      .skip(skip)
      .limit(limitNum)
      .sort({ createdAt: -1 });

    const total = await Question.countDocuments(filter);

    // Pagination calculations
    const totalPages = Math.ceil(total / limitNum);
    const hasNextPage = pageNum < totalPages;
    const hasPrevPage = pageNum > 1;

    sendPaginatedResponse(
      res,
      questions,
      {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages,
        hasNextPage,
        hasPrevPage,
      },
      "Questions for job fetched successfully",
    );
  } catch (error) {
    console.error("Error in getQuestionsByJob controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch questions for job");
  }
};

//Controller for getting a question by ID
const getQuestionById = async (req, res) => {
  try {
    const { questionId } = req.params;
    if (!questionId) {
      return sendErrorRes(res, 400, null, "Question ID is required");
    }

    const question = await Question.findById(questionId)
      .populate("jobId", "title description experienceLevel skills")
      .populate("companyId", "name description");
    if (!question) {
      return sendErrorRes(res, 404, null, "Question not found for provided ID");
    }

    sendSuccessRes(res, 200, "Question fetched successfully", question);
  } catch (error) {
    console.error("Error in getQuestionById controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch question");
  }
};

//Controller for creating a question
const createQuestion = async (req, res) => {
  try {
    const userId = req.user.id;
    const { jobId, difficulty, experienceLevel } = req.body;

    const existingJob = await Jobs.findById(jobId);
    if (!existingJob) {
      return sendErrorRes(res, 404, null, "Job not found for provided jobId");
    }

    const existingQuestion = await Question.findOne({
      jobId,
      createdBy: userId,
    });
    if (existingQuestion) {
      return sendErrorRes(
        res,
        400,
        null,
        "Question already exists for this job. Please update the existing question.",
      );
    }

    const aiQuestion = await createAiQuestion(
      existingJob.title,
      existingJob.description,
      existingJob.skills,
      difficulty,
      experienceLevel,
    );

    const newQuestion = await Question.create({
      jobId,
      createdBy: userId,
      companyId: existingJob.companyId,
      difficulty,
      experienceLevel,
      questions: aiQuestion.questions,
    });

    sendSuccessRes(res, 201, "Question created successfully", {
      question: newQuestion,
    });
  } catch (error) {
    console.error("Error in createQuestion controller:", error);
    sendErrorRes(res, 500, error, "Failed to create question");
  }
};

//Controller for updating a question
const updateQuestion = async (req, res) => {
  try {
    const { questionId } = req.params;
    const { questions, difficulty, experienceLevel } = req.body;

    const existingQuestion = await Question.findById(questionId);
    if (!existingQuestion) {
      return sendErrorRes(res, 404, null, "Question not found for provided ID");
    }

    if (questions) {
      existingQuestion.questions = questions;
    }

    if (difficulty) {
      existingQuestion.difficulty = difficulty;
    }

    if (experienceLevel) {
      existingQuestion.experienceLevel = experienceLevel;
    }

    await existingQuestion.save();
    sendSuccessRes(res, 200, "Question updated successfully", existingQuestion);
  } catch (error) {
    console.error("Error in updateQuestion controller:", error);
    sendErrorRes(res, 500, error, "Failed to update question");
  }
};

//Controller for deleting a question
const deleteQuestion = async (req, res) => {
  try {
    const { questionId } = req.params;

    const existingQuestion = await Question.findById(questionId);
    if (!existingQuestion) {
      return sendErrorRes(res, 404, null, "Question not found for provided ID");
    }

    await Question.findByIdAndDelete(questionId);
    sendSuccessRes(res, 200, "Question deleted successfully");
  } catch (error) {
    console.error("Error in deleteQuestion controller:", error);
    sendErrorRes(res, 500, error, "Failed to delete question");
  }
};

export {
  getAllQuestions,
  getQuestionsByJob,
  getQuestionById,
  createQuestion,
  updateQuestion,
  deleteQuestion,
};
