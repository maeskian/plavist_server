//We upload in the upload directory, and we create it if it doesn't exist and retunr the filr url which we can access using the base url + /uploads/filename in the route handlers, we can also return the file url in the response of the route handlers after uploading the file, so that the client can easily access it without having to construct the url themselves. We can do this by returning res.json({ fileUrl: `${req.protocol}://${req.get("host")}/uploads/${req.file.filename}` }) in the route handlers after uploading the file, where req.protocol is the protocol (http or https) and req.get("host") is the host (domain or IP address) of the server. This way, we can provide a complete URL to access the uploaded file directly in the response.
import multer from "multer";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

//Here we create the upload directory if it doesn't exist, and we set up multer to use that directory for storing uploaded files. The filename is generated using a unique suffix to avoid conflicts with existing files.
const uploadDir =
  process.env.NODE_ENV === "production"
    ? "/tmp/uploads"
    : path.join(__dirname, "..", "uploads");

//Here we check if the upload directory exists, and if it doesn't, we create it using fs.mkdirSync. This ensures that we have a directory to store uploaded files without running into errors when trying to save them.
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir);
}

//Here we set up multer to use disk storage, specifying the destination as the upload directory we created. The filename is generated using a unique suffix that combines the current timestamp and a random number, followed by the original filename. This helps prevent filename conflicts when multiple files are uploaded with the same name.
const storage = multer.diskStorage({
  //The destination function is called by multer to determine where to store the uploaded file. We simply pass the upload directory we created earlier to the callback function.
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },

  //The filename function is called by multer to determine the name of the uploaded file. We generate a unique suffix using the current timestamp and a random number, then combine it with the original filename to create a unique file name. This prevents conflicts when multiple files are uploaded with the same name.
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, uniqueSuffix + "-" + file.originalname);
  },
});

const upload = multer({ storage });

export default upload;
