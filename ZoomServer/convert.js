const { execFile } = require("child_process");
const path = require("path");
const fs = require("fs");

const isWindows = process.platform === "win32";

const libreOfficePath = isWindows
  ? "C:\\Program Files\\LibreOffice\\program\\soffice.exe"
  : "soffice"; // 리눅스에선 PATH에 있는 soffice 사용

const pdftoppmPath = isWindows
  ? "C:\\Users\\bit\\Downloads\\Release-24.08.0-0\\poppler-24.08.0\\Library\\bin\\pdftoppm.exe"
  : "pdftoppm"; // 리눅스는 패키지 설치로 실행 가능

const ALLOWED_EXTENSIONS = [".pdf", ".ppt", ".pptx", ".jpg", ".png"];

async function convertPptOrPdfToPng(filePath, originalName) {
  const ext = path.extname(originalName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    throw new Error("지원하지 않는 파일 형식입니다.");
  }

  const outputDir = path.join(__dirname, "output");
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir);

  const baseNameWithoutExt = path.parse(filePath).name;
  let pdfPath;

  // 1. PDF 변환
  if (ext === ".pdf") {
    pdfPath = filePath;
  } else {
    await new Promise((res, rej) => {
      const args = ["--headless", "--convert-to", "pdf", filePath, "--outdir", outputDir];
      execFile(libreOfficePath, args, (err, stdout, stderr) => {
        if (err) {
          console.error("LibreOffice 변환 실패:", stderr);
          return rej(err);
        }
        res();
      });
    });
    pdfPath = path.join(outputDir, `${baseNameWithoutExt}.pdf`);
    if (!fs.existsSync(pdfPath)) {
      throw new Error(`PDF 변환 실패: ${pdfPath} 파일이 존재하지 않습니다.`);
    }
  }

  // 2. PDF → PNG 변환
  const imagePrefix = path.join(outputDir, `${baseNameWithoutExt}-slide`);
  await new Promise((res, rej) => {
    execFile(pdftoppmPath, ["-png", "-r", "150", pdfPath, imagePrefix], (err, stdout, stderr) => {
      if (err) {
        console.error("pdftoppm 변환 실패:", stderr);
        return rej(err);
      }
      res();
    });
  });

  // 3. 변환된 PNG 리스트 반환
  const files = fs
    .readdirSync(outputDir)
    .filter((f) => f.startsWith(`${baseNameWithoutExt}-slide`) && f.endsWith(".png"))
    .map((f) => `/slides/${f}`);

  return files;
}

module.exports = { convertPptOrPdfToPng };
