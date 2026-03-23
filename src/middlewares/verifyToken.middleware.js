import jwt from "jsonwebtoken";

const verifyToken = (req, res, next) => {
  //Getting the token from the Authorization header
  const authHeader = req.headers["authorization"];

  if (!authHeader) {
    return res.status(401).json({ message: "Authorization header is missing" });
  }
  if (typeof authHeader !== "string") {
    return res
      .status(401)
      .json({ message: "Invalid authorization header format" });
  }

  // The token is usually in the format "Bearer <token>" so we split it and get the second part which is the actual token
  const token = authHeader && authHeader.split(" ")[1];

  if (!token) {
    return res.status(401).json({ message: "Access token is missing" });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded; // Attach user info to request object which we can access by const userId = req.user.id and const userRole = req.user.role in the route handlers
    next();
  } catch (error) {
    console.error("Token verification failed:", error);
    return res.status(403).json({ message: "Invalid access token" });
  }
};

export default verifyToken;
