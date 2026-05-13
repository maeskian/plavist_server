const requireEmailVerified = (req, res, next) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        message: "Unauthorized",
      });
    }

    if (!req.user.isEmailVerified) {
      return res.status(403).json({
        message: "Please verify your email before accessing this resource.",
      });
    }

    next();
  } catch (error) {
    console.error("Email verification middleware error:", error);

    return res.status(500).json({
      message: "Server error",
    });
  }
};

export default requireEmailVerified;
