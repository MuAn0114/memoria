const express = require("express");
const multer = require("multer");
const path = require("path");
const { convertPptOrPdfToPng } = require("../convert");

const upload = multer({ dest: "uploads/" });
const router = express.Router();

router.post("/", upload.single("file"), async (req, res) => {
  const filePath = req.file.path;
  const originalName = req.file.originalname;

  try {
    const slidePaths = await convertPptOrPdfToPng(filePath, originalName);
    const slideFiles = slidePaths.map(p => path.basename(p));
    res.json({ slides: slideFiles });

    const { roomId } = req.body;
    if (roomId && req.app.get('io')) {
      req.app.get('io').in(roomId).emit("slides-update", slideFiles);
    }
  } catch (err) {
    if (!res.headersSent) res.status(500).send("변환 실패");
    console.error(err);
  }
});

module.exports = router;