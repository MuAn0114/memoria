const cors = require("cors");
const express = require("express");
const multer = require("multer");
const path = require("path");

const upload = multer({ dest: "uploads/" });

module.exports = function(app, io) {
  app.use(cors());
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use("/slides", express.static("output"));
  app.set('io', io);
};

