import Razorpay from "razorpay";
import crypto from "crypto";
import dotenv from "dotenv";
import Waitlist from "../../models/Waitlist.js";
import Config from "../../models/Config.js";
import {
  sendSuccessRes,
  sendErrorRes,
  sendValidationRes,
} from "../../utils/sendResponse.utils.js";

dotenv.config();

// ---------------------------------------------------------------------------
// Razorpay instance (lazy – only fails if keys are missing at payment time)
// ---------------------------------------------------------------------------
const getRazorpayInstance = () => {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    throw new Error("Razorpay credentials not configured in environment");
  }
  return new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  });
};

// ---------------------------------------------------------------------------
// Helper – get a config value from DB (with optional fallback)
// Env WAITLIST_ACTIVE overrides the DB flag when set (true/false/1/0).
// ---------------------------------------------------------------------------
const parseEnvBool = (value) => {
  if (value === undefined || value === null || value === "") return null;
  const normalized = String(value).trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return null;
};

const getConfigValue = async (key, fallback = null) => {
  if (key === "waitlist_active") {
    const fromEnv = parseEnvBool(process.env.WAITLIST_ACTIVE);
    if (fromEnv !== null) return fromEnv;
  }
  const doc = await Config.findOne({ key });
  return doc ? doc.value : fallback;
};

// ===========================================================================
// PUBLIC ROUTES
// ===========================================================================

// GET /waitlist/platform-config
// Returns whether waitlist is active, price, and cal booking url (public info)
const getPlatformConfig = async (req, res) => {
  try {
    const [waitlistActive, price, calUrl] = await Promise.all([
      getConfigValue("waitlist_active", true),
      getConfigValue("early_access_price", 99900),
      getConfigValue("cal_booking_url", ""),
    ]);

    return sendSuccessRes(res, 200, "Platform config fetched", {
      waitlistActive,
      earlyAccessPrice: price,
      calBookingUrl: calUrl,
    });
  } catch (error) {
    console.error("[Waitlist] getPlatformConfig error:", error);
    return sendErrorRes(res, 500, error, "Failed to fetch platform config");
  }
};

// POST /waitlist/join
// Body: { name, email, phone?, source? }
const joinWaitlist = async (req, res) => {
  try {
    const { name, email, phone = "", source = "" } = req.body;
    if (!name || !email) {
      return sendValidationRes(res, null, "Name and email are required");
    }

    const existing = await Waitlist.findOne({ email });
    if (existing) {
      return sendSuccessRes(res, 200, "You are already on the waitlist", {
        entry: existing,
      });
    }

    const entry = await Waitlist.create({ name, email, phone, source });
    return sendSuccessRes(res, 201, "Successfully joined the waitlist", {
      entry,
    });
  } catch (error) {
    console.error("[Waitlist] joinWaitlist error:", error);
    return sendErrorRes(res, 500, error, "Failed to join waitlist");
  }
};

// GET /waitlist/check/:email
// Check waitlist status for a given email
const checkEmailStatus = async (req, res) => {
  try {
    const { email } = req.params;
    if (!email) {
      return sendValidationRes(res, null, "Email is required");
    }

    const entry = await Waitlist.findOne({ email: email.toLowerCase() });
    return sendSuccessRes(res, 200, "Waitlist status fetched", {
      exists: Boolean(entry),
      entry: entry || null,
    });
  } catch (error) {
    console.error("[Waitlist] checkEmailStatus error:", error);
    return sendErrorRes(res, 500, error, "Failed to check waitlist status");
  }
};

// POST /waitlist/payment/order
// Body: { email }
// Creates a Razorpay order for the early-access fee
const createPaymentOrder = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return sendValidationRes(res, null, "Email is required");
    }

    const entry = await Waitlist.findOne({ email: email.toLowerCase() });
    if (!entry) {
      return sendErrorRes(
        res,
        404,
        null,
        "Email not found on waitlist. Please join the waitlist first.",
      );
    }

    if (entry.paymentStatus === "paid") {
      return sendErrorRes(
        res,
        400,
        null,
        "Payment already completed for this email",
      );
    }

    const priceInPaise = await getConfigValue("early_access_price", 99900);
    if (!priceInPaise || priceInPaise <= 0) {
      return sendErrorRes(
        res,
        400,
        null,
        "Early access price is not configured. Contact support.",
      );
    }

    const razorpay = getRazorpayInstance();

    const order = await razorpay.orders.create({
      amount: priceInPaise,
      currency: "INR",
      receipt: `waitlist_${entry._id}`,
      notes: {
        waitlistId: entry._id.toString(),
        email: entry.email,
        name: entry.name,
      },
    });

    // Save the order id so we can verify later
    entry.razorpayOrderId = order.id;
    entry.paymentStatus = "initiated";
    await entry.save();

    return sendSuccessRes(res, 200, "Payment order created", {
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId: process.env.RAZORPAY_KEY_ID,
      name: entry.name,
      email: entry.email,
    });
  } catch (error) {
    console.error("[Waitlist] createPaymentOrder error:", error);
    return sendErrorRes(res, 500, error, "Failed to create payment order");
  }
};

