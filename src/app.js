import dotenv from "dotenv";
dotenv.config();

import express from "express";
import cors from "cors";
import morgan from "morgan";
import path from "path";
import { fileURLToPath } from "url";
import appRoutes from "./routes/index.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CorsOptions = {
  origin: [
    "https://plavist-client.vercel.app",
    "http://localhost:3000",
    "http://localhost:3001",
    "https://www.plavist.com",
    "https://plavist.com",
    "http://plavist.com"
  ],
  credentials: true,
};

const app = express();
app.use(cors(CorsOptions));
app.use(express.json());

if (process.env.NODE_ENV === "development") {
  app.use(morgan("dev"));
}

app.get("/", (req, res) => {
  res.send("Hello from plavist server");
});

app.use("/api", appRoutes);

// Serve uploaded files
const uploadsPath =
  process.env.NODE_ENV === "production"
    ? "/tmp/uploads"
    : path.join(__dirname, "uploads");
app.use("/uploads", express.static(uploadsPath));

app.use(express.static(path.join(__dirname, "../static")));

export default app;
