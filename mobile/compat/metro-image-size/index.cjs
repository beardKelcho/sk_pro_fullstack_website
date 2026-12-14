// Metro 0.81 calls a synchronous function with either a path or a buffer.
const { readFileSync } = require('node:fs');
const { imageSize } = require('image-size');

module.exports = input => imageSize(typeof input === 'string' ? readFileSync(input) : input);