// POST /waitlist/payment/verify
// Body: { razorpay_order_id, razorpay_payment_id, razorpay_signature }
// Verifies Razorpay signature and marks the entry as paid
const verifyPayment = async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } =
      req.body;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return sendValidationRes(
        res,
        null,
        "razorpay_order_id, razorpay_payment_id, and razorpay_signature are required",
      );
    }

    // Verify HMAC signature
    const generatedSignature = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    if (generatedSignature !== razorpay_signature) {
      return sendErrorRes(
        res,
        400,
        null,
        "Payment verification failed: invalid signature",
      );
    }

    const entry = await Waitlist.findOne({
      razorpayOrderId: razorpay_order_id,
    });
    if (!entry) {
      return sendErrorRes(
        res,
        404,
        null,
        "Waitlist entry not found for this order",
      );
    }

    entry.paymentStatus = "paid";
    entry.status = "paid";
    entry.razorpayPaymentId = razorpay_payment_id;
    entry.razorpaySignature = razorpay_signature;
    entry.amountPaid = await getConfigValue("early_access_price", 99900);
    await entry.save();

    const calBookingUrl = await getConfigValue("cal_booking_url", "");

    return sendSuccessRes(res, 200, "Payment verified successfully", {
      status: entry.status,
      calBookingUrl,
      message:
        "Payment confirmed! Book your onboarding call using the provided link.",
    });
  } catch (error) {
    console.error("[Waitlist] verifyPayment error:", error);
    return sendErrorRes(res, 500, error, "Failed to verify payment");
  }
};

// ===========================================================================
// SUPER ADMIN ROUTES
// ===========================================================================

// GET /waitlist/admin/all
// Query params: page, limit, status, paymentStatus, search
const getAllWaitlist = async (req, res) => {
  try {
    const { page = 1, limit = 20, status, paymentStatus, search } = req.query;

    const filter = {};
    if (status) filter.status = status;
    if (paymentStatus) filter.paymentStatus = paymentStatus;
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: "i" } },
        { email: { $regex: search, $options: "i" } },
      ];
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const [entries, total] = await Promise.all([
      Waitlist.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit)),
      Waitlist.countDocuments(filter),
    ]);

    return sendSuccessRes(res, 200, "Waitlist fetched", {
      entries,
      pagination: {
        total,
        page: parseInt(page),
        limit: parseInt(limit),
        pages: Math.ceil(total / parseInt(limit)),
      },
    });
  } catch (error) {
    console.error("[Waitlist] getAllWaitlist error:", error);
    return sendErrorRes(res, 500, error, "Failed to fetch waitlist");
  }
};

// GET /waitlist/admin/stats
const getWaitlistStats = async (req, res) => {
  try {
    const [total, pending, paid, approved, rejected, totalRevenue] =
      await Promise.all([
        Waitlist.countDocuments(),
        Waitlist.countDocuments({ status: "pending" }),
        Waitlist.countDocuments({ status: "paid" }),
        Waitlist.countDocuments({ status: "approved" }),
        Waitlist.countDocuments({ status: "rejected" }),
        Waitlist.aggregate([
          { $match: { paymentStatus: "paid" } },
          { $group: { _id: null, total: { $sum: "$amountPaid" } } },
        ]),
      ]);

    const revenueInPaise = totalRevenue[0]?.total || 0;

    return sendSuccessRes(res, 200, "Waitlist stats fetched", {
      total,
      pending,
      paid,
      approved,
      rejected,
      revenueInPaise,
      revenueInRupees: (revenueInPaise / 100).toFixed(2),
    });
  } catch (error) {
    console.error("[Waitlist] getWaitlistStats error:", error);
    return sendErrorRes(res, 500, error, "Failed to fetch waitlist stats");
  }
};

// GET /waitlist/admin/:id
const getWaitlistEntry = async (req, res) => {
  try {
    const entry = await Waitlist.findById(req.params.id);
    if (!entry) {
      return sendErrorRes(res, 404, null, "Waitlist entry not found");
    }
    return sendSuccessRes(res, 200, "Waitlist entry fetched", { entry });
  } catch (error) {
    console.error("[Waitlist] getWaitlistEntry error:", error);
    return sendErrorRes(res, 500, error, "Failed to fetch waitlist entry");
  }
};

