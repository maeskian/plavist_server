import Company from "../../models/Company.js";
import { generateSlug } from "../../utils/generateSlug.utils.js";
import { ensureCompanySubscription } from "../../services/subscription.service.js";
import {
  sendSuccessRes,
  sendErrorRes,
  sendValidationRes,
  sendPaginatedResponse,
} from "../../utils/sendResponse.utils.js";

//Controller for getting all companies
const getAllCompanies = async (req, res) => {
  try {
    const { page = 1, limit = 10, search, size, isActive } = req.query;
    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const skip = (pageNum - 1) * limitNum;

    const filter = {};
    if (search) {
      filter.name = { $regex: search, $options: "i" };
    }
    if (size) {
      filter.size = size;
    }
    if (isActive) {
      filter.isActive = isActive === "true";
    }

    const companies = await Company.find(filter)
      .skip(skip)
      .limit(limitNum)
      .sort({ createdAt: -1 });

    const total = await Company.countDocuments(filter);
    const totalPages = Math.ceil(total / limitNum);
    const hasNextPage = pageNum < totalPages;
    const hasPrevPage = pageNum > 1;

    sendPaginatedResponse(
      res,
      companies,
      {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages,
        hasNextPage,
        hasPrevPage,
      },
      "Companies fetched successfully",
    );
  } catch (error) {
    console.error("Error in getAllCompanies controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch companies");
  }
};

//Controller for getting my company
const getMyCompany = async (req, res) => {
  try {
    const userId = req.user.id;
    const company = await Company.findOne({ createdBy: userId });
    if (!company) {
      return sendErrorRes(res, 404, null, "Company not found");
    }
    sendSuccessRes(res, 200, "My company fetched successfully", { company });
  } catch (error) {
    console.error("Error in getMyCompany controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch my company");
  }
};

//Controller for creating a company
const createCompany = async (req, res) => {
  try {
    const userId = req.user.id;
    const { name, size, description, socialMedia, industry, location } =
      req.body;

    if (!name || !description || !industry) {
      return sendValidationRes(
        res,
        null,
        "Company name, description, and industry are required",
      );
    }

    const existingCompany = await Company.findOne({ createdBy: userId });
    if (existingCompany) {
      return sendErrorRes(
        res,
        400,
        null,
        "Company already exists for this user",
      );
    }

    const slug = generateSlug(name);

    const locationObj = {};
    const parsedLocation =
      typeof location === "string" ? JSON.parse(location) : location;
    if (parsedLocation) {
      const { address, city, state, zip } = parsedLocation;
      if (address) locationObj.address = address;
      if (city) locationObj.city = city;
      if (state) locationObj.state = state;
      if (zip) locationObj.zip = zip;
    }

    const socialMediaObj = {};
    const parsedSocialMedia =
      typeof socialMedia === "string" ? JSON.parse(socialMedia) : socialMedia;
    if (parsedSocialMedia) {
      const { linkedin, x, instagram } = parsedSocialMedia;
      if (linkedin) socialMediaObj.linkedin = linkedin;
      if (x) socialMediaObj.x = x;
      if (instagram) socialMediaObj.instagram = instagram;
    }

    const logo = req.file
      ? `/uploads/${req.file.filename}`
      : req.body.logo || "";

    const newCompany = await Company.create({
      name,
      slug,
      size,
      description,
      logo,
      socialMedia: socialMediaObj,
      industry,
      location: locationObj,
      createdBy: userId,
    });

    const subscription = await ensureCompanySubscription(
      newCompany._id,
      userId,
    );

    sendSuccessRes(res, 201, "Company created successfully", {
      company: newCompany,
      subscription,
    });
  } catch (error) {
    console.error("Error in createCompany controller:", error);
    sendErrorRes(res, 500, error, "Failed to create company");
  }
};

//Controller for updating a company
const updateCompany = async (req, res) => {
  try {
    const userId = req.user.id;

    const { id } = req.params;
    if (!id) {
      return sendValidationRes(res, null, "Company ID is required");
    }

    const company = await Company.findOneAndUpdate(
      { _id: id, createdBy: userId },
      req.body,
      {
        new: true,
      },
    );
    if (!company) {
      return sendErrorRes(res, 404, null, "Company not found");
    }
    sendSuccessRes(res, 200, "Company updated successfully", { company });
  } catch (error) {
    console.error("Error in updateCompany controller:", error);
    sendErrorRes(res, 500, error, "Failed to update company");
  }
};

//Controller for deleting a company
const deleteCompany = async (req, res) => {
  try {
    const userId = req.user.id;

    const { id } = req.params;
    if (!id) {
      return sendValidationRes(res, null, "Company ID is required");
    }

    const company = await Company.findOneAndDelete({
      _id: id,
      createdBy: userId,
    });
    if (!company) {
      return sendErrorRes(res, 404, null, "Company not found");
    }
    sendSuccessRes(res, 200, "Company deleted successfully");
  } catch (error) {
    console.error("Error in deleteCompany controller:", error);
    sendErrorRes(res, 500, error, "Failed to delete company");
  }
};

//Controller for getting a company by ID
const getCompanyById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return sendErrorRes(res, 400, null, "Company ID is required");
    }

    const company = await Company.findById(id);
    if (!company) {
      return sendErrorRes(res, 404, null, "Company not found");
    }
    sendSuccessRes(res, 200, "Company fetched successfully", { company });
  } catch (error) {
    console.error("Error in getCompanyById controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch company");
  }
};

export {
  getAllCompanies,
  getMyCompany,
  createCompany,
  updateCompany,
  deleteCompany,
  getCompanyById,
};
