import jwt from "jsonwebtoken";

const generateToken = ({ id, role }) => {
  try {
    const payload = {
      id,
      role,
    };
    if (!id || !role) {
      throw new Error("Invalid payload for token generation");
    }
    const token = jwt.sign(payload, process.env.JWT_SECRET, {
      expiresIn: "7d",
    });
    console.log("Generated token: ", token);
    return token;
  } catch (error) {
    console.log("Error while generating token: ", error);
  }
};

export default generateToken;
