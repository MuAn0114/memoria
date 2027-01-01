const multer = require('multer');
const fs = require('fs');

if (!fs.existsSync('uploads')) fs.mkdirSync('uploads');

const upload = multer({ dest: 'uploads/' });

module.exports = upload;
