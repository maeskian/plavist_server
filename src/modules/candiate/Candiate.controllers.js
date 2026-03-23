import {
  sendSuccessRes,
  sendErrorRes,
} from "../../utils/sendResponse.utils.js";

//Controller for creating a candidate
const createCandidate = async (req, res) => {
  try {
    sendSuccessRes(res, 201, "Candidate created successfully");
  } catch (error) {
    console.error("Error in createCandidate controller:", error);
    sendErrorRes(res, 500, error, "Failed to create candidate");
  }
};

//Controller for getting all candidates - with pagination and search for super admin and admin
const getCandidates = async (req, res) => {
  try {
    sendSuccessRes(res, 200, "Candidates fetched successfully");
  } catch (error) {
    console.error("Error in getCandidates controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch candidates");
  }
};

//Controller for getting own candidate profile
const getMyCandidate = async (req, res) => {
  try {
    sendSuccessRes(res, 200, "Candidate profile fetched successfully");
  } catch (error) {
    console.error("Error in getMyCandidate controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch candidate profile");
  }
};

//Controller for getting a candidate by ID
const getCandidateById = async (req, res) => {
  try {
    sendSuccessRes(res, 200, "Candidate fetched successfully");
  } catch (error) {
    console.error("Error in getCandidateById controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch candidate");
  }
};

//Controller for updating a candidate
const updateCandidate = async (req, res) => {
  try {
    sendSuccessRes(res, 200, "Candidate updated successfully");
  } catch (error) {
    console.error("Error in updateCandidate controller:", error);
    sendErrorRes(res, 500, error, "Failed to update candidate");
  }
};

//Controller for deleting a candidate
const deleteCandidate = async (req, res) => {
  try {
    sendSuccessRes(res, 200, "Candidate deleted successfully");
  } catch (error) {
    console.error("Error in deleteCandidate controller:", error);
    sendErrorRes(res, 500, error, "Failed to delete candidate");
  }
};

export {
  createCandidate,
  getCandidates,
  getMyCandidate,
  getCandidateById,
  updateCandidate,
  deleteCandidate,
};
