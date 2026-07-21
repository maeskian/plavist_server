// Creates the default super-admin user on server startup if none exists.
import bcrypt from "bcryptjs";
import User from "../models/User.js";

const SUPER_ADMIN_EMAIL = process.env.SUPER_ADMIN_EMAIL || "admin@plavist.com";
const SUPER_ADMIN_PASSWORD = process.env.SUPER_ADMIN_PASSWORD || "Admin@1234";
const SUPER_ADMIN_NAME = process.env.SUPER_ADMIN_NAME || "Super Admin";

const seedSuperAdmin = async () => {
  try {
    const existing = await User.findOne({ role: "super-admin" });
    if (existing) {
      console.log(`[Seed] Super admin already exists: ${existing.email}`);
      return;
    }

    const hashedPassword = await bcrypt.hash(SUPER_ADMIN_PASSWORD, 10);

    await User.create({
      name: SUPER_ADMIN_NAME,
      email: SUPER_ADMIN_EMAIL,
      password: hashedPassword,
      role: "super-admin",
      isEmailVerified: true,
    });

    console.log(`[Seed] ✅ Super admin created: ${SUPER_ADMIN_EMAIL}`);
  } catch (error) {
    console.error("[Seed] Failed to seed super admin:", error.message);
  }
};

export default seedSuperAdmin;
