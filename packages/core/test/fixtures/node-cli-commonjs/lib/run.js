const fs = require("fs");
const path = require("node:path");
const util = require("./util.js");
const plugin = require(process.env.PLUGIN);
const where = require.resolve("./templates/default.json");
exports.run = (args) => util.log(fs, path, args, plugin, where);
