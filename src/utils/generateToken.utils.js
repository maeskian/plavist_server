// Signs a JWT for authenticated API access.
import jwt from "jsonwebtoken";

const generateToken = ({ id, role, isEmailVerified }) => {
  try {
    if (!id || !role) {
      throw new Error("Invalid payload for token generation");
    }

    const payload = {
      id,
      role,
      isEmailVerified,
    };

    const token = jwt.sign(payload, process.env.JWT_SECRET, {
      expiresIn: "7d",
    });

    return token;
  } catch (error) {
    console.log("Error while generating token:", error);
  }
};

export default generateToken;
