"use strict";

function passthrough() {
  return function bodyParserShim(req, res, next) {
    if (!req.body) req.body = {};
    next();
  };
}

module.exports = {
  json: passthrough,
  urlencoded: passthrough,
  raw: passthrough,
  text: passthrough,
};