// PATCH /waitlist/admin/:id/approve
const approveEarlyAccess = async (req, res) => {
  try {
    const entry = await Waitlist.findById(req.params.id);
    if (!entry) {
      return sendErrorRes(res, 404, null, "Waitlist entry not found");
    }

    entry.status = "approved";
    entry.earlyAccessGrantedAt = new Date();
    await entry.save();

    return sendSuccessRes(res, 200, "Early access approved", { entry });
  } catch (error) {
    console.error("[Waitlist] approveEarlyAccess error:", error);
    return sendErrorRes(res, 500, error, "Failed to approve early access");
  }
};

// PATCH /waitlist/admin/:id/reject
const rejectEntry = async (req, res) => {
  try {
    const entry = await Waitlist.findById(req.params.id);
    if (!entry) {
      return sendErrorRes(res, 404, null, "Waitlist entry not found");
    }

    entry.status = "rejected";
    await entry.save();

    return sendSuccessRes(res, 200, "Entry rejected", { entry });
  } catch (error) {
    console.error("[Waitlist] rejectEntry error:", error);
    return sendErrorRes(res, 500, error, "Failed to reject entry");
  }
};

// PATCH /waitlist/admin/:id/notes
// Body: { notes }
const updateAdminNotes = async (req, res) => {
  try {
    const { notes } = req.body;
    if (notes === undefined) {
      return sendValidationRes(res, null, "notes field is required");
    }

    const entry = await Waitlist.findByIdAndUpdate(
      req.params.id,
      { adminNotes: notes },
      { new: true },
    );
    if (!entry) {
      return sendErrorRes(res, 404, null, "Waitlist entry not found");
    }

    return sendSuccessRes(res, 200, "Notes updated", { entry });
  } catch (error) {
    console.error("[Waitlist] updateAdminNotes error:", error);
    return sendErrorRes(res, 500, error, "Failed to update notes");
  }
};

// DELETE /waitlist/admin/:id
const deleteWaitlistEntry = async (req, res) => {
  try {
    const entry = await Waitlist.findByIdAndDelete(req.params.id);
    if (!entry) {
      return sendErrorRes(res, 404, null, "Waitlist entry not found");
    }
    return sendSuccessRes(res, 200, "Waitlist entry deleted", {});
  } catch (error) {
    console.error("[Waitlist] deleteWaitlistEntry error:", error);
    return sendErrorRes(res, 500, error, "Failed to delete entry");
  }
};

// GET /waitlist/admin/config
const getAdminConfig = async (req, res) => {
  try {
    const configs = await Config.find({});
    const configMap = {};
    configs.forEach((c) => {
      configMap[c.key] = c.value;
    });

    // Apply defaults for missing keys
    if (configMap.waitlist_active === undefined)
      configMap.waitlist_active = true;
    if (configMap.early_access_price === undefined)
      configMap.early_access_price = 0;
    if (configMap.cal_booking_url === undefined) configMap.cal_booking_url = "";

    return sendSuccessRes(res, 200, "Config fetched", { config: configMap });
  } catch (error) {
    console.error("[Waitlist] getAdminConfig error:", error);
    return sendErrorRes(res, 500, error, "Failed to fetch config");
  }
};

// PUT /waitlist/admin/config
// Body: { waitlist_active?, early_access_price?, cal_booking_url? }
const updateConfig = async (req, res) => {
  try {
    const allowedKeys = [
      "waitlist_active",
      "early_access_price",
      "cal_booking_url",
    ];
    const updates = {};

    for (const key of allowedKeys) {
      if (req.body[key] !== undefined) {
        updates[key] = req.body[key];
      }
    }

    if (Object.keys(updates).length === 0) {
      return sendValidationRes(
        res,
        null,
        "Provide at least one of: waitlist_active, early_access_price, cal_booking_url",
      );
    }

    const updatedConfigs = {};
    for (const [key, value] of Object.entries(updates)) {
      const doc = await Config.findOneAndUpdate(
        { key },
        { value, updatedBy: req.user?.id },
        { upsert: true, new: true },
      );
      updatedConfigs[key] = doc.value;
    }

    return sendSuccessRes(res, 200, "Config updated", {
      config: updatedConfigs,
    });
  } catch (error) {
    console.error("[Waitlist] updateConfig error:", error);
    return sendErrorRes(res, 500, error, "Failed to update config");
  }
};

export {
  getPlatformConfig,
  joinWaitlist,
  checkEmailStatus,
  createPaymentOrder,
  verifyPayment,
  getAllWaitlist,
  getWaitlistStats,
  getWaitlistEntry,
  approveEarlyAccess,
  rejectEntry,
  updateAdminNotes,
  deleteWaitlistEntry,
  getAdminConfig,
  updateConfig,
};
